-- Replies to developer notes: what was done about a note, written by the
-- developers' bot (Cube Coach), which cannot otherwise write to the
-- database. A note takes any number of replies (a fix, then a further fix).
-- The writer of a note reads its replies in the app; nobody inserts, changes
-- or deletes them directly. They are written only through reply_dev_note,
-- which anyone may call with the public key but which needs a token whose
-- SHA-256 hash is in dev_reply_tokens: the token is the only secret, kept by
-- the bot, and the database never holds it.
create table public.dev_reply_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  -- Shown as the replies' author.
  author text not null default 'Cube Coach' check (char_length(author) between 1 and 40),
  created_at timestamptz not null default now()
);
alter table public.dev_reply_tokens enable row level security;
revoke all on public.dev_reply_tokens from anon, authenticated;

create table public.dev_note_replies (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.dev_notes(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  author text not null check (char_length(author) between 1 and 40),
  -- The token that wrote it, for the limits below; not readable by the app.
  -- Replacing a token (deleting its row) keeps the replies it wrote.
  token_hash text references public.dev_reply_tokens(token_hash) on delete set null,
  created_at timestamptz not null default now()
);
create index dev_note_replies_by_note on public.dev_note_replies (note_id, created_at);
create index dev_note_replies_by_token on public.dev_note_replies (token_hash, created_at desc);
alter table public.dev_note_replies enable row level security;
revoke all on public.dev_note_replies from anon, authenticated;
grant select (id, note_id, body, author, created_at) on public.dev_note_replies to authenticated;
create policy "Developers read replies to own notes" on public.dev_note_replies
  for select to authenticated using (
    (select public.is_developer())
    and exists (select 1 from public.dev_notes as note where note.id = dev_note_replies.note_id and note.user_id = (select auth.uid()))
  );

-- Add a reply. The token is checked against the stored hashes; a wrong one
-- changes nothing. Limits: 4000 characters a reply, 10 replies a minute per
-- token, 100 replies per note.
create function public.reply_dev_note(p_token text, p_note_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  token public.dev_reply_tokens%rowtype;
  reply_id uuid;
begin
  if p_token is null or char_length(p_token) not between 32 and 256 then
    raise exception 'Invalid token' using errcode = 'PT403';
  end if;
  select * into token from public.dev_reply_tokens
    where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if not found then raise exception 'Invalid token' using errcode = 'PT403'; end if;
  if p_body is null or p_body !~ '[^[:space:]]' or char_length(p_body) > 4000 then
    raise exception 'Invalid reply' using errcode = '22023';
  end if;
  if p_note_id is null or not exists (select 1 from public.dev_notes where id = p_note_id) then
    raise exception 'No such note' using errcode = 'PT404';
  end if;
  -- One writer at a time per token, so the counts below hold.
  perform pg_advisory_xact_lock(hashtextextended(token.token_hash, 0));
  if (select count(*) from public.dev_note_replies
      where token_hash = token.token_hash and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Too many replies; try again in a minute' using errcode = 'PT429';
  end if;
  if (select count(*) from public.dev_note_replies where note_id = p_note_id) >= 100 then
    raise exception 'This note has too many replies' using errcode = 'PT429';
  end if;
  insert into public.dev_note_replies (note_id, body, author, token_hash)
    values (p_note_id, p_body, token.author, token.token_hash)
    returning id into reply_id;
  return reply_id;
end;
$$;
revoke all on function public.reply_dev_note(text, uuid, text) from public;
grant execute on function public.reply_dev_note(text, uuid, text) to anon, authenticated;
