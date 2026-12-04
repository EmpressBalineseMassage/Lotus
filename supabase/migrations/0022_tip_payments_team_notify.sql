-- LOTUS (5 Dec 2026):
-- 1. Online tips through Ziina from the thank-you page. The tip goes straight to the right therapist
--    (chosen by the client when two treated her), is never revenue and never carries VAT.
-- 2. WhatsApp messages to the team (new booking, change, cancellation, tip received), through Respond.
--    Off until LOTUS goes live.
-- 3. Faster client search.

create extension if not exists pg_trgm with schema extensions;
create index if not exists clients_first_trgm on clients using gin (first_name extensions.gin_trgm_ops);
create index if not exists clients_last_trgm on clients using gin (last_name extensions.gin_trgm_ops);
create index if not exists client_phones_trgm on client_phones using gin (number extensions.gin_trgm_ops);

-- 1. tips ------------------------------------------------------------------------------------------
create table if not exists tip_payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id),
  therapist_ids uuid[] not null,
  amount_aed numeric(10,2) not null check (amount_aed > 0 and amount_aed <= 2000),
  pi_id text,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  sale_id uuid references sales(id),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
alter table tip_payments enable row level security;
drop policy if exists "office reads tip payments" on tip_payments;
create policy "office reads tip payments" on tip_payments for select to authenticated using (is_office());

-- therapists of the booking, with ids, for the "who is it for" choice on the thank-you page
create or replace function thanks_info(p_token uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'client', c.first_name,
    'date', (select min(starts_at) from booking_items where booking_id = b.id and kind = 'service'),
    'services', (select string_agg(distinct coalesce(sv.name, bi.service_name), ' + ') from booking_items bi left join services sv on sv.id = bi.service_id where bi.booking_id = b.id and bi.kind = 'service'),
    'therapists', (select json_agg(split_part(x.display_name, ' ', 1)) from (select distinct st.display_name from booking_items bi join staff st on st.id = bi.therapist_id where bi.booking_id = b.id and bi.kind = 'service') x),
    'team', (select json_agg(json_build_object('id', x.id, 'name', split_part(x.display_name, ' ', 1))) from (select distinct st.id, st.display_name from booking_items bi join staff st on st.id = bi.therapist_id where bi.booking_id = b.id and bi.kind = 'service') x),
    'done', b.status in ('finished', 'checked_out'),
    'rating', f.rating, 'tip', f.tip_aed, 'tip_status', f.tip_status, 'tripadvisor', f.tripadvisor_claimed_at is not null,
    'google_url', st2.google_review_url, 'tripadvisor_url', st2.tripadvisor_review_url, 'reward', st2.tripadvisor_reward)
  from bookings b join clients c on c.id = b.client_id cross join business_settings st2
  left join booking_feedback f on f.booking_id = b.id
  where b.public_token = p_token
$$;

-- Server only (service key): start a tip, then record it once Ziina says it is paid.
create or replace function tip_start(p_token uuid, p_amount numeric, p_therapist uuid) returns json
language plpgsql security definer set search_path = public as $$
declare b bookings; ids uuid[]; t tip_payments; who text; cname text;
begin
  select * into b from bookings where public_token = p_token;
  if b.id is null then raise exception 'Link not found'; end if;
  select array_agg(distinct therapist_id) into ids from booking_items where booking_id = b.id and kind = 'service' and therapist_id is not null;
  if p_therapist is not null then
    if not p_therapist = any(ids) then raise exception 'That therapist was not on this booking'; end if;
    ids := array[p_therapist];
  end if;
  if ids is null then raise exception 'No therapist on this booking'; end if;
  insert into tip_payments (booking_id, therapist_ids, amount_aed) values (b.id, ids, round(p_amount, 2)) returning * into t;
  select string_agg(split_part(display_name, ' ', 1), ' and ') into who from staff where id = any(ids);
  select first_name into cname from clients where id = b.client_id;
  return json_build_object('id', t.id, 'reference', b.reference, 'for', who, 'client', cname);
end $$;

create or replace function tip_set_intent(p_tip uuid, p_pi text) returns void
language sql security definer set search_path = public as $$ update tip_payments set pi_id = p_pi where id = p_tip and status = 'pending' $$;

