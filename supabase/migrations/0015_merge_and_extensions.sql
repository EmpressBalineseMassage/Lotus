-- LOTUS: merge duplicate clients (with undo), hide unused cards, and "client extended" from the therapist.

-- 1. Hidden (archived) client cards: kept for history, left out of search and lists. -----------------
alter table clients add column if not exists archived_at timestamptz;

-- 2. Merging ---------------------------------------------------------------------------------------
-- Every row that pointed at the merged card is moved to the kept card, and written down here so the
-- merge can be undone exactly.
create table if not exists client_merges (
  id uuid primary key default gen_random_uuid(),
  kept_id uuid not null references clients(id),
  merged_id uuid not null references clients(id),
  moved jsonb not null default '[]',        -- [{t: table, c: column, ids: [...]}]
  dropped_phones jsonb not null default '[]', -- phone rows removed because the kept card already had that number
  kept_before jsonb not null,                -- the kept card before empty fields were filled in
  merged_by uuid default auth.uid(),
  merged_at timestamptz not null default now(),
  undone_at timestamptz
);
alter table client_merges enable row level security;
drop policy if exists "office reads merges" on client_merges;
create policy "office reads merges" on client_merges for select to authenticated using (is_office());

create or replace function merge_clients(p_keep uuid, p_merge uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare k clients; m clients; fk record; ids uuid[]; moved jsonb := '[]'; dropped jsonb; mid uuid;
begin
  if not is_office() then raise exception 'Only the office can merge clients.'; end if;
  if p_keep = p_merge then raise exception 'Pick two different clients.'; end if;
  select * into k from clients where id = p_keep for update;
  select * into m from clients where id = p_merge for update;
  if k.id is null or m.id is null then raise exception 'Client not found.'; end if;
  if k.merged_into is not null or m.merged_into is not null then raise exception 'One of these clients was already merged.'; end if;

  -- same number on both cards: keep the kept card's row, remember the other
  select coalesce(jsonb_agg(to_jsonb(p)), '[]') into dropped from client_phones p
    where p.client_id = p_merge and p.number in (select number from client_phones where client_id = p_keep);
  delete from client_phones where client_id = p_merge and number in (select number from client_phones where client_id = p_keep);

  -- every column in the database that points at clients(id), except the merge marker itself
  for fk in
    select cl.relname as t, a.attname as c
    from pg_constraint con
    join pg_class cl on cl.oid = con.conrelid
    join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public'
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
    where con.contype = 'f' and con.confrelid = 'public.clients'::regclass and array_length(con.conkey, 1) = 1
      and not (cl.relname = 'clients' and a.attname = 'merged_into')
      and cl.relname <> 'client_merges'
  loop
    execute format('select coalesce(array_agg(id), ''{}'') from %I where %I = $1', fk.t, fk.c) into ids using p_merge;
    if array_length(ids, 1) > 0 then
      execute format('update %I set %I = $1 where id = any($2)', fk.t, fk.c) using p_keep, ids;
      moved := moved || jsonb_build_object('t', fk.t, 'c', fk.c, 'ids', to_jsonb(ids));
    end if;
  end loop;

  insert into client_merges (kept_id, merged_id, moved, dropped_phones, kept_before)
    values (p_keep, p_merge, moved, dropped, to_jsonb(k)) returning id into mid;

  -- fill the kept card's empty fields from the merged one; notes are joined
  update clients set
    email = coalesce(email, m.email),
    last_name = coalesce(last_name, m.last_name),
    birthday = coalesce(birthday, m.birthday),
    due_date = coalesce(due_date, m.due_date),
    gender = coalesce(gender, m.gender),
    do_not_upsell = do_not_upsell or m.do_not_upsell,
    marketing_consent = marketing_consent or m.marketing_consent,
    team_notes = nullif(concat_ws(' · ', team_notes, m.team_notes), '')
  where id = p_keep;
  update clients set merged_into = p_keep where id = p_merge;
  return mid;
end $$;

create or replace function undo_client_merge(p_merge uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g client_merges; x jsonb; p jsonb;
begin
  if not is_office() then raise exception 'Only the office can undo a merge.'; end if;
  select * into g from client_merges where id = p_merge for update;
  if g.id is null or g.undone_at is not null then raise exception 'Nothing to undo.'; end if;
  for x in select * from jsonb_array_elements(g.moved) loop
    execute format('update %I set %I = $1 where id = any($2)', x->>'t', x->>'c')
      using g.merged_id, (select array_agg(v::uuid) from jsonb_array_elements_text(x->'ids') v);
  end loop;
  for p in select * from jsonb_array_elements(g.dropped_phones) loop
    insert into client_phones select * from jsonb_populate_record(null::client_phones, p) on conflict do nothing;
  end loop;
  update clients c set email = b.email, last_name = b.last_name, birthday = b.birthday, due_date = b.due_date,
    gender = b.gender, do_not_upsell = b.do_not_upsell, marketing_consent = b.marketing_consent, team_notes = b.team_notes
  from jsonb_populate_record(null::clients, g.kept_before) b where c.id = g.kept_id;
  update clients set merged_into = null where id = g.merged_id;
  update client_merges set undone_at = now() where id = p_merge;
end $$;

-- 3. Client extended -----------------------------------------------------------------------------
-- The therapist taps "Client extended 30 / 60 min". The pick-up moves later straight away, and the
-- office sees it to add the time to the booking and send the payment link.
alter table bookings add column if not exists extension_min smallint,
  add column if not exists extension_asked_at timestamptz,
  add column if not exists extension_asked_by uuid references staff(id),
  add column if not exists extension_handled_at timestamptz;

create or replace function therapist_extended(p_item uuid, p_minutes int) returns text
language plpgsql security definer set search_path = public as $$
declare it booking_items; r rides; driver text; mins int := case when p_minutes >= 60 then 60 else 30 end;
begin
  select * into it from booking_items where id = p_item;
  if it.id is null then raise exception 'Booking not found.'; end if;
  if it.therapist_id is distinct from my_staff_id() and not is_office() then raise exception 'Not your booking.'; end if;

  update bookings set extension_min = coalesce(extension_min, 0) + mins, extension_asked_at = now(),
    extension_asked_by = it.therapist_id, extension_handled_at = null
  where id = it.booking_id;

  select rd.* into r from rides rd join ride_passengers rp on rp.ride_id = rd.id
    where rd.booking_id = it.booking_id and rd.kind = 'pickup' and rp.therapist_id = it.therapist_id and rd.done_at is null limit 1;
  if r.id is not null then
    update rides set planned_at = greatest(planned_at, it.ends_at) + make_interval(mins => mins), ready_at = null
      where id = r.id;
  end if;
  select display_name into driver from staff where id = r.driver_id;
  return coalesce(driver, '');
end $$;

create or replace function extensions_waiting() returns table (booking_id uuid, reference text, client text, therapists text,
  minutes smallint, asked_at timestamptz, area text)
language sql stable security definer set search_path = public as $$
  select b.id, b.reference, concat_ws(' ', c.first_name, c.last_name),
    (select string_agg(distinct st.display_name, ', ') from booking_items bi join staff st on st.id = bi.therapist_id where bi.booking_id = b.id),
    b.extension_min, b.extension_asked_at, a.area
  from bookings b join clients c on c.id = b.client_id left join client_addresses a on a.id = b.address_id
  where is_office() and b.extension_asked_at is not null and b.extension_handled_at is null
    and b.extension_asked_at > now() - interval '18 hours'
  order by b.extension_asked_at
$$;

create or replace function extension_handled(p_booking uuid) returns void
language sql security definer set search_path = public as $$
  update bookings set extension_handled_at = now() where id = p_booking and is_office();
$$;

revoke all on function merge_clients(uuid, uuid), undo_client_merge(uuid), therapist_extended(uuid, int),
  extensions_waiting(), extension_handled(uuid) from public, anon;
grant execute on function merge_clients(uuid, uuid), undo_client_merge(uuid), therapist_extended(uuid, int),
  extensions_waiting(), extension_handled(uuid) to authenticated;

notify pgrst, 'reload schema';
