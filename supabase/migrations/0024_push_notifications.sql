-- LOTUS: free phone notifications for the team (web push from the LOTUS phone page), with WhatsApp only
-- as a fallback. team_notify_mode: off | push (phone notifications only) | on (phone, else WhatsApp).
alter table business_settings drop constraint if exists business_settings_team_notify_mode_check;
alter table business_settings add constraint business_settings_team_notify_mode_check check (team_notify_mode in ('off', 'push', 'on'));

-- Server-only values LOTUS makes for itself (the push signing keys). No policies: only the service key reads it.
create table if not exists app_secrets (name text primary key, value jsonb not null, created_at timestamptz not null default now());
alter table app_secrets enable row level security;

create table if not exists push_subscriptions (
  endpoint text primary key,
  staff_id uuid not null references staff(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subscriptions_staff on push_subscriptions (staff_id);
alter table push_subscriptions enable row level security;
drop policy if exists "own push devices" on push_subscriptions;
create policy "own push devices" on push_subscriptions for select to authenticated using (staff_id = my_staff_id() or is_office());

-- Called from the phone page by the logged-in team member.
create or replace function push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_staff_id();
begin
  if me is null then raise exception 'Not allowed'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'Bad device'; end if;
  insert into push_subscriptions (endpoint, staff_id, p256dh, auth, device) values (p_endpoint, me, p_p256dh, p_auth, left(p_device, 120))
    on conflict (endpoint) do update set staff_id = me, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device;
end $$;
create or replace function push_unsubscribe(p_endpoint text) returns void
language sql security definer set search_path = public as $$ delete from push_subscriptions where endpoint = p_endpoint and staff_id = my_staff_id() $$;
revoke all on function push_subscribe(text, text, text, text), push_unsubscribe(text) from public, anon;
grant execute on function push_subscribe(text, text, text, text), push_unsubscribe(text) to authenticated;

drop function if exists staff_notifications_due();
create or replace function staff_notifications_due() returns table (id bigint, staff_id uuid, role text, phone text, name text, text text)
language sql stable security definer set search_path = public as $$
  select n.id, n.staff_id, st.role::text, st.phone, split_part(st.display_name, ' ', 1), n.text
  from staff_notifications n join staff st on st.id = n.staff_id
  where n.status = 'pending' and n.created_at > now() - interval '12 hours'
  order by n.created_at limit 100
$$;
revoke all on function staff_notifications_due() from public, anon, authenticated;
notify pgrst, 'reload schema';
