-- Short share links: a solve's link (/s?d=<the solve>) kept under a short id
-- (/s/ab3dE9xK) when Share is pressed and the link is long. It only adds: no
-- existing table, function or policy changes. See docs/share-links.md.
--
-- Kept: the link's data as it is and when it was first kept. Nothing about
-- who made it: no account, address or device. Nobody reads or writes the
-- tables directly. A link is kept through save_share_link and read through
-- read_share_link, which take the public key (the website's server calls
-- them) and so check everything themselves; neither lists links.
create table public.share_links (
  id text primary key check (id ~ '^[1-9A-HJ-NP-Za-km-z]{8,21}$'),
  -- What the long link has after /s?d= (lib/solve/solve-link.ts).
  data text not null check (char_length(data) between 40 and 4096 and data ~ '^[A-Za-z0-9_-]+$'),
  created_at timestamptz not null default now()
);
create index share_links_by_time on public.share_links (created_at);
alter table public.share_links enable row level security;
revoke all on public.share_links from anon, authenticated;

-- Recent saves, for the limits only: a short hash of the connection's
-- address made by the website's server (never the address itself) and when.
-- Rows older than an hour are deleted whenever a link is kept or opened.
create table public.share_link_sends (
  source text not null check (source ~ '^[0-9a-f]{16}$'),
  at timestamptz not null default now()
);
create index share_link_sends_by_source on public.share_link_sends (source, at desc);
create index share_link_sends_by_time on public.share_link_sends (at);
alter table public.share_link_sends enable row level security;
revoke all on public.share_link_sends from anon, authenticated;

-- A link's id: the first p_length (21 at most) base-58 digits, lowest first,
-- of the first 128 bits of the data's SHA-256. No 0, O, I or l.
create function public.share_link_id(p_data text, p_length integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  alphabet constant text := '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  hash constant bytea := sha256(convert_to(p_data, 'UTF8'));
  n numeric := 0;
  id text := '';
begin
  for i in 0..15 loop n := n * 256 + get_byte(hash, i); end loop;
  for i in 1..p_length loop
    id := id || substr(alphabet, mod(n, 58)::integer + 1, 1);
    n := div(n, 58);
  end loop;
  return id;
end;
$$;
revoke all on function public.share_link_id(text, integer) from public, anon, authenticated;

-- Keep a link's data; returns its id. The same data always has the one row
-- and id, so a retried save changes nothing and meets no limit. The id is 8
-- characters, longer only where another link has it already.
-- Limits on new links: 60 an hour per connection, 600 an hour in all, and
-- 2,000,000 characters a day in all (some 10,000 solves), so the table
-- cannot be filled up.
create function public.save_share_link(p_data text, p_source text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id text;
  kept text;
begin
  if p_data is null or char_length(p_data) not between 40 and 4096 or p_data !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid link' using errcode = '22023';
  end if;
  if p_source is not null and p_source !~ '^[0-9a-f]{16}$' then
    raise exception 'Invalid source' using errcode = '22023';
  end if;

  -- One save at a time, so the id and the counts below hold.
  perform pg_advisory_xact_lock(hashtextextended('public.save_share_link', 0));
  delete from public.share_link_sends where at < now() - interval '1 hour';

  for length in 8..21 loop
    new_id := public.share_link_id(p_data, length);
    select data into kept from public.share_links where id = new_id;
    exit when not found;
    if kept = p_data then return new_id; end if;
    new_id := null;
  end loop;
  if new_id is null then raise exception 'No id left' using errcode = '22023'; end if;

  if (select count(*) from public.share_link_sends where source = p_source) >= 60
    or (select count(*) from public.share_links where created_at > now() - interval '1 hour') >= 600
    or (select coalesce(sum(char_length(data)), 0) from public.share_links
        where created_at > now() - interval '1 day') + char_length(p_data) > 2000000 then
    raise exception 'Too many links; try again later' using errcode = 'PT429';
  end if;
  if p_source is not null then insert into public.share_link_sends (source) values (p_source); end if;
  insert into public.share_links (id, data) values (new_id, p_data);
  return new_id;
end;
$$;
revoke all on function public.save_share_link(text, text) from public;
grant execute on function public.save_share_link(text, text) to anon, authenticated;

-- The data kept under an id; null when there is none.
create function public.read_share_link(p_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.share_link_sends where at < now() - interval '1 hour';
  return (select data from public.share_links where id = p_id);
end;
$$;
revoke all on function public.read_share_link(text) from public;
grant execute on function public.read_share_link(text) to anon, authenticated;
