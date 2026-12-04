-- LOTUS: the journey of every booking (dropped off, arrived, extended, finished, pick me up, picked up),
-- apartment or villa on addresses (for the pick-up rules), and a health check for the hourly monitor.

create table if not exists booking_events (
  id bigint generated always as identity primary key,
  booking_id uuid not null references bookings(id) on delete cascade,
  kind text not null,          -- created, confirmed, dropped_off, arrived, extended, finished, pick_me_up, picked_up, checked_out, cancelled, no_show
  detail text,
  by_staff uuid references staff(id),
  at timestamptz not null default now()
);
create index if not exists booking_events_booking on booking_events (booking_id, at);
create index if not exists booking_events_at on booking_events (at);
alter table booking_events enable row level security;
drop policy if exists "office reads journey" on booking_events;
create policy "office reads journey" on booking_events for select to authenticated using (is_office());

create or replace function log_booking_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := my_staff_id();
begin
  if tg_op = 'INSERT' then
    insert into booking_events (booking_id, kind, by_staff) values (new.id, 'created', me);
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into booking_events (booking_id, kind, by_staff) values (new.id, new.status::text, me);
  end if;
  if new.extension_asked_at is distinct from old.extension_asked_at and new.extension_asked_at is not null then
    insert into booking_events (booking_id, kind, detail, by_staff)
      values (new.id, 'extended', (new.extension_min - coalesce(old.extension_min, 0))::text || ' min', me);
  end if;
  if new.extension_handled_at is distinct from old.extension_handled_at and new.extension_handled_at is not null then
    insert into booking_events (booking_id, kind, detail, by_staff) values (new.id, 'extension_handled', 'time added, payment link sent', me);
  end if;
  if new.pickup_ready_at is distinct from old.pickup_ready_at and new.pickup_ready_at is not null then
    insert into booking_events (booking_id, kind, detail, by_staff)
      values (new.id, 'pick_me_up', case when new.pickup_ready_at > now() + interval '1 minute'
        then 'ready at ' || to_char(new.pickup_ready_at at time zone 'Asia/Dubai', 'HH24:MI') else 'ready now' end, me);
  end if;
  return new;
end $$;
drop trigger if exists bookings_journey on bookings;
create trigger bookings_journey after insert or update on bookings for each row execute function log_booking_events();

create or replace function log_ride_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare d text;
begin
  if new.booking_id is null then return new; end if;
  select display_name into d from staff where id = new.driver_id;
  if new.done_at is not null and old.done_at is null then
    insert into booking_events (booking_id, kind, detail, by_staff)
      values (new.booking_id, case when new.kind = 'dropoff' then 'dropped_off' else 'picked_up' end, d, my_staff_id());
  elsif new.driver_id is distinct from old.driver_id and new.driver_id is not null then
    insert into booking_events (booking_id, kind, detail, by_staff)
      values (new.booking_id, 'driver_set', (case when new.kind = 'dropoff' then 'drop-off: ' else 'pick-up: ' end) || coalesce(d, ''), my_staff_id());
  end if;
  return new;
end $$;
drop trigger if exists rides_journey on rides;
create trigger rides_journey after update on rides for each row execute function log_ride_events();

-- Uber logged for a booking
create or replace function log_uber_events() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.booking_id is not null then
    insert into booking_events (booking_id, kind, by_staff) values (new.booking_id, 'uber', my_staff_id());
  end if;
  return new;
end $$;
drop trigger if exists uber_journey on uber_rides;
create trigger uber_journey after insert on uber_rides for each row execute function log_uber_events();

-- Journey of one day, for the office: every event of bookings that start that day.
create or replace function journey_day(p_date date) returns table (
  booking_id uuid, reference text, client text, therapists text, area text, starts_at timestamptz,
  kind text, detail text, by_name text, at timestamptz)
language sql stable security definer set search_path = public as $$
  with b as (
    select bk.id, bk.reference, concat_ws(' ', c.first_name, c.last_name) as client, a.area,
      (select min(starts_at) from booking_items where booking_id = bk.id and kind = 'service') as starts_at,
      (select string_agg(distinct st.display_name, ', ') from booking_items bi join staff st on st.id = bi.therapist_id where bi.booking_id = bk.id) as therapists
    from bookings bk join clients c on c.id = bk.client_id left join client_addresses a on a.id = bk.address_id
    where is_office() and exists (select 1 from booking_items bi where bi.booking_id = bk.id and bi.kind = 'service'
      and bi.starts_at >= (p_date::timestamp at time zone 'Asia/Dubai') and bi.starts_at < ((p_date + 1)::timestamp at time zone 'Asia/Dubai'))
  )
  select b.id, b.reference, b.client, b.therapists, b.area, b.starts_at, e.kind, e.detail, s.display_name, e.at
  from b join booking_events e on e.booking_id = b.id left join staff s on s.id = e.by_staff
  order by b.starts_at, b.id, e.at
$$;

-- Apartment or villa: decides how long a therapist may wait for her pick-up.
alter table client_addresses add column if not exists building text check (building in ('apartment', 'villa', 'hotel', 'office'));

-- Health check for the hourly monitor. Says only "ok" and how fresh the data is, nothing personal.
create or replace function lotus_health() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'ok', true,
    'now', now(),
    'last_booking_change', (select max(at) from booking_events),
    'open_extensions', (select count(*) from bookings where extension_asked_at > now() - interval '3 hours' and extension_handled_at is null and extension_asked_at < now() - interval '30 minutes'),
    'pickups_without_driver', (select count(*) from rides where kind = 'pickup' and done_at is null and driver_id is null
        and ready_at between now() - interval '2 hours' and now() - interval '20 minutes'
        and not exists (select 1 from uber_rides u where u.booking_id = rides.booking_id and u.ridden_at > rides.ready_set_at - interval '2 hours'))
  )
$$;

revoke all on function journey_day(date), lotus_health() from public, anon;
grant execute on function journey_day(date) to authenticated;
grant execute on function lotus_health() to anon, authenticated;

notify pgrst, 'reload schema';

-- The monitor e-mails at most once every 6 hours for the same problem.
create table if not exists health_alerts (key text primary key check (length(key) <= 120), sent_at timestamptz not null);
alter table health_alerts enable row level security;
create or replace function health_should_alert(p_key text) returns boolean
language plpgsql security definer set search_path = public as $$
declare last timestamptz;
begin
  select sent_at into last from health_alerts where key = left(p_key, 120);
  if last is not null and last > now() - interval '6 hours' then return false; end if;
  insert into health_alerts (key, sent_at) values (left(p_key, 120), now()) on conflict (key) do update set sent_at = excluded.sent_at;
  delete from health_alerts where sent_at < now() - interval '7 days';
  return true;
end $$;
revoke all on function health_should_alert(text) from public;
grant execute on function health_should_alert(text) to anon, authenticated;
notify pgrst, 'reload schema';
