-- LOTUS: the driver answers "Coming in 10 / 20 / 30 min", LOTUS advises driver or Uber from the rules
-- (apartment, villa, summer, next booking), an assistant always decides. Plus a waiting-time report.

alter table rides add column if not exists driver_eta_at timestamptz,
  add column if not exists driver_answered_at timestamptz;

create or replace function driver_eta(p_ride uuid, p_minutes int) returns void
language plpgsql security definer set search_path = public as $$
declare r rides;
begin
  select * into r from rides where id = p_ride;
  if r.id is null then raise exception 'Ride not found.'; end if;
  if r.driver_id is distinct from my_staff_id() and not is_office() then raise exception 'Not your ride.'; end if;
  update rides set driver_eta_at = now() + make_interval(mins => greatest(0, least(p_minutes, 120))), driver_answered_at = now() where id = p_ride;
  if r.booking_id is not null then
    insert into booking_events (booking_id, kind, detail, by_staff) values (r.booking_id, 'driver_eta', 'coming in ' || p_minutes || ' min', my_staff_id());
  end if;
end $$;

-- A new "pick me up" asks the driver again.
create or replace function reset_driver_eta() returns trigger language plpgsql as $$
begin
  if new.ready_set_at is distinct from old.ready_set_at then new.driver_eta_at := null; new.driver_answered_at := null; end if;
  return new;
end $$;
drop trigger if exists rides_reset_eta on rides;
create trigger rides_reset_eta before update on rides for each row execute function reset_driver_eta();

drop function if exists pickups_waiting();
create or replace function pickups_waiting() returns table (ride_id uuid, booking_id uuid, reference text, area text, therapists text,
  ready_at timestamptz, ready_set_at timestamptz, driver text, has_uber boolean, building text, driver_eta_at timestamptz, next_start timestamptz, next_area text)
language sql stable security definer set search_path = public as $$
  select r.id, b.id, b.reference, a.area,
    (select string_agg(st.display_name, ', ') from ride_passengers rp join staff st on st.id = rp.therapist_id where rp.ride_id = r.id),
    r.ready_at, r.ready_set_at, d.display_name,
    exists (select 1 from uber_rides u where u.booking_id = b.id and u.ridden_at > r.ready_set_at - interval '2 hours'),
    a.building, r.driver_eta_at,
    nx.starts_at, nx.area
  from rides r join bookings b on b.id = r.booking_id left join client_addresses a on a.id = b.address_id left join staff d on d.id = r.driver_id
  left join lateral (
    select bi.starts_at, a2.area from ride_passengers rp join booking_items bi on bi.therapist_id = rp.therapist_id
      join bookings b2 on b2.id = bi.booking_id left join client_addresses a2 on a2.id = b2.address_id
    where rp.ride_id = r.id and bi.booking_id <> b.id and bi.kind = 'service' and bi.starts_at > r.ready_at
      and bi.starts_at < r.ready_at + interval '4 hours' and b2.status not in ('cancelled', 'no_show', 'forfeited')
    order by bi.starts_at limit 1) nx on true
  where is_office() and r.kind = 'pickup' and r.done_at is null and r.ready_at is not null and r.ready_at > now() - interval '6 hours'
  order by r.ready_at
$$;

-- How long therapists waited: from "ready" to "picked up", per therapist.
create or replace function waiting_times(p_from date, p_to date) returns table (therapist text, pickups int, avg_min int, max_min int, over_20 int, over_30 int)
language sql stable security definer set search_path = public as $$
  with w as (
    select st.display_name as therapist, greatest(0, extract(epoch from (r.done_at - r.ready_at)) / 60) as m
    from rides r join ride_passengers rp on rp.ride_id = r.id join staff st on st.id = rp.therapist_id
    where is_office() and r.kind = 'pickup' and r.ready_at is not null and r.done_at is not null
      and r.ready_at >= (p_from::timestamp at time zone 'Asia/Dubai') and r.ready_at < ((p_to + 1)::timestamp at time zone 'Asia/Dubai')
  )
  select therapist, count(*)::int, round(avg(m))::int, round(max(m))::int, count(*) filter (where m > 20)::int, count(*) filter (where m > 30)::int
  from w group by therapist order by avg(m) desc
$$;

revoke all on function driver_eta(uuid, int), pickups_waiting(), waiting_times(date, date) from public, anon;
grant execute on function driver_eta(uuid, int), pickups_waiting(), waiting_times(date, date) to authenticated;

-- driver_day: add the driver's answer
drop function if exists driver_day(date, uuid);
create or replace function public.driver_day(p_date date, p_staff uuid default null)
returns table (
  ride_id uuid, kind text, planned_at timestamptz, done_at timestamptz, booking_id uuid, reference text, booking_status booking_status,
  starts_at timestamptz, ends_at timestamptz, therapists text, vehicle text, area text, address_text text, access_notes text,
  maps_url text, lat double precision, lng double precision, outside_dubai boolean, note text, ready_at timestamptz, driver_eta_at timestamptz
)
language sql stable security definer set search_path = public as $$
  with me as (select staff_for_app(p_staff) as id)
  select r.id, r.kind, r.planned_at, r.done_at, b.id, b.reference, b.status,
    (select min(starts_at) from booking_items where booking_id = b.id and kind = 'service'),
    (select max(ends_at) from booking_items where booking_id = b.id and kind = 'service'),
    (select string_agg(st.display_name, ', ' order by st.display_name) from ride_passengers rp join staff st on st.id = rp.therapist_id where rp.ride_id = r.id),
    v.name, a.area, a.address_text, a.access_notes, a.maps_url, coalesce(r.to_lat, a.lat), coalesce(r.to_lng, a.lng),
    coalesce(a.outside_dubai, false), r.note, r.ready_at, r.driver_eta_at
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
revoke all on function driver_day(date, uuid) from public, anon;
grant execute on function driver_day(date, uuid) to authenticated;

notify pgrst, 'reload schema';