create or replace function tip_record(p_tip uuid, p_paid numeric) returns json
language plpgsql security definer set search_path = public as $$
declare t tip_payments; b bookings; sid uuid; n int; share numeric; rest numeric; i int := 0; tid uuid; who text;
begin
  select * into t from tip_payments where id = p_tip for update;
  if t.id is null then raise exception 'Tip not found'; end if;
  if t.status = 'paid' then return json_build_object('ok', true, 'already', true); end if;
  if round(p_paid, 2) <> t.amount_aed then raise exception 'Paid amount does not match'; end if;
  select * into b from bookings where id = t.booking_id;
  -- a tip-only sale: no revenue, no VAT (total 0), the tip sits in tips_aed and in tip lines per therapist
  insert into sales (client_id, booking_id, services_aed, total_aed, vat_aed, tips_aed, status, notes)
    values (b.client_id, b.id, 0, 0, 0, t.amount_aed, 'open', 'Tip paid online after the treatment') returning id into sid;
  n := array_length(t.therapist_ids, 1);
  share := floor(t.amount_aed / n * 100) / 100; rest := t.amount_aed - share * n;
  foreach tid in array t.therapist_ids loop
    i := i + 1;
    insert into sale_lines (sale_id, kind, description, amount_aed, therapist_id)
      values (sid, 'tip', 'Tip', share + case when i = 1 then rest else 0 end, tid);
  end loop;
  insert into payments (sale_id, method, amount_aed, reference) values (sid, 'card_link', t.amount_aed, concat_ws(' ', 'Ziina tip', t.pi_id));
  update sales set status = 'paid' where id = sid;
  update tip_payments set status = 'paid', paid_at = now(), sale_id = sid where id = t.id;
  insert into booking_feedback (booking_id) values (b.id) on conflict do nothing;
  update booking_feedback set tip_aed = t.amount_aed, tip_status = 'paid', updated_at = now() where booking_id = b.id;
  select string_agg(split_part(display_name, ' ', 1), ' and ') into who from staff where id = any(t.therapist_ids);
  insert into booking_events (booking_id, kind, detail) values (b.id, 'tip_paid', 'AED ' || t.amount_aed || ' for ' || who);
  return json_build_object('ok', true, 'sale', sid, 'for', who);
end $$;

create or replace function tips_pending() returns table (id uuid, pi_id text, amount_aed numeric)
language sql stable security definer set search_path = public as $$
  select id, pi_id, amount_aed from tip_payments where status = 'pending' and pi_id is not null and created_at > now() - interval '3 days'
$$;

revoke all on function tip_start(uuid, numeric, uuid), tip_set_intent(uuid, text), tip_record(uuid, numeric), tips_pending() from public, anon, authenticated;

-- the client's own name on each tip line for the therapist (she sees who thanked her)
create or replace function tip_lines(p_from date, p_to date, p_staff uuid default null)
returns table (sale_line_id uuid, staff_id uuid, therapist text, paid_at timestamptz, client_first_name text, method text,
  tip_aed numeric, fee_pct numeric, fee_aed numeric, net_aed numeric)
language sql stable security definer set search_path = public as $$
  with fees as (select payment_fee_pct f from business_settings),
  t as (
    select sl.id, sl.therapist_id, s.paid_at, concat_ws(' ', c.first_name, left(c.last_name, 1) || case when c.last_name is not null then '.' end) as client, sl.amount_aed,
      (select string_agg(distinct p.method, ' + ') from payments p where p.sale_id = s.id and p.amount_aed > 0) as method,
      coalesce((select sum(p.amount_aed * coalesce((fees.f ->> p.method)::numeric, 0)) / nullif(sum(p.amount_aed), 0)
                from payments p, fees where p.sale_id = s.id and p.amount_aed > 0), 0) as pct
    from sale_lines sl join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
    left join clients c on c.id = s.client_id
    where sl.kind = 'tip' and sl.therapist_id is not null
      and s.paid_at >= (p_from::timestamp at time zone 'Asia/Dubai') and s.paid_at < ((p_to + 1)::timestamp at time zone 'Asia/Dubai')
  )
  select t.id, t.therapist_id, st.display_name, t.paid_at, t.client, t.method, t.amount_aed, round(t.pct, 2),
    round(t.amount_aed * t.pct / 100, 2), t.amount_aed - round(t.amount_aed * t.pct / 100, 2)
  from t join staff st on st.id = t.therapist_id
  where (sees_pay() and (p_staff is null or t.therapist_id = p_staff))
     or t.therapist_id = staff_for_app(p_staff)
  order by t.paid_at desc
$$;

