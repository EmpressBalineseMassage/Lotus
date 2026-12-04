-- LOTUS (5 Dec 2026):
-- 1. Operations executive (Kim, Sarah) sees each sale, but no totals or revenue.
-- 2. "Can see their own commission" as a role option (off for therapists for now).
-- 3. Tips with the bank fee taken off, visible to each therapist as separate lines.
-- 4. A thank-you page after the treatment: rating, tip, Google and TripAdvisor review, and a
--    "thank you" reward (free 15-minute head massage) once the team has seen a TripAdvisor review.

update permission_roles set perms = array(select unnest(perms) except select unnest(array['sales.see_totals', 'reports.access', 'reports.team', 'reports.vat']))
where name = 'Operations executive';

-- 2. own commission follows the role option (or the old business switch)
create or replace function public.therapist_day(p_date date, p_staff uuid default null)
returns table (
  item_id uuid, booking_id uuid, reference text, status booking_status, starts_at timestamptz, ends_at timestamptz,
  service text, guest_name text, client_first_name text, is_new boolean, pregnancy_week int, do_not_upsell boolean,
  team_notes text, booking_notes text, area text, address_text text, access_notes text, maps_url text, lat double precision, lng double precision,
  partner_names text, dropoff_at timestamptz, dropoff_driver text, pickup_at timestamptz, pickup_driver text,
  price_aed numeric, commission_aed numeric
)
language sql stable security definer set search_path = public as $$
  with me as (select staff_for_app(p_staff) as id)
  select i.id, b.id, b.reference, b.status, i.starts_at, i.ends_at,
    coalesce(s.name, i.service_name, 'Treatment'), i.guest_name, c.first_name,
    not exists (select 1 from bookings pb join booking_items pi on pi.booking_id = pb.id
                where pb.client_id = b.client_id and pb.status = 'checked_out' and pi.starts_at < i.starts_at),
    (select w from (select (40 - ceil((c.due_date - p_date) / 7.0))::int as w) x where c.due_date is not null and w between 1 and 42),
    c.do_not_upsell, c.team_notes, b.notes, a.area, a.address_text, a.access_notes, a.maps_url, a.lat, a.lng,
    (select string_agg(distinct st.display_name, ', ') from booking_items o join staff st on st.id = o.therapist_id
      where o.booking_id = b.id and o.therapist_id <> i.therapist_id),
    d.planned_at, dd.display_name, p.planned_at, pd.display_name,
    coalesce((select sum(sl.earned_aed) from sale_lines sl join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
              where sl.booking_item_id = i.id and sl.kind = 'service'), i.price_aed, s.price_aed),
    case when (select show_commission_to_therapists from business_settings) or has_perm('calendar.own_commission') or has_perm('team.pay') then
      round(coalesce((select sum(sl.earned_aed) from sale_lines sl join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
              where sl.booking_item_id = i.id and sl.kind = 'service'), i.price_aed, s.price_aed)
        * coalesce((select commission_pct from staff_pay where staff_id = me.id), 0) / 100, 2) end
  from booking_items i
  join me on i.therapist_id = me.id
  join bookings b on b.id = i.booking_id
  join clients c on c.id = b.client_id
  left join services s on s.id = i.service_id
  left join client_addresses a on a.id = b.address_id
  left join lateral (select r.* from rides r join ride_passengers rp on rp.ride_id = r.id
                     where r.booking_id = b.id and r.kind = 'dropoff' and rp.therapist_id = me.id limit 1) d on true
  left join staff dd on dd.id = d.driver_id
  left join lateral (select r.* from rides r join ride_passengers rp on rp.ride_id = r.id
                     where r.booking_id = b.id and r.kind = 'pickup' and rp.therapist_id = me.id limit 1) p on true
  left join staff pd on pd.id = p.driver_id
  where i.kind = 'service'
    and i.starts_at >= (p_date::timestamp at time zone 'Asia/Dubai')
    and i.starts_at < ((p_date + 1)::timestamp at time zone 'Asia/Dubai')
    and b.status not in ('cancelled', 'no_show', 'forfeited')
  order by i.starts_at
$$;

