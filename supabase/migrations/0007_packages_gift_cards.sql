-- LOTUS: packages (prepaid sessions), monthly memberships and gift cards.
-- A package is paid when sold (VAT is due then); a session used later shows on the invoice at AED 0
-- and the therapist's commission is worked out on what the session was paid for (package price / sessions).

-- ---------- catalogue ----------
create table package_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  price_aed numeric(10,2) not null,
  validity_days int not null default 365,
  period text not null default 'once' check (period in ('once', 'monthly')),  -- monthly = membership that renews each month
  auto_renew_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table package_template_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references package_templates(id) on delete cascade,
  label text not null,                               -- e.g. "Balinese Massage 60 min"
  kind text not null default 'service' check (kind in ('service', 'surcharge')),
  service_ids uuid[] not null default '{}',          -- treatments this session can be used for
  sessions int not null check (sessions > 0),
  list_value_aed numeric(10,2) not null              -- single price of one session: a swap is allowed up to this value
);

-- ---------- what a client owns ----------
create table client_packages (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id),
  template_id uuid references package_templates(id),
  name text not null,
  price_aed numeric(10,2) not null,
  sale_id uuid references sales(id),
  starts_on date not null default (now() at time zone 'Asia/Dubai')::date,
  expires_on date not null,
  paused_on date,                                    -- while paused, the expiry date moves on when it restarts
  status text not null default 'active' check (status in ('active', 'paused', 'used', 'expired', 'cancelled')),
  auto_renew boolean not null default false,
  share_household boolean not null default true,     -- others in the household at the same address may use it
  notes text,
  fresha_ref text,
  created_at timestamptz not null default now()
);
create index client_packages_client on client_packages (client_id);

create table client_package_items (
  id uuid primary key default gen_random_uuid(),
  client_package_id uuid not null references client_packages(id) on delete cascade,
  label text not null,
  kind text not null default 'service' check (kind in ('service', 'surcharge')),
  service_ids uuid[] not null default '{}',
  sessions_total int not null,
  sessions_used int not null default 0 check (sessions_used >= 0),
  list_value_aed numeric(10,2) not null,
  paid_per_session_aed numeric(10,2) not null,       -- commission base for a session used from this package
  check (sessions_used <= sessions_total)
);

create table package_redemptions (
  id uuid primary key default gen_random_uuid(),
  client_package_item_id uuid not null references client_package_items(id),
  booking_id uuid references bookings(id),
  booking_item_id uuid references booking_items(id),
  sale_id uuid references sales(id),
  used_by_client_id uuid references clients(id),
  service_name text,
  swapped boolean not null default false,            -- used for another treatment of equal value
  redeemed_at timestamptz not null default now(),
  recorded_by uuid references staff(id),
  reversed_at timestamptz                            -- when the checkout was reopened with a credit note
);
create index package_redemptions_item on package_redemptions (client_package_item_id);

-- ---------- gift cards ----------
create table gift_cards (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  issued_value_aed numeric(10,2) not null,
  balance_aed numeric(10,2) not null check (balance_aed >= 0),
  issued_on date not null default (now() at time zone 'Asia/Dubai')::date,
  expires_on date,
  purchaser_client_id uuid references clients(id),
  recipient_name text,
  message text,
  sale_id uuid references sales(id),
  source text not null default 'lotus' check (source in ('lotus', 'website', 'fresha')),
  status text not null default 'active' check (status in ('active', 'used', 'expired', 'void')),
  created_at timestamptz not null default now()
);

-- reserve a gift card on a booking ("paid by gift card"), used at checkout
alter table bookings add column if not exists gift_card_id uuid references gift_cards(id);

alter table payments add column if not exists gift_card_id uuid references gift_cards(id);

do $$
declare t text;
begin
  foreach t in array array['package_templates', 'package_template_items', 'client_packages', 'client_package_items', 'package_redemptions', 'gift_cards']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "office reads" on %I for select to authenticated using (is_office())', t);
    execute format('create trigger log_%s after insert or update or delete on %I for each row execute function log_activity()', t, t);
  end loop;
end $$;
-- the catalogue is edited by owners; everything else goes through the functions below
create policy "owner edits templates" on package_templates for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
create policy "owner edits template items" on package_template_items for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');

