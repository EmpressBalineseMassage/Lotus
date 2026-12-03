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
