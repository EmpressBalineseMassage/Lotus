-- LOTUS requests list (temporary, removed once LOTUS is live).
create table requests (
  id bigserial primary key,
  title text not null check (char_length(title) between 1 and 300),
  details text check (char_length(details) <= 3000),
  area text not null default 'Other',
  requested_by text check (char_length(requested_by) <= 60),
  phase text not null default 'To decide',
  status text not null default 'New' check (status in ('New', 'Planned', 'Building', 'Done', 'Not doing')),
  created_at timestamptz not null default now()
);

alter table requests enable row level security;

-- Until staff logins exist, the app may read, add and update requests, but never delete them.
-- No client data belongs in this list.
create policy "requests readable" on requests for select to anon, authenticated using (true);
create policy "requests insertable" on requests for insert to anon, authenticated with check (true);
create policy "requests updatable" on requests for update to anon, authenticated using (true) with check (true);
