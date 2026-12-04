-- LOTUS: permission roles like Fresha. Each team member has a role; a role is a list of options that Amna
-- ticks in Settings > Permission roles. Owners always have every option. New roles can be added any time.

create table if not exists permission_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  app text not null default 'office' check (app in ('office', 'therapist', 'driver')),  -- which screen they open
  perms text[] not null default '{}',
  locked boolean not null default false,  -- the owner role cannot be changed
  created_at timestamptz not null default now()
);
alter table permission_roles enable row level security;
drop policy if exists "team reads roles" on permission_roles;
create policy "team reads roles" on permission_roles for select to authenticated using (my_staff_id() is not null);

alter table staff add column if not exists permission_role_id uuid references permission_roles(id);

insert into permission_roles (name, description, app, perms, locked) values
  ('Owner', 'Everything, always. Amna and Mohamed.', 'office', '{}', true),
  ('Operations executive', 'Runs the day: calendar, clients, checkout, drivers, sales numbers. No pay, commission or settings.', 'office', array['calendar.view_all','calendar.create','calendar.reschedule','calendar.reassign','calendar.cancel','calendar.no_show','calendar.late_exception','calendar.see_prices','calendar.block_own','calendar.block_all','calendar.book_busy','sales.checkout','sales.tips','sales.discounts','sales.part_payment','sales.sell_items','sales.payment_links','sales.refund','sales.see_totals','sales.view_all','sales.appointments_list','sales.packages_sold','sales.gift_cards_sold','clients.view','clients.contact','clients.edit','clients.tags','clients.notes','clients.merge','clients.segments','clients.messages','catalog.view','team.rides','team.journey','team.waiting','team.schedule','team.allocation','reports.access','reports.team','settings.feedback']::text[], false),
  ('Operations coordinator', 'Books and checks out, plans drivers. Sees booking prices but not sales totals.', 'office', array['calendar.view_all','calendar.create','calendar.reschedule','calendar.reassign','calendar.cancel','calendar.no_show','calendar.see_prices','calendar.block_own','calendar.block_all','sales.checkout','sales.tips','sales.sell_items','sales.payment_links','sales.appointments_list','clients.view','clients.contact','clients.edit','clients.tags','clients.notes','clients.messages','catalog.view','team.rides','team.journey','team.waiting','team.allocation','settings.feedback']::text[], false),
  ('Therapist', 'Own bookings on the phone screen, with prices.', 'therapist', array['calendar.see_prices','calendar.block_own']::text[], false),
  ('Driver', 'Own rides on the phone screen. Never prices.', 'driver', '{}', false)
on conflict (name) do nothing;

update staff s set permission_role_id = r.id from permission_roles r
where s.permission_role_id is null and r.name = case s.role
  when 'owner' then 'Owner' when 'va' then 'Operations executive' when 'ops_coordinator' then 'Operations coordinator'
  when 'therapist' then 'Therapist' when 'driver' then 'Driver' end;

create or replace function has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select st.role = 'owner' or r.locked or p = any(r.perms)
    from staff st left join permission_roles r on r.id = st.permission_role_id
    where st.id = my_staff_id()), false)
$$;

create or replace function my_perms() returns text[]
language sql stable security definer set search_path = public as $$
  select case when st.role = 'owner' or r.locked then array['*'] else coalesce(r.perms, '{}') end
  from staff st left join permission_roles r on r.id = st.permission_role_id where st.id = my_staff_id()
$$;

-- The two money rules now follow the roles.
create or replace function public.sees_money() returns boolean
language sql stable security definer set search_path = public as $$ select has_perm('sales.see_totals') $$;
create or replace function public.sees_pay() returns boolean
language sql stable security definer set search_path = public as $$ select has_perm('team.pay') $$;

-- Managing roles (owners, or whoever has "Can manage permission roles").
create or replace function save_permission_role(p_id uuid, p_name text, p_description text, p_app text, p_perms text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; lk boolean;
begin
  if not has_perm('team.permissions') then raise exception 'Only the owner can change permission roles.'; end if;
  if p_id is null then
    insert into permission_roles (name, description, app, perms) values (trim(p_name), p_description, coalesce(p_app, 'office'), coalesce(p_perms, '{}')) returning id into rid;
  else
    select locked into lk from permission_roles where id = p_id;
    if lk then raise exception 'The Owner role always has everything.'; end if;
    update permission_roles set name = trim(p_name), description = p_description, app = coalesce(p_app, app), perms = coalesce(p_perms, '{}') where id = p_id returning id into rid;
  end if;
  return rid;
end $$;

create or replace function set_staff_role(p_staff uuid, p_role uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r permission_roles;
begin
  if not has_perm('team.permissions') then raise exception 'Only the owner can change roles.'; end if;
  select * into r from permission_roles where id = p_role;
  if r.id is null then raise exception 'Role not found.'; end if;
  if p_staff = my_staff_id() and not r.locked then raise exception 'You cannot take the owner role away from yourself.'; end if;
  update staff set permission_role_id = r.id,
    role = case when r.locked then 'owner'::staff_role when r.app = 'therapist' then 'therapist'::staff_role when r.app = 'driver' then 'driver'::staff_role
                when role in ('owner', 'va', 'ops_coordinator') and not (role = 'owner') then role else 'va'::staff_role end
  where id = p_staff;
end $$;

create or replace function delete_permission_role(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('team.permissions') then raise exception 'Only the owner can change permission roles.'; end if;
  if exists (select 1 from permission_roles where id = p_id and locked) then raise exception 'The Owner role cannot be removed.'; end if;
  if exists (select 1 from staff where permission_role_id = p_id) then raise exception 'Move the team members in this role to another role first.'; end if;
  delete from permission_roles where id = p_id;
end $$;

revoke all on function has_perm(text), my_perms(), save_permission_role(uuid, text, text, text, text[]), set_staff_role(uuid, uuid), delete_permission_role(uuid) from public, anon;
grant execute on function has_perm(text), my_perms(), save_permission_role(uuid, text, text, text, text[]), set_staff_role(uuid, uuid), delete_permission_role(uuid) to authenticated;
notify pgrst, 'reload schema';

-- New team members (or a role changed in Settings) get the matching standard role.
create or replace function staff_default_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.permission_role_id is null or (tg_op = 'UPDATE' and new.role is distinct from old.role and new.permission_role_id is not distinct from old.permission_role_id) then
    select id into new.permission_role_id from permission_roles where name = case new.role
      when 'owner' then 'Owner' when 'va' then 'Operations executive' when 'ops_coordinator' then 'Operations coordinator'
      when 'therapist' then 'Therapist' when 'driver' then 'Driver' end;
  end if;
  return new;
end $$;
drop trigger if exists staff_default_role on staff;
create trigger staff_default_role before insert or update of role on staff for each row execute function staff_default_role();
notify pgrst, 'reload schema';