-- 3. bank fee per payment method, in percent (Amna fills these in Settings)
alter table business_settings add column if not exists payment_fee_pct jsonb not null
  default '{"card_link": 0, "card_terminal": 0, "bank_transfer": 0, "cash": 0, "other": 0}';

-- Every tip line with the fee taken off. The fee follows how the sale (or the tip itself) was paid.
create or replace function tip_lines(p_from date, p_to date, p_staff uuid default null)
returns table (sale_line_id uuid, staff_id uuid, therapist text, paid_at timestamptz, client_first_name text, method text,
  tip_aed numeric, fee_pct numeric, fee_aed numeric, net_aed numeric)
language sql stable security definer set search_path = public as $$
  with fees as (select payment_fee_pct f from business_settings),
  t as (
    select sl.id, sl.therapist_id, s.paid_at, c.first_name, sl.amount_aed,
      (select string_agg(distinct p.method, ' + ') from payments p where p.sale_id = s.id and p.amount_aed > 0) as method,
      coalesce((select sum(p.amount_aed * coalesce((fees.f ->> p.method)::numeric, 0)) / nullif(sum(p.amount_aed), 0)
                from payments p, fees where p.sale_id = s.id and p.amount_aed > 0), 0) as pct
    from sale_lines sl join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
    left join clients c on c.id = s.client_id
    where sl.kind = 'tip' and sl.therapist_id is not null
      and s.paid_at >= (p_from::timestamp at time zone 'Asia/Dubai') and s.paid_at < ((p_to + 1)::timestamp at time zone 'Asia/Dubai')
  )
  select t.id, t.therapist_id, st.display_name, t.paid_at, t.first_name, t.method, t.amount_aed, round(t.pct, 2),
    round(t.amount_aed * t.pct / 100, 2), t.amount_aed - round(t.amount_aed * t.pct / 100, 2)
  from t join staff st on st.id = t.therapist_id
  where (sees_pay() and (p_staff is null or t.therapist_id = p_staff))
     or t.therapist_id = staff_for_app(p_staff)
  order by t.paid_at desc
$$;

-- 4. Thank-you page: one private link per booking
alter table bookings add column if not exists public_token uuid not null default gen_random_uuid();
create unique index if not exists bookings_public_token on bookings (public_token);
alter table business_settings add column if not exists google_review_url text,
  add column if not exists tripadvisor_review_url text,
  add column if not exists tripadvisor_reward text not null default '15-minute head massage';

create table if not exists booking_feedback (
  booking_id uuid primary key references bookings(id) on delete cascade,
  rating smallint check (rating between 1 and 5),
  comment text,
  tip_aed numeric(10,2),
  tip_for text,
  tip_status text check (tip_status in ('asked', 'link_sent', 'paid', 'cancelled')),
  tripadvisor_claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table booking_feedback enable row level security;
drop policy if exists "office reads feedback" on booking_feedback;
create policy "office reads feedback" on booking_feedback for select to authenticated using (is_office());
drop policy if exists "office updates feedback" on booking_feedback;
create policy "office updates feedback" on booking_feedback for update to authenticated using (is_office());

create table if not exists client_rewards (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id),
  kind text not null default 'tripadvisor_thanks',
  description text not null,
  status text not null default 'to_check' check (status in ('to_check', 'active', 'used', 'declined')),
  booking_id uuid references bookings(id),
  used_booking_id uuid references bookings(id),
  created_at timestamptz not null default now(),
  checked_by uuid references staff(id),
  checked_at timestamptz
);
alter table client_rewards enable row level security;
drop policy if exists "office full access" on client_rewards;
create policy "office full access" on client_rewards for all to authenticated using (is_office()) with check (is_office());

