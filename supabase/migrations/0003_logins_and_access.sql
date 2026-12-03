-- LOTUS: staff logins and access rules per role.
-- Apply only after the staff who need access have an email in the staff table,
-- because from here on the app needs a login to read or change anything.

alter table staff add column if not exists email text unique;

-- Who is the logged-in person? (null when not linked to an active staff member)
create or replace function public.my_staff_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from staff where auth_user_id = auth.uid() and active
$$;

create or replace function public.my_role() returns staff_role
language sql stable security definer set search_path = public as $$
  select role from staff where auth_user_id = auth.uid() and active
$$;

-- Owner, ops coordinator and VA work in the back office.
create or replace function public.is_office() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('owner', 'ops_coordinator', 'va'), false)
$$;

-- On first login, link the login to the staff member with the same email.
create or replace function public.claim_staff() returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  update staff set auth_user_id = auth.uid()
   where auth_user_id is null and active and lower(email) = lower(auth.email())
  returning id into sid;
  return coalesce(sid, my_staff_id());
end $$;

revoke all on function public.claim_staff() from public, anon;
grant execute on function public.claim_staff(), public.my_role(), public.my_staff_id(), public.is_office() to authenticated;

-- Back office: full access to the operational tables.
do $$
declare t text;
begin
  foreach t in array array['staff', 'vehicles', 'staff_absences', 'households', 'clients', 'client_phones',
                           'client_addresses', 'services', 'bookings', 'booking_items', 'rides', 'ride_passengers', 'uber_rides']
  loop
    execute format('create policy "office full access" on %I for all to authenticated using (is_office()) with check (is_office())', t);
  end loop;
end $$;

-- Everyone logged in can read their own staff record.
create policy "own staff record" on staff for select to authenticated using (auth_user_id = auth.uid());

-- Activity log: back office can read, nobody edits it by hand (rows come from triggers).
create policy "office reads log" on activity_log for select to authenticated using (is_office());

-- Requests: back office only, no more access without login.
drop policy if exists "requests readable" on requests;
drop policy if exists "requests insertable" on requests;
drop policy if exists "requests updatable" on requests;
revoke all on requests from anon;
create policy "office reads requests" on requests for select to authenticated using (is_office());
create policy "office adds requests" on requests for insert to authenticated with check (is_office());
create policy "office updates requests" on requests for update to authenticated using (is_office()) with check (is_office());

-- Driver and therapist access (their own rides and bookings, never prices or client phones)
-- is added with the phone apps.

notify pgrst, 'reload schema';
