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
