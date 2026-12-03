-- Developer notes are shared by every developer: any account in dev_users
-- reads every note, its screenshot and its replies, and marks any note done
-- or open again. A note is still written only in its writer's own name
-- (save_dev_note is unchanged). Accounts not in dev_users and guests still
-- see and change nothing. Run after 20261128000000_dev_notes.sql and
-- 20261129000000_dev_note_replies.sql; running it twice is harmless.

-- Who marked a note done (null while open, and for notes marked done before
-- this migration). Kept when that account is deleted, as a null.
alter table public.dev_notes
  add column if not exists resolved_by uuid references auth.users(id) on delete set null;
alter table public.dev_notes drop constraint if exists dev_notes_resolved_by;
alter table public.dev_notes
  add constraint dev_notes_resolved_by check (resolved_by is null or status = 'done');

-- The list now reads every developer's notes by status, newest first.
create index if not exists dev_notes_by_status on public.dev_notes (status, created_at desc);

drop policy if exists "Developers read own notes" on public.dev_notes;
drop policy if exists "Developers read all notes" on public.dev_notes;
create policy "Developers read all notes" on public.dev_notes
  for select to authenticated using ((select public.is_developer()));

drop policy if exists "Developers read replies to own notes" on public.dev_note_replies;
drop policy if exists "Developers read all replies" on public.dev_note_replies;
create policy "Developers read all replies" on public.dev_note_replies
  for select to authenticated using ((select public.is_developer()));

-- Mark any note done, or open again, and keep who marked it done. False
-- when there is no such note.
create or replace function public.set_dev_note_status(p_id uuid, p_status text, p_expected_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  changed integer;
begin
  if account_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_expected_user_id is distinct from account_id then
    raise exception 'Account session changed' using errcode = '28000';
  end if;
  if not exists (select 1 from public.dev_users where user_id = account_id) then
    raise exception 'Not a developer' using errcode = '42501';
  end if;
  if p_id is null or p_status is null or p_status not in ('open', 'done') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  update public.dev_notes
    set status = p_status,
      resolved_at = case when p_status = 'done' then coalesce(resolved_at, now()) else null end,
      resolved_by = case when p_status = 'done' then case when status = 'done' then resolved_by else account_id end else null end
    where id = p_id;
  get diagnostics changed = row_count;
  return changed > 0;
end;
$$;
revoke all on function public.set_dev_note_status(uuid, text, uuid) from public, anon;
grant execute on function public.set_dev_note_status(uuid, text, uuid) to authenticated;

-- Short names for the notes' writers and those who marked them done: the
-- part of each account's email address before the @. Only developers get
-- any (and only for accounts that are developers or appear on a note);
-- anyone else gets none.
create or replace function public.dev_note_people()
returns table (user_id uuid, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, split_part(u.email, '@', 1)
  from auth.users as u
  where (select public.is_developer())
    and u.email is not null
    and (exists (select 1 from public.dev_users as d where d.user_id = u.id)
      or exists (select 1 from public.dev_notes as n where n.user_id = u.id or n.resolved_by = u.id));
$$;
revoke all on function public.dev_note_people() from public, anon;
grant execute on function public.dev_note_people() to authenticated;
