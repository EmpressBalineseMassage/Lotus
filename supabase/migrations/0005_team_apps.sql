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
