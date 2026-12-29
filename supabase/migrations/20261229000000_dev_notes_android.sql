-- Developer notes from the Android app: dev_notes.platform also takes
-- 'android'. Until this is run, a note saved in the Android app is refused by
-- the table's check and the app says it was not saved; notes from the website
-- and the iOS app go on as before. Nothing else changes: save_dev_note passes
-- the platform on and leaves it to this check. Run after
-- 20261128000000_dev_notes.sql; running it twice is harmless.
-- See docs/dev-mode.md, Notes from the Android app.

do $$
declare
  old_check text;
begin
  -- The check has no name of its own in 20261128000000_dev_notes.sql, so it is
  -- found by its column. Its name in Postgres is dev_notes_platform_check.
  for old_check in
    select c.conname from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'public.dev_notes'::regclass and c.contype = 'c'
      and a.attname = 'platform' and cardinality(c.conkey) = 1
  loop
    execute format('alter table public.dev_notes drop constraint %I', old_check);
  end loop;
end;
$$;
alter table public.dev_notes
  add constraint dev_notes_platform_check check (platform in ('web', 'ios', 'android'));
