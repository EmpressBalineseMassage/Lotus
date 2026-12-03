-- LOTUS switch-on: seed, logins and migrations 0003 onwards in the right order (built from the files listed below).
-- Run once in the Supabase SQL editor on a database that has 0001 and 0002 only.
-- ===== supabase/seed/0001_team_cars_services.sql
-- LOTUS seed: team, cars and the 2027 price list (valid from 1 January 2027).
-- Weekly days off: 0 = Sunday, 1 = Monday, 2 = Tuesday, 3 = Wednesday, 4 = Thursday.

insert into staff (full_name, display_name, role, weekly_day_off) values
  ('Ni Made', 'Ni Made', 'therapist', '{2}'),
  ('Siti', 'Siti', 'therapist', '{3}'),
  ('Ari', 'Ari', 'therapist', '{2}'),
  ('Wina', 'Wina', 'therapist', '{3}'),
  ('Yuli', 'Yuli', 'therapist', '{2}'),
  ('Ni Luh Putu Kertiningsih', 'Putu', 'therapist', '{4}'),
  ('Dewi', 'Dewi', 'therapist', '{1}'),
  ('Ni Putu Kartini', 'Tini', 'therapist', '{4}'),
  ('Abdelhameed', 'Abdelhameed', 'driver', '{3}'),
  ('Idris', 'Idris', 'driver', '{4}'),
  ('Osman', 'Osman', 'driver', '{2}'),
  ('Murteda', 'Murteda', 'driver', '{3}'),
  ('Bilal', 'Bilal', 'driver', '{}');

update staff set preferred_language = 'ar' where role = 'driver';

insert into vehicles (name, therapist_capacity, bed_capacity, default_driver_id) values
  ('Van 1', 4, 4, (select id from staff where display_name = 'Abdelhameed')),
  ('Van 2', 4, 4, (select id from staff where display_name = 'Idris')),
  ('CMC', 3, 3, (select id from staff where display_name = 'Osman')),
  ('Small car', 2, 2, (select id from staff where display_name = 'Murteda'));

-- Massages: one row per treatment and duration. Couple prices are worked out by rule
-- (both single prices minus AED 25), so they are not stored here.
insert into services (name, category, duration_min, price_aed)
select t.name, 'massage', d.mins, d.price
from (values
  ('Balinese Massage', 400, 525, 650),
  ('Foot Massage', 400, 525, 650),
  ('Reflexology', 400, 525, 650),
  ('Aromatherapy', 475, 600, 725),
  ('Warm Oil Massage', 475, 600, 725),
  ('Hot Stone Massage', 525, 650, 775),
  ('Cupping', 525, 650, 775),
  ('Deep Tissue Massage', 475, 600, 725),
  ('Sport Massage', 475, 600, 725),
  ('Muscle Relief Focus', 475, 600, 725),
  ('Lymphatic Drainage', 475, 600, 725),
  ('Madero Therapy', 475, 600, 725)
) as t(name, p60, p90, p120)
cross join lateral (values (60, t.p60), (90, t.p90), (120, t.p120)) as d(mins, price);

insert into services (name, category, duration_min, price_aed, min_notice_hours) values
  ('Harmony Transcendence', 'signature', 60, 999, 24),
  ('Harmony Transcendence', 'signature', 90, 1499, 24),
  ('Prenatal or Postnatal Massage', 'prenatal', 60, 425, 0),
  ('Prenatal or Postnatal Massage', 'prenatal', 90, 525, 0),
  ('Prenatal Massage + Head & Face', 'prenatal', 90, 575, 0),
  ('Prenatal Massage + Head & Face', 'prenatal', 120, 675, 0),
  ('Prenatal Massage + Body Scrub', 'prenatal', 90, 625, 0),
  ('Prenatal Massage + Body Scrub', 'prenatal', 120, 725, 0),
  ('Prenatal Massage + Facial', 'prenatal', 90, 625, 0),
  ('Prenatal Massage + Facial', 'prenatal', 120, 725, 0),
  ('Prenatal Massage + Gua Sha Hair Oil', 'prenatal', 90, 625, 0),
  ('Prenatal Massage + Gua Sha Hair Oil', 'prenatal', 120, 725, 0),
  ('Basic Facial', 'facial', 45, 450, 0),
  ('Oxygeno Facial', 'facial', 60, 600, 0),
  ('Deep Cleansing Facial', 'facial', 60, 600, 0),
  ('Lymphatic Facial', 'facial', 60, 600, 0),
  ('HydraFacial Mini', 'facial', 30, 450, 0),
  ('HydraFacial', 'facial', 60, 600, 0),
  ('Signature HydraFacial', 'facial', 90, 850, 0),
  ('Madero Therapy + Cavitation & RF', 'body contouring', 90, 685, 0),
  ('Madero Therapy + Cavitation & RF', 'body contouring', 120, 810, 0),
  ('Head, Foot or Facial Massage (add-on)', 'add-on', 30, 180, 0),
  ('Body Scrub (add-on)', 'add-on', 30, 200, 0),
  ('Facial Treatment (add-on)', 'add-on', 30, 250, 0),
  ('Gua Sha Hair Oil Treatment (add-on)', 'add-on', 30, 250, 0);

-- ===== supabase/migrations/0003_logins_and_access.sql
-- LOTUS: staff logins and access rules per role.
-- Apply only after the staff who need access have an email in the staff table,
-- because from here on the app needs a login to read or change anything.

alter table staff add column if not exists email text unique;

-- Who is the logged-in person? (null when not linked to an active staff member)
create or replace function public.my_staff_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from staff where auth_user_id = auth.uid() and active
$$;

create or replace function public.my_role() returns staff_role
language sql stable security definer set search_path = public as $$
  select role from staff where auth_user_id = auth.uid() and active
$$;

-- Owner, ops coordinator and VA work in the back office.
create or replace function public.is_office() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('owner', 'ops_coordinator', 'va'), false)
$$;

-- On first login, link the login to the staff member with the same email.
create or replace function public.claim_staff() returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  update staff set auth_user_id = auth.uid()
   where auth_user_id is null and active and lower(email) = lower(auth.email())
  returning id into sid;
  return coalesce(sid, my_staff_id());
end $$;

revoke all on function public.claim_staff() from public, anon;
grant execute on function public.claim_staff(), public.my_role(), public.my_staff_id(), public.is_office() to authenticated;

-- Back office: full access to the operational tables.
do $$
declare t text;
begin
  foreach t in array array['staff', 'vehicles', 'staff_absences', 'households', 'clients', 'client_phones',
                           'client_addresses', 'services', 'bookings', 'booking_items', 'rides', 'ride_passengers', 'uber_rides']
  loop
    execute format('create policy "office full access" on %I for all to authenticated using (is_office()) with check (is_office())', t);
  end loop;
end $$;

-- Everyone logged in can read their own staff record.
create policy "own staff record" on staff for select to authenticated using (auth_user_id = auth.uid());

-- Activity log: back office can read, nobody edits it by hand (rows come from triggers).
create policy "office reads log" on activity_log for select to authenticated using (is_office());

-- Requests: back office only, no more access without login.
drop policy if exists "requests readable" on requests;
drop policy if exists "requests insertable" on requests;
drop policy if exists "requests updatable" on requests;
revoke all on requests from anon;
create policy "office reads requests" on requests for select to authenticated using (is_office());
create policy "office adds requests" on requests for insert to authenticated with check (is_office());
create policy "office updates requests" on requests for update to authenticated using (is_office()) with check (is_office());

-- Driver and therapist access (their own rides and bookings, never prices or client phones)
-- is added with the phone apps.

notify pgrst, 'reload schema';

-- ===== supabase/seed/0002_office_staff.sql

-- ===== supabase/migrations/0004_fresha_history.sql
-- Fields needed to keep the Fresha history (clients and appointments) in LOTUS.

alter table clients
  add column if not exists tags text[] not null default '{}',
  add column if not exists blocked boolean not null default false,
  add column if not exists block_reason text,
  add column if not exists loyalty_points integer not null default 0,
  add column if not exists merged_into uuid references clients(id),
  add column if not exists birthday_md text check (birthday_md ~ '^\d\d-\d\d$');  -- MM-DD, also when the year is unknown (birthday gift)

alter table bookings
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancellation_reason text,
  add column if not exists fees_charged_aed numeric(10,2) not null default 0,
  add column if not exists created_by_name text,          -- who booked it in Fresha
  add column if not exists source text not null default 'lotus' check (source in ('lotus', 'fresha'));

alter table booking_items
  add column if not exists service_name text,             -- name at the time of booking
  add column if not exists category text,
  add column if not exists kind text not null default 'service' check (kind in ('service', 'fee')),
  add column if not exists price_aed numeric(10,2),       -- what was charged, after discount
  add column if not exists fresha_ref text unique;

create index if not exists booking_items_starts_at on booking_items (starts_at);
create index if not exists booking_items_therapist on booking_items (therapist_id, starts_at);
create index if not exists bookings_client on bookings (client_id);
create index if not exists client_phones_number on client_phones (number);

notify pgrst, 'reload schema';

-- ===== supabase/migrations/0005_team_apps.sql
-- LOTUS: what therapists and drivers see on their phones, and the two buttons they press.
-- They never read the tables directly: these functions return only what they need
-- (no prices, no commission, no client surnames or phone numbers for drivers).
-- The back office can call them for any team member to preview their screen.

