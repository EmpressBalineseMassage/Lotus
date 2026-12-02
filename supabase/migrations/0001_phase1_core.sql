-- LOTUS phase 1: core tables for staff, clients, addresses, bookings and rides.
-- Money tables (sales, payments, invoices) come in phase 2.

create extension if not exists "pgcrypto";

-- Staff ---------------------------------------------------------------

create type staff_role as enum ('owner', 'ops_coordinator', 'va', 'therapist', 'driver');

create table staff (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique,               -- Supabase login, set when the person is invited
  full_name text not null,                -- as on bank transfers
  display_name text not null,             -- what the team calls them
  role staff_role not null,
  phone text,
  preferred_language text not null default 'en' check (preferred_language in ('en', 'ar')),
  weekly_day_off smallint[] not null default '{}',   -- 0 = Sunday ... 6 = Saturday
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table vehicles (
  id uuid primary key default gen_random_uuid(),
  name text not null,                     -- e.g. "Van 1", "CMC", "Small car"
  therapist_capacity smallint not null,
  bed_capacity smallint,
  default_driver_id uuid references staff(id),
  active boolean not null default true
);

create table staff_absences (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  kind text not null check (kind in ('leave', 'sick', 'blocked', 'event')),
  note text,
  check (ends_at > starts_at)
);

-- Clients -------------------------------------------------------------

create table households (
  id uuid primary key default gen_random_uuid(),
  name text,
  created_at timestamptz not null default now()
);

create table clients (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text,
  gender text,
  birthday date,
  email text,
  household_id uuid references households(id),
  regular_therapist_id uuid references staff(id),
  due_date date,                          -- pregnancy: current week is calculated from this
  do_not_upsell boolean not null default false,
  marketing_consent boolean not null default false,  -- one tick: WhatsApp, SMS, email, newsletter
  marketing_consent_at timestamptz,
  source text,                            -- ad, group, partner, code, referral
  referred_by_client_id uuid references clients(id),
  team_notes text,                        -- shown to the team on every booking
  fresha_client_id text unique,           -- for the import
  created_at timestamptz not null default now()
);

create type phone_kind as enum ('whatsapp', 'local_mobile', 'sms_work');

create table client_phones (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  number text not null,                   -- E.164, e.g. +971501234567
  kind phone_kind not null,
  unique (client_id, number)
);

create table client_addresses (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  label text not null default 'Home',
  address_text text,
  area text,
  lat double precision,
  lng double precision,
  maps_url text,
  outside_dubai boolean not null default false,
  access_notes text,                      -- e.g. Palm security needs Emirates ID in advance
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

-- Services ------------------------------------------------------------

create table services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,                 -- massage, prenatal, facial, body contouring, add-on
  duration_min smallint not null,
  price_aed numeric(10,2) not null,       -- incl. VAT
  valid_from date not null default '2027-01-01',
  valid_to date,
  min_notice_hours smallint not null default 0,   -- Harmony Transcendence: 24
  active boolean not null default true
);

-- Bookings ------------------------------------------------------------

create type booking_status as enum (
  'booked_unpaid', 'confirmed', 'arrived', 'finished',
  'checked_out', 'cancelled', 'no_show', 'forfeited'
);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  reference text unique not null,         -- short code shown to the team and on payment links
  client_id uuid not null references clients(id),
  address_id uuid references client_addresses(id),
  status booking_status not null default 'booked_unpaid',
  labels text[] not null default '{}',    -- outside_dubai, gift_card, package, cash, vip
  is_couple boolean not null default false,
  setup_buffer_min smallint not null default 15,
  leave_buffer_min smallint not null default 15,
  late_start_fee_aed numeric(10,2) not null default 0,  -- 250 for 22:30, 500 for 23:00
  notes text,
  created_by uuid references staff(id),
  created_at timestamptz not null default now(),
  fresha_ref text unique
);

-- One row per treatment per therapist (a couple booking has two rows).
create table booking_items (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id) on delete cascade,
  service_id uuid references services(id),
  therapist_id uuid references staff(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  guest_name text,                        -- second person in a couple booking
  check (ends_at > starts_at)
);

create index booking_items_therapist_time on booking_items (therapist_id, starts_at);

-- Rides ---------------------------------------------------------------

create table rides (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid references staff(id),
  vehicle_id uuid references vehicles(id),
  kind text not null check (kind in ('pickup', 'dropoff')),
  booking_id uuid references bookings(id),
  planned_at timestamptz not null,
  done_at timestamptz,                    -- drop-off tap also sets the booking to arrived
  from_label text,
  to_label text,
  to_lat double precision,
  to_lng double precision,
  note text
);

create table ride_passengers (
  ride_id uuid not null references rides(id) on delete cascade,
  therapist_id uuid not null references staff(id),
  primary key (ride_id, therapist_id)
);

create table uber_rides (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references bookings(id),
  therapist_id uuid references staff(id),
  cost_aed numeric(10,2) not null,
  ridden_at timestamptz not null default now(),
  note text
);

-- Activity log --------------------------------------------------------

create table activity_log (
  id bigserial primary key,
  table_name text not null,
  record_id uuid not null,
  action text not null,                   -- insert, update, delete
  changed_by uuid,                        -- auth user
  changed_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb
);

create or replace function log_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into activity_log (table_name, record_id, action, changed_by, old_data, new_data)
  values (
    tg_table_name,
    case when tg_op = 'DELETE' then old.id else new.id end,
    lower(tg_op),
    auth.uid(),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger log_clients after insert or update or delete on clients
  for each row execute function log_activity();
create trigger log_client_addresses after insert or update or delete on client_addresses
  for each row execute function log_activity();
create trigger log_bookings after insert or update or delete on bookings
  for each row execute function log_activity();
create trigger log_booking_items after insert or update or delete on booking_items
  for each row execute function log_activity();
create trigger log_rides after insert or update or delete on rides
  for each row execute function log_activity();

-- Pregnancy week, worked out every day from the due date.
create or replace view client_pregnancy with (security_invoker = true) as
select id as client_id,
       due_date,
       40 - ceil((due_date - current_date) / 7.0)::int as current_week
from clients
where due_date is not null and due_date >= current_date - 7;

-- Row-level security is switched on for every table; the access rules per role
-- (drivers see no prices or client phone numbers, therapists see no commission)
-- come with the app in the next step.
alter table staff enable row level security;
alter table vehicles enable row level security;
alter table staff_absences enable row level security;
alter table households enable row level security;
alter table clients enable row level security;
alter table client_phones enable row level security;
alter table client_addresses enable row level security;
alter table services enable row level security;
alter table bookings enable row level security;
alter table booking_items enable row level security;
alter table rides enable row level security;
alter table ride_passengers enable row level security;
alter table uber_rides enable row level security;
alter table activity_log enable row level security;