-- 2. team WhatsApp messages ------------------------------------------------------------------------
alter table business_settings add column if not exists team_notify_mode text not null default 'off' check (team_notify_mode in ('off', 'on')),
  add column if not exists team_notify_template text not null default 'lotus_team_update';

create table if not exists staff_notifications (
  id bigint generated always as identity primary key,
  staff_id uuid not null references staff(id),
  booking_id uuid references bookings(id) on delete cascade,
  kind text not null,              -- new, changed, cancelled, tip
  text text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  error text
);
create index if not exists staff_notifications_pending on staff_notifications (status, created_at);
alter table staff_notifications enable row level security;
drop policy if exists "office reads staff notifications" on staff_notifications;
create policy "office reads staff notifications" on staff_notifications for select to authenticated using (is_office());

create or replace function describe_item(bi booking_items) returns text language sql stable security definer set search_path = public as $$
  select to_char(bi.starts_at at time zone 'Asia/Dubai', 'Dy DD Mon, HH24:MI') || ', ' ||
    coalesce((select name from services where id = bi.service_id), bi.service_name, 'treatment') ||
    coalesce(', ' || (select a.area from bookings b join client_addresses a on a.id = b.address_id where b.id = bi.booking_id), '')
$$;

create or replace function queue_staff_item() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'service' or new.starts_at < now() - interval '1 hour' then return new; end if;
  if tg_op = 'INSERT' and new.therapist_id is not null then
    insert into staff_notifications (staff_id, booking_id, kind, text) values (new.therapist_id, new.booking_id, 'new', 'New booking: ' || describe_item(new));
  elsif tg_op = 'UPDATE' then
    if new.therapist_id is distinct from old.therapist_id then
      if old.therapist_id is not null then insert into staff_notifications (staff_id, booking_id, kind, text) values (old.therapist_id, new.booking_id, 'cancelled', 'Booking moved to someone else: ' || describe_item(old)); end if;
      if new.therapist_id is not null then insert into staff_notifications (staff_id, booking_id, kind, text) values (new.therapist_id, new.booking_id, 'new', 'New booking: ' || describe_item(new)); end if;
    elsif new.starts_at is distinct from old.starts_at or new.service_id is distinct from old.service_id then
      insert into staff_notifications (staff_id, booking_id, kind, text) values (new.therapist_id, new.booking_id, 'changed', 'Booking changed: ' || describe_item(new));
    end if;
  end if;
  return new;
end $$;
drop trigger if exists booking_items_notify on booking_items;
create trigger booking_items_notify after insert or update on booking_items for each row execute function queue_staff_item();

create or replace function queue_staff_booking() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('cancelled', 'no_show', 'forfeited') and old.status not in ('cancelled', 'no_show', 'forfeited') and new.status = 'cancelled' then
    insert into staff_notifications (staff_id, booking_id, kind, text)
      select distinct bi.therapist_id, new.id, 'cancelled', 'Booking cancelled: ' || describe_item(bi)
      from booking_items bi where bi.booking_id = new.id and bi.kind = 'service' and bi.therapist_id is not null and bi.starts_at > now();
  end if;
  return new;
end $$;
drop trigger if exists bookings_notify on bookings;
create trigger bookings_notify after update of status on bookings for each row execute function queue_staff_booking();

create or replace function queue_staff_tip() returns trigger language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if new.kind = 'tip' and new.therapist_id is not null then
    select first_name into c from sales s join clients cl on cl.id = s.client_id where s.id = new.sale_id;
    insert into staff_notifications (staff_id, booking_id, kind, text)
      values (new.therapist_id, (select booking_id from sales where id = new.sale_id), 'tip', 'You received a tip of AED ' || new.amount_aed || coalesce(' from ' || c, ''));
  end if;
  return new;
end $$;
drop trigger if exists sale_lines_tip_notify on sale_lines;
create trigger sale_lines_tip_notify after insert on sale_lines for each row execute function queue_staff_tip();

create or replace function staff_notifications_due() returns table (id bigint, phone text, name text, text text)
language sql stable security definer set search_path = public as $$
  select n.id, st.phone, split_part(st.display_name, ' ', 1), n.text
  from staff_notifications n join staff st on st.id = n.staff_id
  where n.status = 'pending' and n.created_at > now() - interval '12 hours'
  order by n.created_at limit 50
$$;
revoke all on function staff_notifications_due(), describe_item(booking_items) from public, anon, authenticated;

notify pgrst, 'reload schema';