create or replace function public.staff_for_app(p_staff uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if p_staff is not null and p_staff <> coalesce(my_staff_id(), '00000000-0000-0000-0000-000000000000') then
    if not is_office() then raise exception 'not allowed'; end if;
    return p_staff;
  end if;
  if my_staff_id() is null then raise exception 'not linked to a team member'; end if;
  return my_staff_id();
end $$;

-- Therapist: her bookings for one Dubai day, with the rides that take her there and back.
create or replace function public.therapist_day(p_date date, p_staff uuid default null)
returns table (
  item_id uuid, booking_id uuid, reference text, status booking_status, starts_at timestamptz, ends_at timestamptz,
  service text, guest_name text, client_first_name text, is_new boolean, pregnancy_week int, do_not_upsell boolean,
  team_notes text, booking_notes text, area text, address_text text, access_notes text, maps_url text, lat double precision, lng double precision,
  partner_names text, dropoff_at timestamptz, dropoff_driver text, pickup_at timestamptz, pickup_driver text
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
    d.planned_at, dd.display_name, p.planned_at, pd.display_name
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

-- Driver: his rides for one Dubai day, in order.
create or replace function public.driver_day(p_date date, p_staff uuid default null)
returns table (
  ride_id uuid, kind text, planned_at timestamptz, done_at timestamptz, booking_id uuid, reference text, booking_status booking_status,
  starts_at timestamptz, ends_at timestamptz, therapists text, vehicle text, area text, address_text text, access_notes text,
  maps_url text, lat double precision, lng double precision, outside_dubai boolean, note text
)
language sql stable security definer set search_path = public as $$
  with me as (select staff_for_app(p_staff) as id)
  select r.id, r.kind, r.planned_at, r.done_at, b.id, b.reference, b.status,
    (select min(starts_at) from booking_items where booking_id = b.id and kind = 'service'),
    (select max(ends_at) from booking_items where booking_id = b.id and kind = 'service'),
    (select string_agg(st.display_name, ', ' order by st.display_name) from ride_passengers rp join staff st on st.id = rp.therapist_id where rp.ride_id = r.id),
    v.name, a.area, a.address_text, a.access_notes, a.maps_url, coalesce(r.to_lat, a.lat), coalesce(r.to_lng, a.lng),
    coalesce(a.outside_dubai, false), r.note
  from rides r
  join me on r.driver_id = me.id
  left join bookings b on b.id = r.booking_id
  left join client_addresses a on a.id = b.address_id
  left join vehicles v on v.id = r.vehicle_id
  where r.planned_at >= (p_date::timestamp at time zone 'Asia/Dubai')
    and r.planned_at < ((p_date + 1)::timestamp at time zone 'Asia/Dubai')
    and (b.id is null or b.status not in ('cancelled', 'no_show', 'forfeited'))
  order by r.planned_at
$$;

-- Driver taps "Dropped off" (booking becomes Arrived) or "Picked up".
create or replace function public.mark_ride_done(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r rides;
begin
  select * into r from rides where id = p_ride;
  if r.id is null then raise exception 'ride not found'; end if;
  if r.driver_id is distinct from my_staff_id() and not is_office() then raise exception 'not your ride'; end if;
  update rides set done_at = coalesce(done_at, now()) where id = p_ride;
  if r.kind = 'dropoff' and r.booking_id is not null then
    update bookings set status = 'arrived' where id = r.booking_id and status in ('booked_unpaid', 'confirmed');
  end if;
end $$;

-- Therapist taps "Finished". Checkout stays with the office.
create or replace function public.mark_finished(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare bid uuid; tid uuid;
begin
  select booking_id, therapist_id into bid, tid from booking_items where id = p_item;
  if bid is null then raise exception 'booking not found'; end if;
  if tid is distinct from my_staff_id() and not is_office() then raise exception 'not your booking'; end if;
  update bookings set status = 'finished' where id = bid and status in ('booked_unpaid', 'confirmed', 'arrived');
end $$;

revoke all on function public.staff_for_app(uuid), public.therapist_day(date, uuid), public.driver_day(date, uuid),
  public.mark_ride_done(uuid), public.mark_finished(uuid) from public, anon;
grant execute on function public.therapist_day(date, uuid), public.driver_day(date, uuid),
  public.mark_ride_done(uuid), public.mark_finished(uuid) to authenticated;
grant execute on function public.staff_for_app(uuid) to authenticated;

-- Default car per driver is already on vehicles.default_driver_id. Rides need an index for the day lists.
create index if not exists rides_driver_day on rides (driver_id, planned_at);
create index if not exists rides_booking on rides (booking_id);

notify pgrst, 'reload schema';

-- ===== supabase/migrations/0006_sales.sql
-- LOTUS: checkout. A sale belongs to a booking (or stands alone, e.g. a gift card sale later).
-- Prices include 5% VAT. Discounts apply to services only; the evening surcharge and late-start fee are never discounted.
-- A paid sale is never edited: it is reversed with a credit note and a new sale is made.

create table business_settings (
  id boolean primary key default true check (id),      -- one row
  legal_name text not null default 'Derko Empire FZC',
  trading_name text not null default 'Empress Balinese Massage',
  trn text,                                            -- VAT registration number, printed on tax invoices
  address text,
  email text,
  phone text,
  invoice_footer text
);
insert into business_settings default values;

create sequence invoice_no_seq start 1;
create sequence credit_note_no_seq start 1;

create table sales (
  id uuid primary key default gen_random_uuid(),
  number text unique,                                  -- INV-000001 or CN-000001, given when paid / issued
  kind text not null default 'invoice' check (kind in ('invoice', 'credit_note')),
  status text not null default 'open' check (status in ('open', 'paid', 'credited')),
  booking_id uuid references bookings(id),
  client_id uuid references clients(id),
  credit_note_for uuid references sales(id),          -- on a credit note: the invoice it reverses
  services_aed numeric(10,2) not null default 0,      -- single prices added up
  couple_adjust_aed numeric(10,2) not null default 0, -- couple price (negative)
  discount_type text check (discount_type in ('amount', 'percent')),
  discount_value numeric(10,2),
  discount_aed numeric(10,2) not null default 0,
  discount_reason text,
  surcharge_aed numeric(10,2) not null default 0,
  late_fee_aed numeric(10,2) not null default 0,
  total_aed numeric(10,2) not null default 0,         -- incl. VAT, excl. tips
  vat_aed numeric(10,2) not null default 0,
  tips_aed numeric(10,2) not null default 0,
  part_payment_approved_by uuid references staff(id), -- only when the client pays less than the total
  notes text,
  created_by uuid references staff(id),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create unique index one_open_sale_per_booking on sales (booking_id) where status = 'open' and kind = 'invoice';
create index sales_booking on sales (booking_id);
create index sales_client on sales (client_id);
create index sales_paid_at on sales (paid_at);

create table sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  kind text not null check (kind in ('service', 'couple', 'discount', 'surcharge', 'late_fee', 'tip', 'package', 'gift_card', 'product', 'other')),
  description text not null,
  booking_item_id uuid references booking_items(id),
  therapist_id uuid references staff(id),
  amount_aed numeric(10,2) not null,                  -- incl. VAT; negative for discounts and on credit notes
  earned_aed numeric(10,2),                           -- services: what this treatment earned after couple price and discount (commission base)
  position smallint not null default 0
);
create index sale_lines_sale on sale_lines (sale_id);
create index sale_lines_therapist on sale_lines (therapist_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id) on delete cascade,
  method text not null check (method in ('card_link', 'card_terminal', 'bank_transfer', 'cash', 'gift_card', 'package', 'other')),
  amount_aed numeric(10,2) not null,                  -- negative for refunds
  reference text,                                     -- payment link id, transfer reference, gift card code
  received_at timestamptz not null default now(),
  recorded_by uuid references staff(id),
  note text
);
create index payments_sale on payments (sale_id);
create index payments_received on payments (received_at);

-- Numbers are given in order when a sale is paid or a credit note is issued.
create or replace function assign_sale_number() returns trigger
language plpgsql as $$
begin
  if new.number is null and (new.status = 'paid' or new.kind = 'credit_note' or new.status = 'credited') then
    if new.kind = 'credit_note' then
      new.number := 'CN-' || lpad(nextval('credit_note_no_seq')::text, 6, '0');
    else
      new.number := 'INV-' || lpad(nextval('invoice_no_seq')::text, 6, '0');
    end if;
  end if;
  if new.status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
  return new;
end $$;
create trigger sales_number before insert or update on sales for each row execute function assign_sale_number();

-- Paid invoices and issued credit notes cannot be changed, only reversed.
create or replace function protect_paid_sale() returns trigger
language plpgsql as $$
begin
  if old.status in ('paid', 'credited') or old.kind = 'credit_note' then
    if tg_op = 'DELETE' then raise exception 'A paid invoice cannot be deleted. Issue a credit note instead.'; end if;
    if new.status = 'credited' and old.status = 'paid' then return new; end if;  -- only allowed change
    if (new.total_aed, new.discount_aed, new.services_aed, new.tips_aed) is distinct from (old.total_aed, old.discount_aed, old.services_aed, old.tips_aed) then
      raise exception 'A paid invoice cannot be changed. Issue a credit note instead.';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger sales_protect before update or delete on sales for each row execute function protect_paid_sale();

create trigger log_sales after insert or update or delete on sales for each row execute function log_activity();
create trigger log_payments after insert or update or delete on payments for each row execute function log_activity();

-- Complete a checkout in one go: lines, payments, totals, booking checked out.
-- p_sale: { booking_id, client_id, services_aed, couple_adjust_aed, discount_type, discount_value, discount_aed, discount_reason,
--           surcharge_aed, late_fee_aed, total_aed, vat_aed, tips_aed, notes, part_payment_approved }
-- p_lines: [{ kind, description, booking_item_id, therapist_id, amount_aed, earned_aed }]
-- p_payments: [{ method, amount_aed, reference, note }]
create or replace function checkout_booking(p_sale jsonb, p_lines jsonb, p_payments jsonb, p_finish boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
  paid numeric;
  due numeric := (p_sale->>'total_aed')::numeric + coalesce((p_sale->>'tips_aed')::numeric, 0);
  approver uuid;
begin
  if not is_office() then raise exception 'Only the office can check out.'; end if;

  -- reuse the open sale (e.g. one that already holds a prepayment), else start one
  select id into sid from sales where booking_id = (p_sale->>'booking_id')::uuid and status = 'open' and kind = 'invoice' for update;
  if sid is null then
    insert into sales (booking_id, client_id, created_by) values ((p_sale->>'booking_id')::uuid, (p_sale->>'client_id')::uuid, my_staff_id()) returning id into sid;
  end if;

  insert into payments (sale_id, method, amount_aed, reference, note, recorded_by)
  select sid, x->>'method', (x->>'amount_aed')::numeric, nullif(x->>'reference', ''), nullif(x->>'note', ''), my_staff_id()
  from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) x
  where (x->>'amount_aed')::numeric <> 0;

  select coalesce(sum(amount_aed), 0) into paid from payments where sale_id = sid;

  if not p_finish then
    -- prepayment only: booking becomes confirmed once something is paid
    if paid > 0 then
      update bookings set status = 'confirmed' where id = (p_sale->>'booking_id')::uuid and status = 'booked_unpaid';
    end if;
    return sid;
  end if;

  if paid < due then
    if coalesce((p_sale->>'part_payment_approved')::boolean, false) and my_role() = 'owner' then
      approver := my_staff_id();
    else
      raise exception 'AED % is still open. Part payments need an owner''s approval.', due - paid;
    end if;
  end if;

  delete from sale_lines where sale_id = sid;
  insert into sale_lines (sale_id, kind, description, booking_item_id, therapist_id, amount_aed, earned_aed, position)
  select sid, x->>'kind', x->>'description', nullif(x->>'booking_item_id', '')::uuid, nullif(x->>'therapist_id', '')::uuid,
         (x->>'amount_aed')::numeric, nullif(x->>'earned_aed', '')::numeric, (ord - 1)::smallint
  from jsonb_array_elements(p_lines) with ordinality as t(x, ord);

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

  update bookings set status = 'checked_out', late_start_fee_aed = coalesce((p_sale->>'late_fee_aed')::numeric, 0)
  where id = (p_sale->>'booking_id')::uuid;
  return sid;
end $$;

-- Reopen a paid checkout: a credit note reverses every line and payment, the booking goes back to Finished.
create or replace function credit_sale(p_sale uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s sales; cn uuid;
begin
  if not is_office() then raise exception 'Only the office can issue credit notes.'; end if;
  select * into s from sales where id = p_sale for update;
  if s.id is null or s.status <> 'paid' or s.kind <> 'invoice' then raise exception 'Only a paid invoice can be credited.'; end if;
  insert into sales (kind, status, booking_id, client_id, credit_note_for, services_aed, couple_adjust_aed, discount_type, discount_value,
    discount_aed, discount_reason, surcharge_aed, late_fee_aed, total_aed, vat_aed, tips_aed, notes, created_by, paid_at)
  values ('credit_note', 'paid', s.booking_id, s.client_id, s.id, -s.services_aed, -s.couple_adjust_aed, s.discount_type, s.discount_value,
    -s.discount_aed, s.discount_reason, -s.surcharge_aed, -s.late_fee_aed, -s.total_aed, -s.vat_aed, -s.tips_aed, p_reason, my_staff_id(), now())
  returning id into cn;
  insert into sale_lines (sale_id, kind, description, booking_item_id, therapist_id, amount_aed, earned_aed, position)
    select cn, kind, description, booking_item_id, therapist_id, -amount_aed, -earned_aed, position from sale_lines where sale_id = s.id;
  -- the money stays with Empress unless refunded: carry it to the new checkout as a prepayment
  insert into payments (sale_id, method, amount_aed, reference, note, recorded_by)
    select cn, method, -amount_aed, reference, 'Moved to the new checkout', my_staff_id() from payments where sale_id = s.id;
  update sales set status = 'credited' where id = s.id;
  insert into sales (booking_id, client_id, created_by, notes) values (s.booking_id, s.client_id, my_staff_id(), 'Reopened after ' || coalesce(s.number, 'invoice'))
    returning id into cn;
  insert into payments (sale_id, method, amount_aed, reference, note, recorded_by)
    select cn, method, amount_aed, reference, 'Paid on ' || coalesce(s.number, 'the earlier invoice'), my_staff_id() from payments where sale_id = s.id;
  update bookings set status = 'finished' where id = s.booking_id and status = 'checked_out';
  return cn;
end $$;

revoke all on function checkout_booking(jsonb, jsonb, jsonb, boolean), credit_sale(uuid, text) from public, anon;
grant execute on function checkout_booking(jsonb, jsonb, jsonb, boolean), credit_sale(uuid, text) to authenticated;

alter table business_settings enable row level security;
alter table sales enable row level security;
alter table sale_lines enable row level security;
alter table payments enable row level security;
create policy "office reads settings" on business_settings for select to authenticated using (is_office());
create policy "owner edits settings" on business_settings for update to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
create policy "office reads sales" on sales for select to authenticated using (is_office());
create policy "office reads sale lines" on sale_lines for select to authenticated using (is_office());
create policy "office reads payments" on payments for select to authenticated using (is_office());
-- writes go through checkout_booking and credit_sale, which check the rules

notify pgrst, 'reload schema';

-- ===== supabase/migrations/0007_packages_gift_cards.sql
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

-- ===== supabase/migrations/0008_pay_settings.sql
-- LOTUS: pay rates and public holidays. Pay is kept apart from the staff table so the ops coordinator
-- (who works with the team list) never sees commission or salary. Owners and the VA do.

create table staff_pay (
  staff_id uuid primary key references staff(id) on delete cascade,
  id uuid not null unique default gen_random_uuid(),   -- for the activity log
  commission_pct numeric(5,2) not null default 0,     -- % of what the treatment earned after discount
  monthly_salary_aed numeric(10,2) not null default 0,
  holiday_overtime_aed numeric(10,2) not null default 0, -- extra per booking worked on a public holiday
  notes text,
  updated_at timestamptz not null default now()
);

create table public_holidays (
  day date primary key,
  name text not null
);

create or replace function public.sees_pay() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('owner', 'va'), false)
$$;
grant execute on function public.sees_pay() to authenticated;

alter table staff_pay enable row level security;
alter table public_holidays enable row level security;
create policy "owner and va see pay" on staff_pay for select to authenticated using (sees_pay());
create policy "owner edits pay" on staff_pay for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
create policy "office reads holidays" on public_holidays for select to authenticated using (is_office());
create policy "owner edits holidays" on public_holidays for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');

create trigger log_staff_pay after insert or update or delete on staff_pay for each row execute function log_activity();
create trigger log_staff after insert or update or delete on staff for each row execute function log_activity();
create trigger log_services after insert or update or delete on services for each row execute function log_activity();

-- Prices and the team are changed by owners only; the rest of the office reads them.
drop policy if exists "office full access" on services;
drop policy if exists "office reads services" on services;
drop policy if exists "owner edits services" on services;
create policy "office reads services" on services for select to authenticated using (is_office());
create policy "owner edits services" on services for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
drop policy if exists "office full access" on staff;
drop policy if exists "office reads staff" on staff;
drop policy if exists "owner edits staff" on staff;
create policy "office reads staff" on staff for select to authenticated using (is_office());
create policy "owner edits staff" on staff for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');

-- UAE public holidays 2027 (Islamic dates move with the moon sighting; adjust when announced).
insert into public_holidays (day, name) values
  ('2027-01-01', 'New Year''s Day'),
  ('2027-03-09', 'Eid al-Fitr'), ('2027-03-10', 'Eid al-Fitr'), ('2027-03-11', 'Eid al-Fitr'),
  ('2027-05-15', 'Arafat Day'), ('2027-05-16', 'Eid al-Adha'), ('2027-05-17', 'Eid al-Adha'), ('2027-05-18', 'Eid al-Adha'),
  ('2027-06-06', 'Islamic New Year'),
  ('2027-08-14', 'Prophet''s Birthday'),
  ('2027-12-01', 'Commemoration Day'),
  ('2027-12-02', 'National Day'), ('2027-12-03', 'National Day')
on conflict do nothing;

notify pgrst, 'reload schema';

-- ===== supabase/migrations/0009_payroll_reports.sql
-- LOTUS: payroll and reports. Everything is worked out from paid invoices and credit notes, so a
-- reopened checkout nets out by itself. Dates are Dubai days; p_to is the last day included.

-- Payroll for one period, per team member. Owners and the VA only.
create or replace function payroll(p_from date, p_to date)
returns table (staff_id uuid, name text, role staff_role, bookings int, earned_aed numeric, commission_pct numeric, commission_aed numeric,
  tips_aed numeric, late_bonus_aed numeric, holiday_bookings int, holiday_extra_aed numeric, salary_aed numeric, total_aed numeric)
language sql stable security definer set search_path = public as $$
  with range as (
    select (p_from::timestamp at time zone 'Asia/Dubai') as t0, ((p_to + 1)::timestamp at time zone 'Asia/Dubai') as t1
  ),
  -- treatment lines with the day they were done
  lines as (
    select sl.therapist_id, sl.kind, sl.amount_aed, sl.earned_aed, s.booking_id, bi.starts_at
    from sale_lines sl
    join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
    left join booking_items bi on bi.id = sl.booking_item_id
    cross join range
    where coalesce(bi.starts_at, (select min(starts_at) from booking_items where booking_id = s.booking_id)) >= range.t0
      and coalesce(bi.starts_at, (select min(starts_at) from booking_items where booking_id = s.booking_id)) < range.t1
  ),
  -- late-start fee kept (net of credit notes) per booking
  late as (
    select s.booking_id, sum(sl.amount_aed) as fee
    from sale_lines sl join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
    where sl.kind = 'late_fee' and s.booking_id is not null
    group by s.booking_id having sum(sl.amount_aed) > 0
  ),
  late_bookings as (
    select l.booking_id, l.fee, (select min(starts_at) from booking_items where booking_id = l.booking_id) as starts_at
    from late l
  ),
  therapist_late as (
    select bi.therapist_id as staff_id, sum(case when lb.fee >= 500 then 200 else 100 end) as bonus
    from late_bookings lb join booking_items bi on bi.booking_id = lb.booking_id and bi.kind = 'service', range
    where lb.starts_at >= range.t0 and lb.starts_at < range.t1
    group by bi.therapist_id
  ),
  -- the driver who brings the therapist home gets the bonus; none when it was an Uber (no Empress pick-up)
  driver_late as (
    select r.driver_id as staff_id, sum(case when lb.fee >= 500 then 150 else 75 end) as bonus
    from late_bookings lb join rides r on r.booking_id = lb.booking_id and r.kind = 'pickup' and r.driver_id is not null, range
    where lb.starts_at >= range.t0 and lb.starts_at < range.t1
    group by r.driver_id
  ),
  worked as (
    select l.therapist_id as staff_id,
      count(distinct l.booking_id) filter (where l.kind = 'service') as bookings,
      coalesce(sum(l.earned_aed) filter (where l.kind = 'service'), 0) as earned,
      coalesce(sum(l.amount_aed) filter (where l.kind = 'tip'), 0) as tips,
      count(distinct l.booking_id) filter (where l.kind = 'service' and (l.starts_at at time zone 'Asia/Dubai')::date in (select day from public_holidays)) as holiday_bookings
    from lines l where l.therapist_id is not null
    group by l.therapist_id
  ),
  driven as (
    select r.driver_id as staff_id, count(distinct r.booking_id) as bookings,
      count(distinct r.booking_id) filter (where (r.planned_at at time zone 'Asia/Dubai')::date in (select day from public_holidays)) as holiday_bookings
    from rides r join bookings b on b.id = r.booking_id cross join range
    where b.status not in ('cancelled', 'no_show', 'forfeited')
      and r.planned_at >= range.t0 and r.planned_at < range.t1 and r.driver_id is not null
    group by r.driver_id
  )
  , rows as (
  select st.id, st.display_name, st.role,
    coalesce(w.bookings, d.bookings, 0)::int as bookings,
    round(coalesce(w.earned, 0), 2) as earned,
    coalesce(sp.commission_pct, 0) as pct,
    round(coalesce(w.earned, 0) * coalesce(sp.commission_pct, 0) / 100, 2) as commission,
    round(coalesce(w.tips, 0), 2) as tips,
    coalesce(tl.bonus, dl.bonus, 0) as late_bonus,
    coalesce(w.holiday_bookings, d.holiday_bookings, 0)::int as holiday_bookings,
    coalesce(w.holiday_bookings, d.holiday_bookings, 0) * coalesce(sp.holiday_overtime_aed, 0) as holiday_extra,
    -- salary for the share of the month covered
    round(coalesce(sp.monthly_salary_aed, 0) * ((p_to - p_from + 1)::numeric / extract(day from (date_trunc('month', p_from) + interval '1 month - 1 day'))), 2) as salary
  from staff st
  left join staff_pay sp on sp.staff_id = st.id
  left join worked w on w.staff_id = st.id
  left join driven d on d.staff_id = st.id and st.role = 'driver'
  left join therapist_late tl on tl.staff_id = st.id and st.role = 'therapist'
  left join driver_late dl on dl.staff_id = st.id and st.role = 'driver'
  where sees_pay() and st.role in ('therapist', 'driver', 'ops_coordinator', 'va')
    and (st.active or w.staff_id is not null or d.staff_id is not null)
  )
  select id, display_name, role, bookings, earned, pct, commission, tips, late_bonus, holiday_bookings, holiday_extra, salary,
    commission + tips + late_bonus + holiday_extra + salary
  from rows order by role, display_name
$$;

-- Money in a period (by the day the invoice was paid or the credit note issued).
create or replace function sales_summary(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with range as (select (p_from::timestamp at time zone 'Asia/Dubai') t0, ((p_to + 1)::timestamp at time zone 'Asia/Dubai') t1),
  s as (select sales.* from sales, range where status in ('paid', 'credited') and paid_at >= t0 and paid_at < t1),
  l as (select sl.* from sale_lines sl join s on s.id = sl.sale_id),
  p as (select py.* from payments py, range where py.received_at >= t0 and py.received_at < t1
        and py.sale_id in (select id from sales where status in ('paid', 'credited', 'open')))
  select jsonb_build_object(
    'invoices', (select count(*) from s where kind = 'invoice'),
    'credit_notes', (select count(*) from s where kind = 'credit_note'),
    'treatments', coalesce((select sum(amount_aed) from l where kind in ('service', 'couple')), 0),
    'discounts', coalesce((select -sum(amount_aed) from l where kind = 'discount'), 0),
    'surcharges', coalesce((select sum(amount_aed) from l where kind = 'surcharge'), 0),
    'late_fees', coalesce((select sum(amount_aed) from l where kind = 'late_fee'), 0),
    'packages_sold', coalesce((select sum(amount_aed) from l where kind = 'package'), 0),
    'gift_cards_sold', coalesce((select sum(amount_aed) from l where kind = 'gift_card'), 0),
    'tips', coalesce((select sum(amount_aed) from l where kind = 'tip'), 0),
    'total_incl_vat', coalesce((select sum(total_aed) from s), 0),
    'vat', coalesce((select sum(vat_aed) from s), 0),
    'payments', coalesce((select jsonb_object_agg(method, amt) from (select method, sum(amount_aed) amt from p group by method) x), '{}'::jsonb),
    'gift_card_redeemed', coalesce((select sum(amount_aed) from p where method = 'gift_card'), 0),
    'package_sessions_used', (select count(*) from package_redemptions r, range where r.redeemed_at >= t0 and r.redeemed_at < t1 and r.reversed_at is null),
    'uber_costs', coalesce((select sum(cost_aed) from uber_rides u, range where u.ridden_at >= t0 and u.ridden_at < t1), 0)
  ) where sees_pay()
$$;

-- VAT per month for the return: output VAT on invoices less credit notes.
create or replace function vat_by_month(p_from date, p_to date)
returns table (month text, sales_incl_vat numeric, vat numeric, net numeric, invoices int, credit_notes int)
language sql stable security definer set search_path = public as $$
  select to_char(paid_at at time zone 'Asia/Dubai', 'YYYY-MM'), sum(total_aed), sum(vat_aed), sum(total_aed - vat_aed),
    count(*) filter (where kind = 'invoice')::int, count(*) filter (where kind = 'credit_note')::int
  from sales
  where sees_pay() and status in ('paid', 'credited')
    and paid_at >= (p_from::timestamp at time zone 'Asia/Dubai') and paid_at < ((p_to + 1)::timestamp at time zone 'Asia/Dubai')
  group by 1 order by 1
$$;

-- What clients still hold: gift card balances and unused package sessions.
create or replace function liabilities()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'gift_cards_open', coalesce((select sum(balance_aed) from gift_cards where status = 'active' and (expires_on is null or expires_on >= current_date)), 0),
    'gift_cards_count', (select count(*) from gift_cards where status = 'active' and balance_aed > 0 and (expires_on is null or expires_on >= current_date)),
    'package_sessions_open', coalesce((select sum(i.sessions_total - i.sessions_used) from client_package_items i join client_packages cp on cp.id = i.client_package_id where cp.status in ('active', 'paused')), 0),
    'package_value_open', coalesce((select sum((i.sessions_total - i.sessions_used) * i.paid_per_session_aed) from client_package_items i join client_packages cp on cp.id = i.client_package_id where cp.status in ('active', 'paused')), 0)
  ) where sees_pay()
$$;

-- Per therapist: bookings, value, new clients served, how many of her clients booked again within 60 days.
create or replace function therapist_stats(p_from date, p_to date)
returns table (staff_id uuid, name text, bookings int, hours numeric, value_aed numeric, avg_aed numeric, new_clients int, rebooked_pct numeric)
language sql stable security definer set search_path = public as $$
  with range as (select (p_from::timestamp at time zone 'Asia/Dubai') t0, ((p_to + 1)::timestamp at time zone 'Asia/Dubai') t1),
  items as (
    select bi.therapist_id, bi.booking_id, b.client_id, bi.starts_at, bi.ends_at, coalesce(bi.price_aed, s.price_aed, 0) as value
    from booking_items bi join bookings b on b.id = bi.booking_id left join services s on s.id = bi.service_id, range
    where bi.kind = 'service' and b.status = 'checked_out' and bi.starts_at >= t0 and bi.starts_at < t1
  ),
  firsts as (
    select b.client_id, min(bi.starts_at) first_at from bookings b join booking_items bi on bi.booking_id = b.id
    where b.status = 'checked_out' group by b.client_id
  )
  select st.id, st.display_name, count(distinct i.booking_id)::int,
    round(sum(extract(epoch from i.ends_at - i.starts_at)) / 3600, 1),
    round(sum(i.value), 2), round(sum(i.value) / nullif(count(distinct i.booking_id), 0), 2),
    count(distinct i.client_id) filter (where f.first_at = i.starts_at)::int,
    round(100.0 * count(distinct i.client_id) filter (where exists (
      select 1 from bookings b2 join booking_items bi2 on bi2.booking_id = b2.id
      where b2.client_id = i.client_id and b2.status not in ('cancelled', 'no_show', 'forfeited')
        and bi2.starts_at > i.starts_at and bi2.starts_at < i.starts_at + interval '60 days'))
      / nullif(count(distinct i.client_id), 0), 0)
  from items i join staff st on st.id = i.therapist_id left join firsts f on f.client_id = i.client_id
  where sees_pay()
  group by st.id, st.display_name order by 5 desc
$$;

-- Lifetime value by where clients came from (ads, Instagram, referral...).
create or replace function ltv_by_source()
returns table (source text, clients int, paying_clients int, revenue_aed numeric, avg_ltv_aed numeric, avg_visits numeric)
language sql stable security definer set search_path = public as $$
  with spend as (
    select b.client_id, count(distinct b.id) visits, sum(coalesce(bi.price_aed, s.price_aed, 0)) value
    from bookings b join booking_items bi on bi.booking_id = b.id and bi.kind = 'service' left join services s on s.id = bi.service_id
    where b.status = 'checked_out' group by b.client_id
  )
  select coalesce(nullif(trim(c.source), ''), 'Unknown'), count(*)::int, count(sp.client_id)::int,
    round(coalesce(sum(sp.value), 0), 2), round(coalesce(sum(sp.value), 0) / nullif(count(sp.client_id), 0), 2),
    round(avg(sp.visits), 1)
  from clients c left join spend sp on sp.client_id = c.id
  where sees_pay() and c.merged_into is null
  group by 1 order by 4 desc
$$;

-- Client lists for follow-up: postnatal (due date in the last 12 months), birthdays in the next 14 days, not seen for 60+ days.
create or replace function client_segment(p_segment text)
returns table (client_id uuid, name text, phone text, detail text, last_visit date, marketing_consent boolean)
language sql stable security definer set search_path = public as $$
  with last as (
    select b.client_id, max(bi.starts_at) at time zone 'Asia/Dubai' as last_at
    from bookings b join booking_items bi on bi.booking_id = b.id where b.status = 'checked_out' group by b.client_id
  ),
  today as (select (now() at time zone 'Asia/Dubai')::date d)
  select c.id, c.first_name || coalesce(' ' || c.last_name, ''),
    (select number from client_phones p where p.client_id = c.id order by kind limit 1),
    case p_segment
      when 'postnatal' then 'Baby due ' || to_char(c.due_date, 'DD Mon YYYY')
      when 'birthdays' then 'Birthday ' || to_char(to_date('2000-' || coalesce(c.birthday_md, to_char(c.birthday, 'MM-DD')), 'YYYY-MM-DD'), 'DD Mon')
      else 'Last seen ' || to_char(l.last_at, 'DD Mon YYYY') end,
    l.last_at::date, c.marketing_consent
  from clients c left join last l on l.client_id = c.id, today
  where is_office() and c.merged_into is null and not c.blocked and (
    (p_segment = 'postnatal' and c.due_date between today.d - 365 and today.d)
    or (p_segment = 'birthdays' and coalesce(c.birthday_md, to_char(c.birthday, 'MM-DD')) is not null and exists (
         select 1 from generate_series(0, 14) g where to_char(today.d + g, 'MM-DD') = coalesce(c.birthday_md, to_char(c.birthday, 'MM-DD'))))
    or (p_segment = 'lapsed' and l.last_at < today.d - 60 and l.last_at >= today.d - 365)
  )
  order by l.last_at desc nulls last
  limit 500
$$;

revoke all on function payroll(date, date), sales_summary(date, date), vat_by_month(date, date), liabilities(), therapist_stats(date, date),
  ltv_by_source(), client_segment(text) from public, anon;
grant execute on function payroll(date, date), sales_summary(date, date), vat_by_month(date, date), liabilities(), therapist_stats(date, date),
  ltv_by_source(), client_segment(text) to authenticated;

notify pgrst, 'reload schema';

-- ===== supabase/migrations/0010_booking_rules.sql
-- LOTUS: booking changes and area rules.
-- Changes and cancellations are free until 3 hours before the start; later, a cancellation is forfeited.
-- Owners can override. Areas carry two flags used by the booking checks: within 20 minutes of JVC
-- (short-notice bookings) and avoid in rush hour (east of the city).

create table areas (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  near_jvc boolean not null default false,        -- within about 20 minutes' drive of JVC
  rush_hour_avoid boolean not null default false, -- do not send a team there in rush hour
  outside_dubai boolean not null default false,
  approved boolean not null default false,        -- Amna has checked this row
  notes text
);

create table booking_rules (
  id boolean primary key default true check (id),
  change_cutoff_hours numeric not null default 3,
  short_notice_hours numeric not null default 2,
  rush_hours text[] not null default array['07:00-10:00', '16:00-20:00']
);
insert into booking_rules default values;

alter table areas enable row level security;
alter table booking_rules enable row level security;
create policy "office reads areas" on areas for select to authenticated using (is_office());
create policy "owner edits areas" on areas for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
create policy "office reads booking rules" on booking_rules for select to authenticated using (is_office());
create policy "owner edits booking rules" on booking_rules for update to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
create trigger log_areas after insert or update or delete on areas for each row execute function log_activity();

-- Draft list for Amna to check (approved = false until she does).
insert into areas (name, near_jvc, rush_hour_avoid, outside_dubai) values
  ('JVC', true, false, false), ('JVT', true, false, false), ('Al Barsha South', true, false, false), ('Arjan', true, false, false),
  ('Motor City', true, false, false), ('Sports City', true, false, false), ('Dubai Hills', true, false, false), ('Al Barsha', true, false, false),
  ('Barsha Heights', true, false, false), ('The Greens', true, false, false), ('The Views', true, false, false), ('Emirates Hills', true, false, false),
  ('Jumeirah Golf Estates', true, false, false), ('Arabian Ranches', true, false, false), ('Damac Hills', true, false, false), ('JLT', true, false, false),
  ('Dubai Marina', true, false, false), ('JBR', true, false, false), ('Al Sufouh', true, false, false), ('Dubai Production City', true, false, false),
  ('Al Quoz', true, false, false), ('Meydan', false, false, false), ('Palm Jumeirah', false, false, false), ('Umm Suqeim', false, false, false),
  ('Jumeirah', false, false, false), ('Downtown Dubai', false, false, false), ('Business Bay', false, false, false), ('DIFC', false, false, false),
  ('City Walk', false, false, false), ('Al Wasl', false, false, false), ('Dubai Creek Harbour', false, true, false), ('Al Jaddaf', false, false, false),
  ('Dubai Silicon Oasis', false, true, false), ('Mirdif', false, true, false), ('Al Khawaneej', false, true, false), ('Al Warqa', false, true, false),
  ('Mizhar', false, true, false), ('Muhaisnah', false, true, false), ('Al Qusais', false, true, false), ('Al Nahda', false, true, false),
  ('Al Twar', false, true, false), ('Rashidiya', false, true, false), ('Nad Al Hamar', false, true, false),
  ('Deira', false, true, false), ('Al Garhoud', false, true, false), ('Festival City', false, true, false), ('Academic City', false, true, false),
  ('International City', false, true, false), ('Dubai South', false, false, false), ('Al Furjan', true, false, false), ('Discovery Gardens', true, false, false),
  ('Jebel Ali', false, false, false), ('Tilal Al Ghaf', true, false, false), ('Villanova', false, false, false), ('Town Square', false, false, false),
  ('Sharjah', false, true, true), ('Abu Dhabi', false, false, true), ('Ras Al Khaimah', false, false, true), ('Ajman', false, true, true)
on conflict (name) do nothing;

-- Cancel, no-show, confirm or move a booking.
-- p_action: 'cancel' | 'no_show' | 'confirm' | 'move'
-- move: p_start = new start of the first treatment (all treatments shift together), p_therapist_map = { booking_item_id: therapist_id } (optional)
create or replace function change_booking(p_booking uuid, p_action text, p_start timestamptz default null, p_therapist_map jsonb default null,
  p_reason text default null, p_override boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  first_start timestamptz;
  cutoff numeric;
  late boolean;
  shift interval;
  result text;
begin
  if not is_office() then raise exception 'Only the office can change bookings.'; end if;
  select * into b from bookings where id = p_booking for update;
  if b.id is null then raise exception 'Booking not found.'; end if;
  if b.status in ('checked_out', 'cancelled', 'no_show', 'forfeited') and p_action <> 'confirm' then
    raise exception 'This booking is already %.', replace(b.status::text, '_', ' ');
  end if;
  select min(starts_at) into first_start from booking_items where booking_id = b.id and kind = 'service';
  select change_cutoff_hours into cutoff from booking_rules;
  late := now() > first_start - make_interval(mins => (coalesce(cutoff, 3) * 60)::int);
  if late and p_override and my_role() <> 'owner' then raise exception 'Only an owner can override the 3-hour rule.'; end if;

  if p_action = 'cancel' then
    if late and not p_override then
      update bookings set status = 'forfeited', notes = concat_ws(E'\n', notes, 'Forfeited: cancelled within 3 hours. ' || coalesce(p_reason, '')) where id = b.id;
      result := 'forfeited';
    else
      update bookings set status = 'cancelled', notes = concat_ws(E'\n', notes, 'Cancelled: ' || coalesce(p_reason, 'no reason given')) where id = b.id;
      result := 'cancelled';
    end if;
    -- free the drivers
    delete from rides where booking_id = b.id and done_at is null;
  elsif p_action = 'no_show' then
    update bookings set status = 'no_show', notes = concat_ws(E'\n', notes, 'No-show. ' || coalesce(p_reason, '')) where id = b.id;
    result := 'no_show';
  elsif p_action = 'confirm' then
    update bookings set status = 'confirmed' where id = b.id and status = 'booked_unpaid';
    result := 'confirmed';
  elsif p_action = 'move' then
    if late and not p_override then raise exception 'Changes are only possible until 3 hours before the start. An owner can override.'; end if;
    if p_start is not null then
      shift := p_start - first_start;
      update booking_items set starts_at = starts_at + shift, ends_at = ends_at + shift where booking_id = b.id;
      update rides set planned_at = planned_at + shift where booking_id = b.id and done_at is null;
    end if;
    if p_therapist_map is not null then
      update booking_items bi set therapist_id = (p_therapist_map->>bi.id::text)::uuid
        where bi.booking_id = b.id and p_therapist_map ? bi.id::text;
    end if;
    update bookings set notes = concat_ws(E'\n', notes, 'Moved' || coalesce(': ' || p_reason, '') || case when late then ' (owner override)' else '' end) where id = b.id;
    result := 'moved';
  else
    raise exception 'Unknown action %', p_action;
  end if;
  return result;
end $$;

revoke all on function change_booking(uuid, text, timestamptz, jsonb, text, boolean) from public, anon;
grant execute on function change_booking(uuid, text, timestamptz, jsonb, text, boolean) to authenticated;

notify pgrst, 'reload schema';

-- ===== supabase/migrations/0011_online_booking.sql
-- LOTUS: online booking for clients. Two functions are open to the public; they reveal only
-- free start times (never therapist names, other clients or how empty a day is) and save a
-- request as "Booked, awaiting payment" for the office to confirm.

create table online_booking_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,          -- switched on at go-live
  min_hours_ahead numeric not null default 3,      -- shorter notice goes through a person (JVC rule)
  first_start time not null default '10:00',
  last_start time not null default '22:00',        -- later starts carry the late-start fee: by message only
  max_days_ahead int not null default 60,
  slots_per_part int not null default 4            -- at most this many times shown per morning/afternoon/evening
);
insert into online_booking_settings default values;
alter table online_booking_settings enable row level security;
create policy "office reads online settings" on online_booking_settings for select to authenticated using (is_office());
create policy "owner edits online settings" on online_booking_settings for update to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');

create table online_requests_log (
  id uuid primary key default gen_random_uuid(),
  phone text,
  created_at timestamptz not null default now()
);
alter table online_requests_log enable row level security;

-- Is this therapist free for [p_start, p_end) including set-up and leaving time and the 12-hour rest?
create or replace function therapist_free(p_staff uuid, p_start timestamptz, p_end timestamptz, p_buffer interval default interval '15 minutes')
returns boolean language sql stable security definer set search_path = public as $$
  select
    not exists (
      select 1 from booking_items bi join bookings b on b.id = bi.booking_id
      where bi.therapist_id = p_staff and bi.kind = 'service' and b.status not in ('cancelled', 'no_show', 'forfeited')
        and bi.starts_at - p_buffer < p_end + p_buffer and bi.ends_at + p_buffer > p_start - p_buffer)
    and not exists (
      select 1 from staff_absences a where a.staff_id = p_staff and a.starts_at < p_end + p_buffer and a.ends_at > p_start - p_buffer)
    and not exists (
      -- 12 hours after the last booking of the evening before, rounded up to the half hour
      select 1 from booking_items bi join bookings b on b.id = bi.booking_id
      where bi.therapist_id = p_staff and bi.kind = 'service' and b.status not in ('cancelled', 'no_show', 'forfeited')
        and (bi.starts_at at time zone 'Asia/Dubai')::date = ((p_start at time zone 'Asia/Dubai')::date - 1)
        and p_start < to_timestamp(ceil(extract(epoch from bi.ends_at + interval '12 hours') / 1800) * 1800))
$$;

-- Free start times for one day. p_services: one treatment per person (two for a couple).
create or replace function public_slots(p_date date, p_services uuid[], p_area text default null)
returns table (start_time text, part text)
language plpgsql stable security definer set search_path = public as $$
declare
  cfg online_booking_settings;
  rules booking_rules;
  ar areas;
  svc record;
  durs int[];
  max_notice numeric := 0;
  t time;
  st timestamptz;
  free_count int;
  need int := coalesce(array_length(p_services, 1), 0);
  dow int := extract(dow from p_date);
  arrival text;
  w text;
  rush boolean;
  found_times text[] := '{}';
begin
  select * into cfg from online_booking_settings;
  if not cfg.enabled and not is_office() then return; end if;
  if need < 1 or need > 2 then return; end if;
  if p_date < (now() at time zone 'Asia/Dubai')::date or p_date > (now() at time zone 'Asia/Dubai')::date + cfg.max_days_ahead then return; end if;
  select * into rules from booking_rules;
  select * into ar from areas where lower(name) = lower(trim(coalesce(p_area, '')));
  select array_agg(s.duration_min order by s.duration_min desc), max(s.min_notice_hours) into durs, max_notice
    from unnest(p_services) x(id) join services s on s.id = x.id and s.active;
  if coalesce(array_length(durs, 1), 0) <> need then return; end if;

  t := cfg.first_start;
  while t <= cfg.last_start loop
    st := (p_date + t) at time zone 'Asia/Dubai';
    if st >= now() + make_interval(mins => (greatest(cfg.min_hours_ahead, coalesce(max_notice, 0)) * 60)::int) then
      rush := false;
      if ar.rush_hour_avoid then
        arrival := to_char(t - interval '15 minutes', 'HH24:MI');
        foreach w in array coalesce(rules.rush_hours, '{}') loop
          if arrival >= split_part(w, '-', 1) and arrival < split_part(w, '-', 2) then rush := true; end if;
        end loop;
      end if;
      if not rush then
        -- enough therapists free for the longest treatment (couples start together)
        select count(*) into free_count from staff s
        where s.role = 'therapist' and s.active and not (dow = any(s.weekly_day_off))
          and therapist_free(s.id, st, st + make_interval(mins => durs[1]));
        if free_count >= need then found_times := found_times || to_char(t, 'HH24:MI'); end if;
      end if;
    end if;
    t := t + interval '30 minutes';
  end loop;

  -- show only a few times per part of the day, spread out, so an empty day does not look empty
  return query
  with f as (
    select x as tm, case when x < '12:00' then 'morning' when x < '17:00' then 'afternoon' else 'evening' end as pt,
      row_number() over (partition by case when x < '12:00' then 1 when x < '17:00' then 2 else 3 end order by x) as rn,
      count(*) over (partition by case when x < '12:00' then 1 when x < '17:00' then 2 else 3 end) as n
    from unnest(found_times) x
  )
  select tm, pt from f
  where n <= cfg.slots_per_part
     or (rn - 1) % greatest(1, ceil(n::numeric / cfg.slots_per_part)::int) = 0
  order by tm;
end $$;

-- Save an online booking request. Returns the booking reference.
create or replace function public_request_booking(p_date date, p_time text, p_services uuid[], p_first_name text, p_last_name text,
  p_phone text, p_email text, p_area text, p_address text, p_maps_url text, p_notes text, p_consent boolean, p_guest_name text default null)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  v_phone text := '+' || regexp_replace(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '^(00)', '');
  cid uuid; aid uuid; bid uuid; ref text;
  st timestamptz := (p_date + p_time::time) at time zone 'Asia/Dubai';
  svc record; used uuid[] := '{}'; tid uuid; i int := 0;
  ar areas;
begin
  -- local numbers: 05x xxx xxxx -> +9715x xxx xxxx
  if not (select enabled from online_booking_settings) and not is_office() then raise exception 'Online booking is not open yet.'; end if;
  if v_phone ~ '^\+05\d{8}$' then v_phone := '+971' || substr(v_phone, 3); end if;
  if length(trim(coalesce(p_first_name, ''))) < 2 or length(v_phone) < 9 or length(v_phone) > 16 then raise exception 'Please fill in your name and phone number.'; end if;
  if length(coalesce(p_notes, '')) > 1000 or length(coalesce(p_address, '')) > 300 then raise exception 'That text is too long.'; end if;
  -- simple brakes against misuse
  if (select count(*) from online_requests_log where phone = v_phone and created_at > now() - interval '1 day') >= 3 then
    raise exception 'You already sent a few requests today. We will contact you on WhatsApp.';
  end if;
  if (select count(*) from online_requests_log where created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Online booking is busy. Please message us on WhatsApp.';
  end if;
  insert into online_requests_log (phone) values (v_phone);

  if not exists (select 1 from public_slots(p_date, p_services, p_area) s where s.start_time = p_time) then
    raise exception 'Sorry, this time was just taken. Please choose another one.';
  end if;

  select c.id into cid from client_phones cp join clients c on c.id = cp.client_id where cp.number = v_phone and c.merged_into is null limit 1;
  if cid is null then
    insert into clients (first_name, last_name, email, marketing_consent, marketing_consent_at, source)
      values (trim(p_first_name), nullif(trim(p_last_name), ''), nullif(lower(trim(p_email)), ''), coalesce(p_consent, false),
              case when p_consent then now() end, 'Online booking')
      returning id into cid;
    insert into client_phones (client_id, number, kind) values (cid, v_phone, 'whatsapp');
  elsif p_consent then
    update clients set marketing_consent = true, marketing_consent_at = coalesce(marketing_consent_at, now()) where id = cid;
  end if;

  select * into ar from areas where lower(name) = lower(trim(coalesce(p_area, '')));
  insert into client_addresses (client_id, label, area, address_text, maps_url, outside_dubai)
    values (cid, 'Online booking', nullif(trim(p_area), ''), nullif(trim(p_address), ''), nullif(trim(p_maps_url), ''), coalesce(ar.outside_dubai, false))
    returning id into aid;

  ref := 'EM-' || upper(substr(md5(random()::text), 1, 6));
  insert into bookings (reference, client_id, address_id, status, labels, is_couple, notes)
    values (ref, cid, aid, 'booked_unpaid', array['online'] || case when coalesce(ar.outside_dubai, false) then array['outside_dubai'] else '{}'::text[] end,
            array_length(p_services, 1) > 1, 'Booked online' || coalesce(': ' || nullif(trim(p_notes), ''), ''))
    returning id into bid;

  -- give each person a free therapist
  for svc in select s.* from unnest(p_services) with ordinality x(id, ord) join services s on s.id = x.id order by x.ord loop
    i := i + 1;
    select s.id into tid from staff s
    where s.role = 'therapist' and s.active and not (extract(dow from p_date)::int = any(s.weekly_day_off))
      and not (s.id = any(used)) and therapist_free(s.id, st, st + make_interval(mins => svc.duration_min))
    order by (select count(*) from booking_items bi where bi.therapist_id = s.id and (bi.starts_at at time zone 'Asia/Dubai')::date = p_date), random()
    limit 1;
    if tid is null then raise exception 'Sorry, this time was just taken. Please choose another one.'; end if;
    used := used || tid;
    insert into booking_items (booking_id, service_id, therapist_id, starts_at, ends_at, guest_name)
      values (bid, svc.id, tid, st, st + make_interval(mins => svc.duration_min), case when i = 2 then nullif(trim(p_guest_name), '') end);
  end loop;
  return ref;
end $$;

-- The public menu: active treatments only.
create or replace function public_menu()
returns table (id uuid, name text, category text, duration_min smallint, price_aed numeric)
language sql stable security definer set search_path = public as $$
  select id, name, category, duration_min, price_aed from services
  where active and category <> 'add-on' and ((select enabled from online_booking_settings) or is_office())
  order by category, name, duration_min
$$;

create or replace function public_areas() returns table (name text) language sql stable security definer set search_path = public as $$
  select name from areas order by name
$$;

revoke all on function therapist_free(uuid, timestamptz, timestamptz, interval) from public, anon;
grant execute on function therapist_free(uuid, timestamptz, timestamptz, interval) to authenticated;
revoke all on function public_slots(date, uuid[], text), public_request_booking(date, text, uuid[], text, text, text, text, text, text, text, text, boolean, text),
  public_menu(), public_areas() from public;
grant execute on function public_slots(date, uuid[], text), public_request_booking(date, text, uuid[], text, text, text, text, text, text, text, text, boolean, text),
  public_menu(), public_areas() to anon, authenticated;

notify pgrst, 'reload schema';

-- ===== supabase/migrations/0012_history_owner_only.sql
-- The change history holds old and new values of every record, including pay rates.
-- Only owners read it.
drop policy if exists "office reads log" on activity_log;
create policy "owners read log" on activity_log for select to authenticated using (my_role() = 'owner');
create index if not exists activity_log_changed_at on activity_log (changed_at desc);
create index if not exists activity_log_record on activity_log (record_id);
notify pgrst, 'reload schema';

-- ===== supabase/migrations/0013_answers_3_dec.sql
-- LOTUS: Amna's answers of 3 December 2026.
-- * The morning rest only applies when the last booking ended at 22:30 or later.
-- * Commission and pay are for owners only; the operations executive (Kim, role va) and the ops
--   coordinator see who to give a booking to, not what anyone earned.
-- * Part payments: any office role. Exceptions to the 3-hour rule: owners and the operations executive.
-- * Commission 5% for every therapist; public holidays pay AED 50 extra per day worked (not for freelancers).
-- * Therapists see the price of their bookings; commission only when the owner switches it on.
-- * Sound healing (Harmony) is never booked online: always a person.
-- * Business details for the tax invoice, and invoice e-mails.

alter table business_settings
  add column if not exists show_commission_to_therapists boolean not null default false,
  add column if not exists base_address text,
  add column if not exists base_lat double precision,
  add column if not exists base_lng double precision,
  add column if not exists invoice_from_email text default 'invoice@empress-balinese-massage.com';

update business_settings set
  trn = '104458129400003',
  legal_name = 'Derko Empire FZC',
  address = coalesce(address, E'Business Centre, Sharjah Publishing City Free Zone\nSharjah, United Arab Emirates\nTrade licence 4306743.01'),
  base_address = coalesce(base_address, 'Jumeirah Village Circle (JVC), Dubai');

alter table sales add column if not exists emailed_at timestamptz, add column if not exists emailed_to text;

create or replace function public.sees_pay() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() = 'owner', false)
$$;

-- 5% commission for therapists, AED 50 per public holiday worked for therapists and drivers (salaried staff)
insert into staff_pay (staff_id, commission_pct, holiday_overtime_aed)
  select id, case when role = 'therapist' then 5 else 0 end, 50 from staff where role in ('therapist', 'driver') and active
on conflict (staff_id) do nothing;

create or replace function therapist_free(p_staff uuid, p_start timestamptz, p_end timestamptz, p_buffer interval default interval '15 minutes')
returns boolean language sql stable security definer set search_path = public as $$
  select
    not exists (
      select 1 from booking_items bi join bookings b on b.id = bi.booking_id
      where bi.therapist_id = p_staff and bi.kind = 'service' and b.status not in ('cancelled', 'no_show', 'forfeited')
        and bi.starts_at - p_buffer < p_end + p_buffer and bi.ends_at + p_buffer > p_start - p_buffer)
    and not exists (
      select 1 from staff_absences a where a.staff_id = p_staff and a.starts_at < p_end + p_buffer and a.ends_at > p_start - p_buffer)
    and not exists (
      -- 12 hours after a booking that ended at 22:30 or later the evening before, rounded up to the half hour
      select 1 from booking_items bi join bookings b on b.id = bi.booking_id
      where bi.therapist_id = p_staff and bi.kind = 'service' and b.status not in ('cancelled', 'no_show', 'forfeited')
        and (bi.starts_at at time zone 'Asia/Dubai')::date = ((p_start at time zone 'Asia/Dubai')::date - 1)
        and bi.ends_at >= (((p_start at time zone 'Asia/Dubai')::date - 1) + time '22:30') at time zone 'Asia/Dubai'
        and p_start < to_timestamp(ceil(extract(epoch from bi.ends_at + interval '12 hours') / 1800) * 1800))
$$;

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
    if coalesce((p_sale->>'part_payment_approved')::boolean, false) then approver := my_staff_id();
    else raise exception 'AED % is still open. Tick the part payment approval to allow it.', due - paid; end if;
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
  -- part payments are allowed for the office; the open amount shows on the sale
  null;
  update sales set status = 'paid' where id = sid;
  return sid;
end $$;

create or replace function change_booking(p_booking uuid, p_action text, p_start timestamptz default null, p_therapist_map jsonb default null,
  p_reason text default null, p_override boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  first_start timestamptz;
  cutoff numeric;
  late boolean;
  shift interval;
  result text;
begin
  if not is_office() then raise exception 'Only the office can change bookings.'; end if;
  select * into b from bookings where id = p_booking for update;
  if b.id is null then raise exception 'Booking not found.'; end if;
  if b.status in ('checked_out', 'cancelled', 'no_show', 'forfeited') and p_action <> 'confirm' then
    raise exception 'This booking is already %.', replace(b.status::text, '_', ' ');
  end if;
  select min(starts_at) into first_start from booking_items where booking_id = b.id and kind = 'service';
  select change_cutoff_hours into cutoff from booking_rules;
  late := now() > first_start - make_interval(mins => (coalesce(cutoff, 3) * 60)::int);
  if late and p_override and my_role() not in ('owner', 'va') then raise exception 'Only an owner or the operations executive can make an exception to the 3-hour rule.'; end if;

  if p_action = 'cancel' then
    if late and not p_override then
      update bookings set status = 'forfeited', notes = concat_ws(E'\n', notes, 'Forfeited: cancelled within 3 hours. ' || coalesce(p_reason, '')) where id = b.id;
      result := 'forfeited';
    else
      update bookings set status = 'cancelled', notes = concat_ws(E'\n', notes, 'Cancelled: ' || coalesce(p_reason, 'no reason given')) where id = b.id;
      result := 'cancelled';
    end if;
    -- free the drivers
    delete from rides where booking_id = b.id and done_at is null;
  elsif p_action = 'no_show' then
    update bookings set status = 'no_show', notes = concat_ws(E'\n', notes, 'No-show. ' || coalesce(p_reason, '')) where id = b.id;
    result := 'no_show';
  elsif p_action = 'confirm' then
    update bookings set status = 'confirmed' where id = b.id and status = 'booked_unpaid';
    result := 'confirmed';
  elsif p_action = 'move' then
    if late and not p_override then raise exception 'Changes are only possible until 3 hours before the start. An owner or the operations executive can make an exception.'; end if;
    if p_start is not null then
      shift := p_start - first_start;
      update booking_items set starts_at = starts_at + shift, ends_at = ends_at + shift where booking_id = b.id;
      update rides set planned_at = planned_at + shift where booking_id = b.id and done_at is null;
    end if;
    if p_therapist_map is not null then
      update booking_items bi set therapist_id = (p_therapist_map->>bi.id::text)::uuid
        where bi.booking_id = b.id and p_therapist_map ? bi.id::text;
    end if;
    update bookings set notes = concat_ws(E'\n', notes, 'Moved' || coalesce(': ' || p_reason, '') || case when late then ' (exception to the 3-hour rule)' else '' end) where id = b.id;
    result := 'moved';
  else
    raise exception 'Unknown action %', p_action;
  end if;
  return result;
end $$;

create or replace function payroll(p_from date, p_to date)
returns table (staff_id uuid, name text, role staff_role, bookings int, earned_aed numeric, commission_pct numeric, commission_aed numeric,
  tips_aed numeric, late_bonus_aed numeric, holiday_bookings int, holiday_extra_aed numeric, salary_aed numeric, total_aed numeric)
language sql stable security definer set search_path = public as $$
  with range as (
    select (p_from::timestamp at time zone 'Asia/Dubai') as t0, ((p_to + 1)::timestamp at time zone 'Asia/Dubai') as t1
  ),
  -- treatment lines with the day they were done
  lines as (
    select sl.therapist_id, sl.kind, sl.amount_aed, sl.earned_aed, s.booking_id, bi.starts_at
    from sale_lines sl
    join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
    left join booking_items bi on bi.id = sl.booking_item_id
    cross join range
    where coalesce(bi.starts_at, (select min(starts_at) from booking_items where booking_id = s.booking_id)) >= range.t0
      and coalesce(bi.starts_at, (select min(starts_at) from booking_items where booking_id = s.booking_id)) < range.t1
  ),
  -- late-start fee kept (net of credit notes) per booking
  late as (
    select s.booking_id, sum(sl.amount_aed) as fee
    from sale_lines sl join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
    where sl.kind = 'late_fee' and s.booking_id is not null
    group by s.booking_id having sum(sl.amount_aed) > 0
  ),
  late_bookings as (
    select l.booking_id, l.fee, (select min(starts_at) from booking_items where booking_id = l.booking_id) as starts_at
    from late l
  ),
  therapist_late as (
    select bi.therapist_id as staff_id, sum(case when lb.fee >= 500 then 200 else 100 end) as bonus
    from late_bookings lb join booking_items bi on bi.booking_id = lb.booking_id and bi.kind = 'service', range
    where lb.starts_at >= range.t0 and lb.starts_at < range.t1
    group by bi.therapist_id
  ),
  -- the driver who brings the therapist home gets the bonus; none when it was an Uber (no Empress pick-up)
  driver_late as (
    select r.driver_id as staff_id, sum(case when lb.fee >= 500 then 150 else 75 end) as bonus
    from late_bookings lb join rides r on r.booking_id = lb.booking_id and r.kind = 'pickup' and r.driver_id is not null, range
    where lb.starts_at >= range.t0 and lb.starts_at < range.t1
    group by r.driver_id
  ),
  worked as (
    select l.therapist_id as staff_id,
      count(distinct l.booking_id) filter (where l.kind = 'service') as bookings,
      coalesce(sum(l.earned_aed) filter (where l.kind = 'service'), 0) as earned,
      coalesce(sum(l.amount_aed) filter (where l.kind = 'tip'), 0) as tips,
      count(distinct (l.starts_at at time zone 'Asia/Dubai')::date) filter (where l.kind = 'service' and (l.starts_at at time zone 'Asia/Dubai')::date in (select day from public_holidays)) as holiday_bookings
    from lines l where l.therapist_id is not null
    group by l.therapist_id
  ),
  driven as (
    select r.driver_id as staff_id, count(distinct r.booking_id) as bookings,
      count(distinct (r.planned_at at time zone 'Asia/Dubai')::date) filter (where (r.planned_at at time zone 'Asia/Dubai')::date in (select day from public_holidays)) as holiday_bookings
    from rides r join bookings b on b.id = r.booking_id cross join range
    where b.status not in ('cancelled', 'no_show', 'forfeited')
      and r.planned_at >= range.t0 and r.planned_at < range.t1 and r.driver_id is not null
    group by r.driver_id
  )
  , rows as (
  select st.id, st.display_name, st.role,
    coalesce(w.bookings, d.bookings, 0)::int as bookings,
    round(coalesce(w.earned, 0), 2) as earned,
    coalesce(sp.commission_pct, 0) as pct,
    round(coalesce(w.earned, 0) * coalesce(sp.commission_pct, 0) / 100, 2) as commission,
    round(coalesce(w.tips, 0), 2) as tips,
    coalesce(tl.bonus, dl.bonus, 0) as late_bonus,
    coalesce(w.holiday_bookings, d.holiday_bookings, 0)::int as holiday_bookings,
    coalesce(w.holiday_bookings, d.holiday_bookings, 0) * coalesce(sp.holiday_overtime_aed, 0) as holiday_extra,
    -- salary for the share of the month covered
    round(coalesce(sp.monthly_salary_aed, 0) * ((p_to - p_from + 1)::numeric / extract(day from (date_trunc('month', p_from) + interval '1 month - 1 day'))), 2) as salary
  from staff st
  left join staff_pay sp on sp.staff_id = st.id
  left join worked w on w.staff_id = st.id
  left join driven d on d.staff_id = st.id and st.role = 'driver'
  left join therapist_late tl on tl.staff_id = st.id and st.role = 'therapist'
  left join driver_late dl on dl.staff_id = st.id and st.role = 'driver'
  where sees_pay() and st.role in ('therapist', 'driver', 'ops_coordinator', 'va')
    and (st.active or w.staff_id is not null or d.staff_id is not null)
  )
  select id, display_name, role, bookings, earned, pct, commission, tips, late_bonus, holiday_bookings, holiday_extra, salary,
    commission + tips + late_bonus + holiday_extra + salary
  from rows order by role, display_name
$$;

create or replace function public_menu()
returns table (id uuid, name text, category text, duration_min smallint, price_aed numeric)
language sql stable security definer set search_path = public as $$
  select id, name, category, duration_min, price_aed from services
  where active and category not in ('add-on', 'signature') and ((select enabled from online_booking_settings) or is_office())
  order by category, name, duration_min
$$;

drop function if exists therapist_day(date, uuid);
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
    -- what the treatment earned after discount once checked out, else its list price
    coalesce((select sum(sl.earned_aed) from sale_lines sl join sales s on s.id = sl.sale_id and s.status in ('paid', 'credited')
              where sl.booking_item_id = i.id and sl.kind = 'service'), i.price_aed, s.price_aed),
    case when (select show_commission_to_therapists from business_settings) then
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

-- Fair turns: who has earned least and had the fewest new clients this month. Only ranks, never amounts.
create or replace function allocation_hint(p_date date)
returns table (staff_id uuid, name text, earn_rank int, new_client_rank int, new_clients int)
language sql stable security definer set search_path = public as $$
  with m as (
    select (date_trunc('month', p_date)::date::timestamp at time zone 'Asia/Dubai') t0,
           ((date_trunc('month', p_date) + interval '1 month')::date::timestamp at time zone 'Asia/Dubai') t1
  ),
  items as (
    select bi.therapist_id, bi.booking_id, b.client_id, bi.starts_at,
      coalesce(bi.price_aed, s.price_aed, 0) as value
    from booking_items bi join bookings b on b.id = bi.booking_id left join services s on s.id = bi.service_id, m
    where bi.kind = 'service' and b.status not in ('cancelled', 'no_show', 'forfeited') and bi.starts_at >= m.t0 and bi.starts_at < m.t1
  ),
  firsts as (
    select b.client_id, min(bi.starts_at) first_at from bookings b join booking_items bi on bi.booking_id = b.id
    where b.status not in ('cancelled', 'no_show', 'forfeited') group by b.client_id
  ),
  per as (
    select st.id, st.display_name,
      coalesce(sum(i.value), 0) as value,
      count(distinct i.client_id) filter (where f.first_at = i.starts_at) as new_clients
    from staff st left join items i on i.therapist_id = st.id left join firsts f on f.client_id = i.client_id
    where st.role = 'therapist' and st.active
    group by st.id, st.display_name
  )
  select id, display_name, (rank() over (order by value))::int, (rank() over (order by new_clients))::int, new_clients::int
  from per where is_office()
  order by value
$$;

create or replace function mark_sale_emailed(p_sale uuid, p_to text) returns void
language sql security definer set search_path = public as $$
  update sales set emailed_at = now(), emailed_to = p_to where id = p_sale and is_office()
$$;

revoke all on function allocation_hint(date), mark_sale_emailed(uuid, text), therapist_day(date, uuid) from public, anon;
grant execute on function allocation_hint(date), mark_sale_emailed(uuid, text), therapist_day(date, uuid) to authenticated;


-- Sales, VAT and balances stay visible to owners and the operations executive (not pay).
create or replace function public.sees_money() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('owner', 'va'), false)
$$;
grant execute on function public.sees_money() to authenticated;


create or replace function sales_summary(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with range as (select (p_from::timestamp at time zone 'Asia/Dubai') t0, ((p_to + 1)::timestamp at time zone 'Asia/Dubai') t1),
  s as (select sales.* from sales, range where status in ('paid', 'credited') and paid_at >= t0 and paid_at < t1),
  l as (select sl.* from sale_lines sl join s on s.id = sl.sale_id),
  p as (select py.* from payments py, range where py.received_at >= t0 and py.received_at < t1
        and py.sale_id in (select id from sales where status in ('paid', 'credited', 'open')))
  select jsonb_build_object(
    'invoices', (select count(*) from s where kind = 'invoice'),
    'credit_notes', (select count(*) from s where kind = 'credit_note'),
    'treatments', coalesce((select sum(amount_aed) from l where kind in ('service', 'couple')), 0),
    'discounts', coalesce((select -sum(amount_aed) from l where kind = 'discount'), 0),
    'surcharges', coalesce((select sum(amount_aed) from l where kind = 'surcharge'), 0),
    'late_fees', coalesce((select sum(amount_aed) from l where kind = 'late_fee'), 0),
    'packages_sold', coalesce((select sum(amount_aed) from l where kind = 'package'), 0),
    'gift_cards_sold', coalesce((select sum(amount_aed) from l where kind = 'gift_card'), 0),
    'tips', coalesce((select sum(amount_aed) from l where kind = 'tip'), 0),
    'total_incl_vat', coalesce((select sum(total_aed) from s), 0),
    'vat', coalesce((select sum(vat_aed) from s), 0),
    'payments', coalesce((select jsonb_object_agg(method, amt) from (select method, sum(amount_aed) amt from p group by method) x), '{}'::jsonb),
    'gift_card_redeemed', coalesce((select sum(amount_aed) from p where method = 'gift_card'), 0),
    'package_sessions_used', (select count(*) from package_redemptions r, range where r.redeemed_at >= t0 and r.redeemed_at < t1 and r.reversed_at is null),
    'uber_costs', coalesce((select sum(cost_aed) from uber_rides u, range where u.ridden_at >= t0 and u.ridden_at < t1), 0)
  ) where sees_money()
$$;

create or replace function vat_by_month(p_from date, p_to date)
returns table (month text, sales_incl_vat numeric, vat numeric, net numeric, invoices int, credit_notes int)
language sql stable security definer set search_path = public as $$
  select to_char(paid_at at time zone 'Asia/Dubai', 'YYYY-MM'), sum(total_aed), sum(vat_aed), sum(total_aed - vat_aed),
    count(*) filter (where kind = 'invoice')::int, count(*) filter (where kind = 'credit_note')::int
  from sales
  where sees_money() and status in ('paid', 'credited')
    and paid_at >= (p_from::timestamp at time zone 'Asia/Dubai') and paid_at < ((p_to + 1)::timestamp at time zone 'Asia/Dubai')
  group by 1 order by 1
$$;

create or replace function liabilities()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'gift_cards_open', coalesce((select sum(balance_aed) from gift_cards where status = 'active' and (expires_on is null or expires_on >= current_date)), 0),
    'gift_cards_count', (select count(*) from gift_cards where status = 'active' and balance_aed > 0 and (expires_on is null or expires_on >= current_date)),
    'package_sessions_open', coalesce((select sum(i.sessions_total - i.sessions_used) from client_package_items i join client_packages cp on cp.id = i.client_package_id where cp.status in ('active', 'paused')), 0),
    'package_value_open', coalesce((select sum((i.sessions_total - i.sessions_used) * i.paid_per_session_aed) from client_package_items i join client_packages cp on cp.id = i.client_package_id where cp.status in ('active', 'paused')), 0)
  ) where sees_money()
$$;

create or replace function ltv_by_source()
returns table (source text, clients int, paying_clients int, revenue_aed numeric, avg_ltv_aed numeric, avg_visits numeric)
language sql stable security definer set search_path = public as $$
  with spend as (
    select b.client_id, count(distinct b.id) visits, sum(coalesce(bi.price_aed, s.price_aed, 0)) value
    from bookings b join booking_items bi on bi.booking_id = b.id and bi.kind = 'service' left join services s on s.id = bi.service_id
    where b.status = 'checked_out' group by b.client_id
  )
  select coalesce(nullif(trim(c.source), ''), 'Unknown'), count(*)::int, count(sp.client_id)::int,
    round(coalesce(sum(sp.value), 0), 2), round(coalesce(sum(sp.value), 0) / nullif(count(sp.client_id), 0), 2),
    round(avg(sp.visits), 1)
  from clients c left join spend sp on sp.client_id = c.id
  where sees_money() and c.merged_into is null
  group by 1 order by 4 desc
$$;

notify pgrst, 'reload schema';

