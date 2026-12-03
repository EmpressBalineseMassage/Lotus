-- LOTUS: pay rates and public holidays. Pay is kept apart from the staff table so the ops coordinator
-- (who works with the team list) never sees commission or salary. Owners and the VA do.

create table staff_pay (
  staff_id uuid primary key references staff(id) on delete cascade,
  id uuid not null unique default gen_random_uuid(),   -- for the activity log
  commission_pct numeric(5,2) not null default 0,     -- % of what the treatment earned after discount
  monthly_salary_aed numeric(10,2) not null default 0,
  holiday_overtime_aed numeric(10,2) not null default 0, -- extra per booking worked on a public holiday
  notes text,
  updated_at timestamptz not null default now()
);

create table public_holidays (
  day date primary key,
  name text not null
);

create or replace function public.sees_pay() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('owner', 'va'), false)
$$;
grant execute on function public.sees_pay() to authenticated;

alter table staff_pay enable row level security;
alter table public_holidays enable row level security;
create policy "owner and va see pay" on staff_pay for select to authenticated using (sees_pay());
create policy "owner edits pay" on staff_pay for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
create policy "office reads holidays" on public_holidays for select to authenticated using (is_office());
create policy "owner edits holidays" on public_holidays for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');

create trigger log_staff_pay after insert or update or delete on staff_pay for each row execute function log_activity();
create trigger log_staff after insert or update or delete on staff for each row execute function log_activity();
create trigger log_services after insert or update or delete on services for each row execute function log_activity();

-- Prices and the team are changed by owners only; the rest of the office reads them.
drop policy if exists "office full access" on services;
drop policy if exists "office reads services" on services;
drop policy if exists "owner edits services" on services;
create policy "office reads services" on services for select to authenticated using (is_office());
create policy "owner edits services" on services for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');
drop policy if exists "office full access" on staff;
drop policy if exists "office reads staff" on staff;
drop policy if exists "owner edits staff" on staff;
create policy "office reads staff" on staff for select to authenticated using (is_office());
create policy "owner edits staff" on staff for all to authenticated using (my_role() = 'owner') with check (my_role() = 'owner');

-- UAE public holidays 2027 (Islamic dates move with the moon sighting; adjust when announced).
insert into public_holidays (day, name) values
  ('2027-01-01', 'New Year''s Day'),
  ('2027-03-09', 'Eid al-Fitr'), ('2027-03-10', 'Eid al-Fitr'), ('2027-03-11', 'Eid al-Fitr'),
  ('2027-05-15', 'Arafat Day'), ('2027-05-16', 'Eid al-Adha'), ('2027-05-17', 'Eid al-Adha'), ('2027-05-18', 'Eid al-Adha'),
  ('2027-06-06', 'Islamic New Year'),
  ('2027-08-14', 'Prophet''s Birthday'),
  ('2027-12-01', 'Commemoration Day'),
  ('2027-12-02', 'National Day'), ('2027-12-03', 'National Day')
on conflict do nothing;

notify pgrst, 'reload schema';
