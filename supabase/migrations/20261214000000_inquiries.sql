-- Inquiries: what people send from the app's contact form (/contact),
-- kept as data rather than email. Run after 20261128000000_dev_notes.sql
-- (it uses is_developer()). It only adds: no existing table, function or
-- policy changes. See docs/support.md.
--
-- Nobody reads or writes the table directly but developers (dev_users),
-- who read every inquiry and change its status and note through the
-- functions below. An inquiry is written only through submit_inquiry, which
-- the website's /api/inquiry calls with the public key (and the account's
-- token when signed in): the account comes from the verified JWT, never
-- from what was sent, and the function keeps the limits. Deleting an account
-- deletes its inquiries.
create table public.inquiries (
  -- Made by the app, so a send retried after a lost answer is kept once.
  id uuid primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete cascade,
  -- The account's address when signed in, else what the sender gave (if any).
  reply_email text check (reply_email is null or (char_length(reply_email) <= 254 and reply_email ~ '^[^@[:space:]]+@[^@[:space:]]+$')),
  category text check (category is null or category in ('bug', 'request', 'smart_cube', 'account', 'other')),
  message text not null check (char_length(message) between 1 and 4000 and message ~ '[^[:space:]]'),
  -- The device and app details the sender saw on the form (empty when left off).
  context jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object' and pg_column_size(context) <= 16384),
  status text not null default 'open' check (status in ('open', 'done')),
  handled_at timestamptz,
  -- Who marked it done; kept as a null when that account is deleted.
  handled_by uuid references auth.users(id) on delete set null,
  -- The developers' own note on it.
  staff_note text check (staff_note is null or char_length(staff_note) <= 4000)
);
create index inquiries_by_status on public.inquiries (status, created_at desc);
create index inquiries_by_user on public.inquiries (user_id);
create index inquiries_by_handler on public.inquiries (handled_by);
alter table public.inquiries enable row level security;
revoke all on public.inquiries from anon, authenticated;
grant select on public.inquiries to authenticated;
create policy "Developers read inquiries" on public.inquiries
  for select to authenticated using ((select public.is_developer()));

-- Recent sends, for the limits only: a key per sender (the account, or a
-- short hash of the connection's address made by /api/inquiry; never the
-- address itself) and when. Rows older than an hour are deleted whenever an
-- inquiry is sent or handled. No client reads or changes it.
create table public.inquiry_sends (
  sender text not null check (char_length(sender) <= 64),
  at timestamptz not null default now()
);
create index inquiry_sends_by_sender on public.inquiry_sends (sender, at desc);
alter table public.inquiry_sends enable row level security;
revoke all on public.inquiry_sends from anon, authenticated;

-- Keep an inquiry. Returns when it was kept (the same for a retried send).
-- Limits: 5 an hour per account and per connection, 60 an hour in all.
create function public.submit_inquiry(
  p_id uuid,
  p_message text,
  p_category text,
  p_reply_email text,
  p_context jsonb,
  p_source text
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  kept public.inquiries%rowtype;
  email text;
  senders text[];
begin
  if p_id is null then raise exception 'Invalid inquiry' using errcode = '22023'; end if;
  if p_message is null or p_message !~ '[^[:space:]]' or char_length(p_message) > 4000 then
    raise exception 'Invalid message' using errcode = '22023';
  end if;
  if p_category is not null and p_category not in ('bug', 'request', 'smart_cube', 'account', 'other') then
    raise exception 'Invalid category' using errcode = '22023';
  end if;
  if p_context is null then p_context := '{}'::jsonb; end if;
  if jsonb_typeof(p_context) <> 'object' or pg_column_size(p_context) > 16384 then
    raise exception 'Invalid context' using errcode = '22023';
  end if;
  if p_source is not null and p_source !~ '^[0-9a-f]{16}$' then
    raise exception 'Invalid source' using errcode = '22023';
  end if;

  -- Signed in, the reply goes to the account's own address.
  if uid is not null then
    select u.email into email from auth.users as u where u.id = uid;
    if not found then raise exception 'No such account' using errcode = 'PT401'; end if;
  else
    email := nullif(btrim(p_reply_email), '');
    if email is not null and (char_length(email) > 254 or email !~ '^[^@[:space:]]+@[^@[:space:]]+$') then
      raise exception 'Invalid email' using errcode = '22023';
    end if;
  end if;

  -- One send at a time, so the counts below hold.
  perform pg_advisory_xact_lock(hashtextextended('public.submit_inquiry', 0));

  select * into kept from public.inquiries where id = p_id;
  if found then
    if kept.user_id is not distinct from uid then return kept.created_at; end if;
    raise exception 'Invalid inquiry' using errcode = '22023';
  end if;

  delete from public.inquiry_sends where at < now() - interval '1 hour';
  senders := array['all'];
  if uid is not null then senders := senders || ('user:' || uid::text); end if;
  if p_source is not null then senders := senders || ('ip:' || p_source); end if;
  if (select count(*) from public.inquiry_sends where sender = 'all') >= 60
    or exists (select 1 from public.inquiry_sends where sender = any(senders) and sender <> 'all'
               group by sender having count(*) >= 5) then
    raise exception 'Too many inquiries; try again later' using errcode = 'PT429';
  end if;
  insert into public.inquiry_sends (sender) select unnest(senders);

  insert into public.inquiries (id, user_id, reply_email, category, message, context)
    values (p_id, uid, email, p_category, p_message, p_context)
    returning * into kept;
  return kept.created_at;
end;
$$;
revoke all on function public.submit_inquiry(uuid, text, text, text, jsonb, text) from public;
grant execute on function public.submit_inquiry(uuid, text, text, text, jsonb, text) to anon, authenticated;

-- Mark an inquiry done, or open again. Developers only; false when there is
-- no such inquiry.
create function public.set_inquiry_status(p_id uuid, p_status text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select public.is_developer()) then raise exception 'Not a developer' using errcode = 'PT403'; end if;
  if p_status is null or p_status not in ('open', 'done') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  delete from public.inquiry_sends where at < now() - interval '1 hour';
  update public.inquiries set
    status = p_status,
    handled_at = case when p_status = 'done' then now() end,
    handled_by = case when p_status = 'done' then (select auth.uid()) end
    where id = p_id;
  return found;
end;
$$;
revoke all on function public.set_inquiry_status(uuid, text) from public, anon;
grant execute on function public.set_inquiry_status(uuid, text) to authenticated;

-- The developers' note on an inquiry (empty clears it). Developers only;
-- false when there is no such inquiry.
create function public.set_inquiry_note(p_id uuid, p_note text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select public.is_developer()) then raise exception 'Not a developer' using errcode = 'PT403'; end if;
  if p_note is not null and char_length(p_note) > 4000 then
    raise exception 'Invalid note' using errcode = '22023';
  end if;
  update public.inquiries set staff_note = nullif(btrim(p_note), '') where id = p_id;
  return found;
end;
$$;
revoke all on function public.set_inquiry_note(uuid, text) from public, anon;
grant execute on function public.set_inquiry_note(uuid, text) to authenticated;
