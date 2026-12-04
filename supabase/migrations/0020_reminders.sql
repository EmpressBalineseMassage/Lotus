-- LOTUS: WhatsApp reminder 3 hours before, with the client's own address (Amna, 4 Dec 2026).
-- Never before 08:00: a 10:00-10:59 start gets it at 08:00, anything earlier at 20:00 the evening before.
-- Sent through Respond with an approved WhatsApp template. Off until Amna approves the wording.

alter table business_settings add column if not exists reminders_mode text not null default 'off' check (reminders_mode in ('off', 'test', 'on')),
  add column if not exists reminders_test_phone text,
  add column if not exists reminders_template text not null default 'lotus_reminder_3h',
  add column if not exists respond_channel_id bigint not null default 566035;

create table if not exists booking_reminders (
  booking_id uuid primary key references bookings(id) on delete cascade,
  send_at timestamptz not null,
  sent_at timestamptz,
  to_phone text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  error text,
  test boolean not null default false
);
alter table booking_reminders enable row level security;
drop policy if exists "office reads reminders" on booking_reminders;
create policy "office reads reminders" on booking_reminders for select to authenticated using (is_office());

create or replace function reminder_time(p_start timestamptz) returns timestamptz language sql immutable as $$
  select case
    when ((p_start - interval '3 hours') at time zone 'Asia/Dubai')::time >= '08:00' then p_start - interval '3 hours'
    when (p_start at time zone 'Asia/Dubai')::time >= '10:00' then ((p_start at time zone 'Asia/Dubai')::date + time '08:00') at time zone 'Asia/Dubai'
    else (((p_start at time zone 'Asia/Dubai')::date - 1) + time '20:00') at time zone 'Asia/Dubai'
  end
$$;

-- Bookings whose reminder is due now (only for the server, with the service key).
create or replace function reminders_due() returns table (booking_id uuid, first_name text, starts_at timestamptz, services text, therapists text,
  address text, phone text)
language sql stable security definer set search_path = public as $$
  select b.id, c.first_name, s.starts_at, s.services, s.therapists,
    concat_ws(', ', nullif(a.address_text, ''), a.area),
    (select p.number from client_phones p where p.client_id = c.id order by (p.kind = 'whatsapp') desc limit 1)
  from bookings b join clients c on c.id = b.client_id left join client_addresses a on a.id = b.address_id
  join lateral (select min(bi.starts_at) as starts_at,
      string_agg(distinct coalesce(sv.name, bi.service_name), ' + ') as services,
      string_agg(distinct st.display_name, ' and ') as therapists
    from booking_items bi left join services sv on sv.id = bi.service_id left join staff st on st.id = bi.therapist_id
    where bi.booking_id = b.id and bi.kind = 'service') s on true
  where b.status in ('booked_unpaid', 'confirmed')
    and s.starts_at > now() and s.starts_at < now() + interval '16 hours'
    and reminder_time(s.starts_at) <= now()
    and not exists (select 1 from booking_reminders r where r.booking_id = b.id and r.status in ('sent', 'skipped'))
  order by s.starts_at
  limit 40
$$;
revoke all on function reminders_due() from public, anon, authenticated;
notify pgrst, 'reload schema';