-- ---------- helpers ----------
create or replace function new_gift_card_code() returns text language plpgsql set search_path = public as $$
declare c text;
begin
  loop
    -- 8 letters and digits, without look-alikes (0/O, 1/I/L)
    select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '') into c from generate_series(1, 8);
    exit when not exists (select 1 from gift_cards where code = c);
  end loop;
  return c;
end $$;

-- A stand-alone sale (package or gift card), paid in full.
create or replace function sell_item(p_client uuid, p_kind text, p_description text, p_amount numeric, p_payments jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; paid numeric;
begin
  if not is_office() then raise exception 'Only the office can sell.'; end if;
  insert into sales (client_id, created_by, services_aed, total_aed, vat_aed)
    values (p_client, my_staff_id(), 0, p_amount, round(p_amount * 5 / 105, 2)) returning id into sid;
  insert into sale_lines (sale_id, kind, description, amount_aed) values (sid, p_kind, p_description, p_amount);
  insert into payments (sale_id, method, amount_aed, reference, recorded_by)
    select sid, x->>'method', (x->>'amount_aed')::numeric, nullif(x->>'reference', ''), my_staff_id()
    from jsonb_array_elements(coalesce(p_payments, '[]')) x where (x->>'amount_aed')::numeric <> 0;
  select coalesce(sum(amount_aed), 0) into paid from payments where sale_id = sid;
  if paid < p_amount and coalesce(my_role() <> 'owner', true) then
    raise exception 'AED % is still open. Part payments need an owner.', p_amount - paid;
  end if;
  update sales set status = 'paid' where id = sid;
  return sid;
end $$;

-- Sell a package from the catalogue, or a custom one (p_custom: { name, price_aed, validity_days, items: [{ label, kind, service_ids, sessions, list_value_aed }] }).
create or replace function sell_package(p_client uuid, p_template uuid, p_custom jsonb, p_payments jsonb, p_price numeric default null,
  p_auto_renew boolean default null, p_starts date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare t package_templates; cp uuid; sid uuid; total_sessions int; price numeric; nm text; days int; items jsonb;
begin
  if p_template is not null then
    select * into t from package_templates where id = p_template and active;
    if t.id is null then raise exception 'Package not found.'; end if;
    nm := t.name; days := case when t.period = 'monthly' then 31 else t.validity_days end; price := coalesce(p_price, t.price_aed);
    select jsonb_agg(jsonb_build_object('label', label, 'kind', kind, 'service_ids', service_ids, 'sessions', sessions, 'list_value_aed', list_value_aed))
      into items from package_template_items where template_id = t.id;
  else
    nm := p_custom->>'name'; days := coalesce((p_custom->>'validity_days')::int, 365); price := coalesce(p_price, (p_custom->>'price_aed')::numeric);
    items := p_custom->'items';
  end if;
  if items is null or jsonb_array_length(items) = 0 then raise exception 'A package needs at least one session.'; end if;
  select sum((x->>'sessions')::int) into total_sessions from jsonb_array_elements(items) x;

  sid := sell_item(p_client, 'package', 'Package: ' || nm, price, p_payments);
  insert into client_packages (client_id, template_id, name, price_aed, sale_id, starts_on, expires_on, auto_renew)
    values (p_client, p_template, nm, price, sid, coalesce(p_starts, (now() at time zone 'Asia/Dubai')::date),
            coalesce(p_starts, (now() at time zone 'Asia/Dubai')::date) + days, coalesce(p_auto_renew, t.auto_renew_default, false))
    returning id into cp;
  -- what one session was paid for: the package price spread over the list value of its sessions
  insert into client_package_items (client_package_id, label, kind, service_ids, sessions_total, list_value_aed, paid_per_session_aed)
    select cp, x->>'label', coalesce(x->>'kind', 'service'), coalesce(array(select jsonb_array_elements_text(x->'service_ids'))::uuid[], '{}'),
      (x->>'sessions')::int, (x->>'list_value_aed')::numeric,
      round(price * (x->>'list_value_aed')::numeric / nullif((select sum((y->>'sessions')::int * (y->>'list_value_aed')::numeric) from jsonb_array_elements(items) y), 0), 2)
    from jsonb_array_elements(items) x;
  return cp;
end $$;

create or replace function sell_gift_card(p_purchaser uuid, p_value numeric, p_recipient text, p_message text, p_payments jsonb, p_valid_months int default 6)
returns text language plpgsql security definer set search_path = public as $$
declare sid uuid; c text;
begin
  if p_value <= 0 then raise exception 'A gift card needs a value.'; end if;
  c := new_gift_card_code();
  sid := sell_item(p_purchaser, 'gift_card', 'Gift card ' || c, p_value, p_payments);
  -- a gift card is a voucher for any treatment: no VAT until it is used (multi-purpose voucher)
  update sales set vat_aed = 0 where id = sid;
  insert into gift_cards (code, issued_value_aed, balance_aed, expires_on, purchaser_client_id, recipient_name, message, sale_id)
    values (c, p_value, p_value, (now() at time zone 'Asia/Dubai')::date + make_interval(months => p_valid_months), p_purchaser, p_recipient, p_message, sid);
  return c;
end $$;

-- Pause, restart, change validity, cancel, auto-renew on/off.
create or replace function update_client_package(p_id uuid, p_action text, p_date date default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare cp client_packages; today date := (now() at time zone 'Asia/Dubai')::date;
begin
  if not is_office() then raise exception 'Only the office can change packages.'; end if;
  select * into cp from client_packages where id = p_id for update;
  if cp.id is null then raise exception 'Package not found.'; end if;
  if p_action = 'pause' then
    if cp.status <> 'active' then raise exception 'Only an active package can be paused.'; end if;
    update client_packages set status = 'paused', paused_on = today where id = p_id;
  elsif p_action = 'resume' then
    if cp.status <> 'paused' then raise exception 'This package is not paused.'; end if;
    update client_packages set status = 'active', expires_on = expires_on + (today - paused_on), paused_on = null where id = p_id;
  elsif p_action = 'set_expiry' then
    update client_packages set expires_on = p_date, status = case when status = 'expired' and p_date >= today then 'active' else status end where id = p_id;
  elsif p_action = 'cancel' then
    update client_packages set status = 'cancelled' where id = p_id;
  elsif p_action = 'auto_renew_on' then
    update client_packages set auto_renew = true where id = p_id;
  elsif p_action = 'auto_renew_off' then
    update client_packages set auto_renew = false where id = p_id;
  else
    raise exception 'Unknown action %', p_action;
  end if;
  if p_note is not null then update client_packages set notes = concat_ws(E'\n', notes, p_note) where id = p_id; end if;
end $$;

-- Packages a client may use today: her own, and household ones shared at the same address.
create or replace function usable_packages(p_client uuid, p_address uuid default null)
returns table (client_package_id uuid, item_id uuid, owner_client_id uuid, owner_name text, package_name text, label text, kind text,
  service_ids uuid[], sessions_left int, list_value_aed numeric, paid_per_session_aed numeric, expires_on date, same_address boolean)
language sql stable security definer set search_path = public as $$
  select cp.id, i.id, cp.client_id, c.first_name || coalesce(' ' || c.last_name, ''), cp.name, i.label, i.kind, i.service_ids,
    i.sessions_total - i.sessions_used, i.list_value_aed, i.paid_per_session_aed, cp.expires_on,
    cp.client_id = p_client or p_address is null or exists (
      select 1 from client_addresses mine, client_addresses theirs
      where mine.id = p_address and theirs.client_id = cp.client_id
        and (theirs.id = mine.id or lower(trim(theirs.address_text)) = lower(trim(mine.address_text))))
  from client_packages cp
  join client_package_items i on i.client_package_id = cp.id
  join clients c on c.id = cp.client_id
  where is_office()
    and cp.status = 'active' and cp.expires_on >= (now() at time zone 'Asia/Dubai')::date
    and i.sessions_used < i.sessions_total
    and (cp.client_id = p_client or (cp.share_household and c.household_id is not null
         and c.household_id = (select household_id from clients where id = p_client)))
  order by cp.client_id = p_client desc, cp.expires_on
$$;

revoke all on function sell_item(uuid, text, text, numeric, jsonb), sell_package(uuid, uuid, jsonb, jsonb, numeric, boolean, date),
  sell_gift_card(uuid, numeric, text, text, jsonb, int), update_client_package(uuid, text, date, text), usable_packages(uuid, uuid) from public, anon;
grant execute on function sell_package(uuid, uuid, jsonb, jsonb, numeric, boolean, date), sell_gift_card(uuid, numeric, text, text, jsonb, int),
  update_client_package(uuid, text, date, text), usable_packages(uuid, uuid) to authenticated;

-- ---------- checkout with gift cards and packages ----------
-- p_redemptions: [{ item_id (client_package_items), booking_item_id (null for the surcharge), service_name, swapped }]
-- Gift card payments: { method: 'gift_card', reference: code, amount_aed }
create or replace function checkout_booking(p_sale jsonb, p_lines jsonb, p_payments jsonb, p_finish boolean default true, p_redemptions jsonb default '[]')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
  paid numeric;
  due numeric := (p_sale->>'total_aed')::numeric + coalesce((p_sale->>'tips_aed')::numeric, 0);
  approver uuid;
  x jsonb;
  g gift_cards;
  it client_package_items;
  bk bookings;
begin
  if not is_office() then raise exception 'Only the office can check out.'; end if;
  select * into bk from bookings where id = (p_sale->>'booking_id')::uuid;

  select id into sid from sales where booking_id = bk.id and status = 'open' and kind = 'invoice' for update;
  if sid is null then
    insert into sales (booking_id, client_id, created_by) values (bk.id, bk.client_id, my_staff_id()) returning id into sid;
  end if;

  for x in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    continue when (x->>'amount_aed')::numeric = 0;
    if x->>'method' = 'gift_card' then
      select * into g from gift_cards where upper(code) = upper(trim(x->>'reference')) for update;
      if g.id is null then raise exception 'Gift card % not found.', x->>'reference'; end if;
      if g.status <> 'active' or (g.expires_on is not null and g.expires_on < (now() at time zone 'Asia/Dubai')::date) then
        raise exception 'Gift card % is not valid (%).', g.code, case when g.status <> 'active' then g.status else 'expired' end;
      end if;
      if g.balance_aed < (x->>'amount_aed')::numeric then raise exception 'Gift card % has only AED % left.', g.code, g.balance_aed; end if;
      update gift_cards set balance_aed = balance_aed - (x->>'amount_aed')::numeric,
        status = case when balance_aed - (x->>'amount_aed')::numeric = 0 then 'used' else status end where id = g.id;
      insert into payments (sale_id, method, amount_aed, reference, gift_card_id, recorded_by) values (sid, 'gift_card', (x->>'amount_aed')::numeric, g.code, g.id, my_staff_id());
    else
      insert into payments (sale_id, method, amount_aed, reference, note, recorded_by)
        values (sid, x->>'method', (x->>'amount_aed')::numeric, nullif(x->>'reference', ''), nullif(x->>'note', ''), my_staff_id());
    end if;
  end loop;

  select coalesce(sum(amount_aed), 0) into paid from payments where sale_id = sid;

  if not p_finish then
    if paid > 0 then update bookings set status = 'confirmed' where id = bk.id and status = 'booked_unpaid'; end if;
    return sid;
  end if;

  if paid < due then
    if coalesce((p_sale->>'part_payment_approved')::boolean, false) and my_role() = 'owner' then approver := my_staff_id();
    else raise exception 'AED % is still open. Part payments need an owner''s approval.', due - paid; end if;
  end if;

  for x in select * from jsonb_array_elements(coalesce(p_redemptions, '[]'::jsonb)) loop
    select * into it from client_package_items where id = (x->>'item_id')::uuid for update;
    if it.id is null or it.sessions_used >= it.sessions_total then raise exception 'No sessions left on this package.'; end if;
    update client_package_items set sessions_used = sessions_used + 1 where id = it.id;
    insert into package_redemptions (client_package_item_id, booking_id, booking_item_id, sale_id, used_by_client_id, service_name, swapped, recorded_by)
      values (it.id, bk.id, nullif(x->>'booking_item_id', '')::uuid, sid, bk.client_id, x->>'service_name', coalesce((x->>'swapped')::boolean, false), my_staff_id());
    update client_packages cp set status = 'used' where cp.id = it.client_package_id
      and not exists (select 1 from client_package_items i where i.client_package_id = cp.id and i.sessions_used < i.sessions_total);
  end loop;

  delete from sale_lines where sale_id = sid;
  insert into sale_lines (sale_id, kind, description, booking_item_id, therapist_id, amount_aed, earned_aed, position)
  select sid, l->>'kind', l->>'description', nullif(l->>'booking_item_id', '')::uuid, nullif(l->>'therapist_id', '')::uuid,
         (l->>'amount_aed')::numeric, nullif(l->>'earned_aed', '')::numeric, (ord - 1)::smallint
  from jsonb_array_elements(p_lines) with ordinality as t(l, ord);

  update sales set
    services_aed = (p_sale->>'services_aed')::numeric,
    couple_adjust_aed = coalesce((p_sale->>'couple_adjust_aed')::numeric, 0),
    discount_type = nullif(p_sale->>'discount_type', ''),
    discount_value = nullif(p_sale->>'discount_value', '')::numeric,
    discount_aed = coalesce((p_sale->>'discount_aed')::numeric, 0),
    discount_reason = nullif(p_sale->>'discount_reason', ''),
    surcharge_aed = coalesce((p_sale->>'surcharge_aed')::numeric, 0),
    late_fee_aed = coalesce((p_sale->>'late_fee_aed')::numeric, 0),
    total_aed = (p_sale->>'total_aed')::numeric,
    vat_aed = (p_sale->>'vat_aed')::numeric,
    tips_aed = coalesce((p_sale->>'tips_aed')::numeric, 0),
    notes = nullif(p_sale->>'notes', ''),
    part_payment_approved_by = approver,
    status = 'paid'
  where id = sid;

  update bookings set status = 'checked_out', late_start_fee_aed = coalesce((p_sale->>'late_fee_aed')::numeric, 0), gift_card_id = null where id = bk.id;
  return sid;
end $$;
drop function if exists checkout_booking(jsonb, jsonb, jsonb, boolean);
revoke all on function checkout_booking(jsonb, jsonb, jsonb, boolean, jsonb) from public, anon;
grant execute on function checkout_booking(jsonb, jsonb, jsonb, boolean, jsonb) to authenticated;

-- Reopening a checkout also gives back package sessions; gift card money stays as a payment on the new checkout.
create or replace function credit_sale(p_sale uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s sales; cn uuid;
begin
  if not is_office() then raise exception 'Only the office can issue credit notes.'; end if;
  select * into s from sales where id = p_sale for update;
  if s.id is null or s.status <> 'paid' or s.kind <> 'invoice' then raise exception 'Only a paid invoice can be credited.'; end if;
  if s.booking_id is null then raise exception 'Package and gift card sales are refunded by the owner, not reopened.'; end if;
  insert into sales (kind, status, booking_id, client_id, credit_note_for, services_aed, couple_adjust_aed, discount_type, discount_value,
    discount_aed, discount_reason, surcharge_aed, late_fee_aed, total_aed, vat_aed, tips_aed, notes, created_by, paid_at)
  values ('credit_note', 'paid', s.booking_id, s.client_id, s.id, -s.services_aed, -s.couple_adjust_aed, s.discount_type, s.discount_value,
    -s.discount_aed, s.discount_reason, -s.surcharge_aed, -s.late_fee_aed, -s.total_aed, -s.vat_aed, -s.tips_aed, p_reason, my_staff_id(), now())
  returning id into cn;
  insert into sale_lines (sale_id, kind, description, booking_item_id, therapist_id, amount_aed, earned_aed, position)
    select cn, kind, description, booking_item_id, therapist_id, -amount_aed, -earned_aed, position from sale_lines where sale_id = s.id;
  insert into payments (sale_id, method, amount_aed, reference, gift_card_id, note, recorded_by)
    select cn, method, -amount_aed, reference, gift_card_id, 'Moved to the new checkout', my_staff_id() from payments where sale_id = s.id;
  update client_package_items i set sessions_used = sessions_used - r.n
    from (select client_package_item_id, count(*) n from package_redemptions where sale_id = s.id and reversed_at is null group by 1) r
    where i.id = r.client_package_item_id;
  update client_packages set status = 'active'
    where status = 'used' and id in (select i.client_package_id from package_redemptions r join client_package_items i on i.id = r.client_package_item_id where r.sale_id = s.id);
  update package_redemptions set reversed_at = now() where sale_id = s.id and reversed_at is null;
  update sales set status = 'credited' where id = s.id;
  insert into sales (booking_id, client_id, created_by, notes) values (s.booking_id, s.client_id, my_staff_id(), 'Reopened after ' || coalesce(s.number, 'invoice'))
    returning id into cn;
  insert into payments (sale_id, method, amount_aed, reference, gift_card_id, note, recorded_by)
    select cn, method, amount_aed, reference, gift_card_id, 'Paid on ' || coalesce(s.number, 'the earlier invoice'), my_staff_id() from payments where sale_id = s.id;
  update bookings set status = 'finished' where id = s.booking_id and status = 'checked_out';
  return cn;
end $$;

notify pgrst, 'reload schema';