-- What the thank-you page shows (only first names, nothing private).
create or replace function thanks_info(p_token uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'client', c.first_name,
    'date', (select min(starts_at) from booking_items where booking_id = b.id and kind = 'service'),
    'services', (select string_agg(distinct coalesce(sv.name, bi.service_name), ' + ') from booking_items bi left join services sv on sv.id = bi.service_id where bi.booking_id = b.id and bi.kind = 'service'),
    'therapists', (select json_agg(distinct split_part(st.display_name, ' ', 1)) from booking_items bi join staff st on st.id = bi.therapist_id where bi.booking_id = b.id and bi.kind = 'service'),
    'done', b.status in ('finished', 'checked_out'),
    'rating', f.rating, 'tip', f.tip_aed, 'tripadvisor', f.tripadvisor_claimed_at is not null,
    'google_url', st2.google_review_url, 'tripadvisor_url', st2.tripadvisor_review_url, 'reward', st2.tripadvisor_reward)
  from bookings b join clients c on c.id = b.client_id cross join business_settings st2
  left join booking_feedback f on f.booking_id = b.id
  where b.public_token = p_token
$$;

create or replace function thanks_submit(p_token uuid, p_rating int, p_comment text, p_tip numeric, p_tip_for text, p_tripadvisor boolean)
returns json language plpgsql security definer set search_path = public as $$
declare b bookings; f booking_feedback;
begin
  select * into b from bookings where public_token = p_token;
  if b.id is null then raise exception 'Link not found'; end if;
  if p_tip is not null and (p_tip < 0 or p_tip > 2000) then raise exception 'Please choose a tip between 0 and 2,000'; end if;
  insert into booking_feedback (booking_id) values (b.id) on conflict do nothing;
  update booking_feedback set
    rating = coalesce(p_rating, rating), comment = coalesce(nullif(trim(p_comment), ''), comment),
    tip_aed = case when p_tip > 0 then p_tip else tip_aed end, tip_for = coalesce(nullif(p_tip_for, ''), tip_for),
    tip_status = case when p_tip > 0 and tip_status is null then 'asked' else tip_status end,
    tripadvisor_claimed_at = case when p_tripadvisor and tripadvisor_claimed_at is null then now() else tripadvisor_claimed_at end,
    updated_at = now()
  where booking_id = b.id returning * into f;
  if p_tripadvisor and not exists (select 1 from client_rewards where client_id = b.client_id and booking_id = b.id and kind = 'tripadvisor_thanks') then
    insert into client_rewards (client_id, booking_id, description)
      values (b.client_id, b.id, 'Free ' || (select tripadvisor_reward from business_settings) || ': thank you for the TripAdvisor review');
  end if;
  if p_tip > 0 then
    insert into booking_events (booking_id, kind, detail) values (b.id, 'tip_offered', 'AED ' || p_tip || coalesce(' for ' || nullif(p_tip_for, ''), ''));
  end if;
  return json_build_object('ok', true);
end $$;

revoke all on function thanks_info(uuid), thanks_submit(uuid, int, text, numeric, text, boolean), tip_lines(date, date, uuid) from public;
grant execute on function thanks_info(uuid), thanks_submit(uuid, int, text, numeric, text, boolean) to anon, authenticated;
grant execute on function tip_lines(date, date, uuid) to authenticated;

-- Office: tips clients offered after their treatment that still need a payment link, and rewards to check.
create or replace function thanks_todo() returns table (booking_id uuid, reference text, client text, phone text, kind text, detail text, at timestamptz, reward_id uuid)
language sql stable security definer set search_path = public as $$
  select b.id, b.reference, concat_ws(' ', c.first_name, c.last_name),
    (select number from client_phones where client_id = c.id order by (kind = 'whatsapp') desc limit 1),
    'tip', 'AED ' || f.tip_aed || coalesce(' for ' || f.tip_for, ''), f.updated_at, null::uuid
  from booking_feedback f join bookings b on b.id = f.booking_id join clients c on c.id = b.client_id
  where is_office() and f.tip_status = 'asked'
  union all
  select b.id, b.reference, concat_ws(' ', c.first_name, c.last_name),
    (select number from client_phones where client_id = c.id order by (kind = 'whatsapp') desc limit 1),
    'tripadvisor', r.description, r.created_at, r.id
  from client_rewards r join clients c on c.id = r.client_id left join bookings b on b.id = r.booking_id
  where is_office() and r.status = 'to_check'
  order by 7
$$;
revoke all on function thanks_todo() from public, anon;
grant execute on function thanks_todo() to authenticated;

notify pgrst, 'reload schema';
