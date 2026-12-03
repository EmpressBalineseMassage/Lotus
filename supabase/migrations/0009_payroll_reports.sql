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
