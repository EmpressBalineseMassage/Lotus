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
