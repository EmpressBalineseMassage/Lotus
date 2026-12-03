-- LOTUS: the therapist tells the driver when to come. "Ready in 15 minutes" or "Ready now" sets the
-- pick-up time on her pick-up ride; with no driver on it, the office sees it in red to book an Uber.

alter table rides add column if not exists ready_at timestamptz,       -- when the therapist will be outside
  add column if not exists ready_set_at timestamptz;                    -- when she pressed the button
alter table bookings add column if not exists pickup_ready_at timestamptz;

create or replace function therapist_ready(p_item uuid, p_minutes int) returns text
language plpgsql security definer set search_path = public as $$
declare it booking_items; ready timestamptz := now() + make_interval(mins => greatest(0, least(p_minutes, 60)));
  r rides; driver text;
begin
  select * into it from booking_items where id = p_item;
  if it.id is null then raise exception 'Booking not found.'; end if;
  if it.therapist_id is distinct from my_staff_id() and not is_office() then raise exception 'Not your booking.'; end if;

  update bookings set pickup_ready_at = ready where id = it.booking_id;
  select rd.* into r from rides rd join ride_passengers rp on rp.ride_id = rd.id
    where rd.booking_id = it.booking_id and rd.kind = 'pickup' and rp.therapist_id = it.therapist_id limit 1;
  if r.id is null then
    -- no pick-up planned yet: make one without a driver, so the office sees it straight away
    insert into rides (kind, booking_id, planned_at, ready_at, ready_set_at, note)
      values ('pickup', it.booking_id, ready, ready, now(), 'Therapist ready: needs a driver or an Uber') returning * into r;
    insert into ride_passengers (ride_id, therapist_id) values (r.id, it.therapist_id);
  else
    update rides set ready_at = ready, ready_set_at = now(), planned_at = ready where id = r.id;
  end if;
  select display_name into driver from staff where id = r.driver_id;
  return coalesce(driver, '');
end $$;

-- Pick-ups the office should act on now: ready (or ready soon) and not done.
create or replace function pickups_waiting() returns table (ride_id uuid, booking_id uuid, reference text, area text, therapists text,
  ready_at timestamptz, driver text, has_uber boolean)
language sql stable security definer set search_path = public as $$
  select r.id, b.id, b.reference, a.area,
    (select string_agg(st.display_name, ', ') from ride_passengers rp join staff st on st.id = rp.therapist_id where rp.ride_id = r.id),
    r.ready_at, d.display_name,
    exists (select 1 from uber_rides u where u.booking_id = b.id and u.ridden_at > r.ready_set_at - interval '2 hours')
  from rides r join bookings b on b.id = r.booking_id left join client_addresses a on a.id = b.address_id left join staff d on d.id = r.driver_id
  where is_office() and r.kind = 'pickup' and r.done_at is null and r.ready_at is not null and r.ready_at > now() - interval '6 hours'
  order by r.ready_at
$$;

drop function if exists driver_day(date, uuid);
create or replace function public.driver_day(p_date date, p_staff uuid default null)
returns table (
  ride_id uuid, kind text, planned_at timestamptz, done_at timestamptz, booking_id uuid, reference text, booking_status booking_status,
  starts_at timestamptz, ends_at timestamptz, therapists text, vehicle text, area text, address_text text, access_notes text,
  maps_url text, lat double precision, lng double precision, outside_dubai boolean, note text, ready_at timestamptz
)
language sql stable security definer set search_path = public as $$
  with me as (select staff_for_app(p_staff) as id)
  select r.id, r.kind, r.planned_at, r.done_at, b.id, b.reference, b.status,
    (select min(starts_at) from booking_items where booking_id = b.id and kind = 'service'),
    (select max(ends_at) from booking_items where booking_id = b.id and kind = 'service'),
    (select string_agg(st.display_name, ', ' order by st.display_name) from ride_passengers rp join staff st on st.id = rp.therapist_id where rp.ride_id = r.id),
    v.name, a.area, a.address_text, a.access_notes, a.maps_url, coalesce(r.to_lat, a.lat), coalesce(r.to_lng, a.lng),
    coalesce(a.outside_dubai, false), r.note, r.ready_at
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

revoke all on function therapist_ready(uuid, int), pickups_waiting(), driver_day(date, uuid) from public, anon;
grant execute on function therapist_ready(uuid, int), pickups_waiting(), driver_day(date, uuid) to authenticated;

notify pgrst, 'reload schema';
