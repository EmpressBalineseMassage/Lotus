-- The change history holds old and new values of every record, including pay rates.
-- Only owners read it.
drop policy if exists "office reads log" on activity_log;
create policy "owners read log" on activity_log for select to authenticated using (my_role() = 'owner');
create index if not exists activity_log_changed_at on activity_log (changed_at desc);
create index if not exists activity_log_record on activity_log (record_id);
notify pgrst, 'reload schema';
