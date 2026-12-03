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
