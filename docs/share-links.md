# Short share links

A solve's share link carries the whole solve (`/s?d=<data>`,
[Share link](solve.md#share-link)), so a smart cube solve's is 150 to 210
characters. When Share is pressed, a long one is kept in the database and
given as `https://cfop.app/s/ab3dE9xK`, 27 characters. Every long link goes
on opening, and is what is given whenever a short one cannot be had.

## Which links

- One longer than 60 characters, written on `cfop.app` (`LONG_LINK`,
  `lib/share-link/share-link.ts`): a smart cube's solve or practice
  attempt. One timed by hand is 37 to 48 characters. It stays as it is, and
  nothing is stored.
- An account is not needed, and the link is not tied to one.

## Flow

1. The Share dialog (`components/SolveShare.tsx`) opens at once with the
   long link and asks `POST /api/share-link` for the short one
   (`lib/share-link/short-link.ts`), beside the card image. Nothing waits
   for it: Post to X's address takes the short link once it is there.
2. Copy link copies the short link. Pressed before the answer, it waits for
   it a second at most, then copies the long one (the short one is there for
   the next press). Safari writes to the clipboard only in the tap itself, so
   the text is handed over as a promise (`ClipboardItem`) from the tap.
3. The route (`app/api/share-link/route.web.ts`, handler in
   `lib/share-link/share-link-handler.ts`) takes the link's data
   (`{"d":"..."}`), checks that it reads as a solve or a practice attempt
   (`decodeSolveLink`, `decodePracticeLink`) and calls the database's
   `save_share_link()` with the public key. It passes a short hash of the
   connection's IP address for the limits, as the contact form does, never
   the address.
4. The function answers the id, and the route `{"ok":true,"id":"ab3dE9xK"}`.

Offline, or when anything fails (the migration not run, the database down, a
limit), the long link is given and nothing is said.

Answers: `200`, `400` (`body`, `short`, `not a solve`), `413`, `429` (a
limit), `502` (the database), `503` (Supabase not configured, or the
migration not run). CORS allows the apps' origins (`lib/app-origins.ts`).
The iOS app asks the website's route from version 1.1 on: 1.0's App Privacy
answers do not have the links. The Android app asks it from its first version.

The route and the short link's page run in Tokyo (`hnd1`, `vercel.json`),
beside the database; the project's other functions run in Washington, from
where one request to it takes most of a second.

## Opening one

`/s/<id>` (`app/s/[id]/page.web.tsx`) shows what `/s?d=<data>` shows, with
the same title, card and `noindex`, and keeps the short address. The page
reads the data on the server through `read_share_link()`
(`lib/share-link/read-share-link.ts`). The card image is the long link's,
`/api/solve-card?d=<data>&v=…` (`solveCardPath`): it is cached for good and
needs no database.

- A link found is kept in the server's memory for an hour at most. Next.js's
  data cache is not used: past its time it answers once more with what it had.
- An id that is not there (never made, mistyped, deleted), or whose data does
  not read as a solve, answers 404 with the note for a link that cannot be
  read. It is asked for again each time.
- When the database does not answer, the page says so with Try again. It is
  neither cached nor a 404. The status is 200, as a page can choose no other.
- Offline, the service worker shows a link opened before on that device from
  its cache, as it does for a long link.

## What is kept

| Table | Column | Content |
| --- | --- | --- |
| `share_links` | `id` | 8 characters of 58 (no `0`, `O`, `I`, `l`), from the data's SHA-256; longer only where another link has them already |
| | `data` | The long link's data, as it is |
| | `created_at` | When it was first kept |
| `share_link_sends` | `source`, `at` | For the limits: the connection's hash (SHA-256 of the day and the address, 16 hex digits) and when |

Never kept with a link: an account, an IP address, a device, the smart cube's
name. The same solve shared twice has the one row and the one link, and a
retried save changes nothing.

Rows of `share_link_sends` older than an hour are deleted whenever a link is
kept or read from the database, so on a quiet site one can stay longer than
the hour.

The id never reaches analytics or an inquiry: `/s/<id>` is cut to `/s`
(`withoutShareLinkIds`), so a short link's page counts as the long one's
([analytics](analytics.md)).

## Limits and guards

- `save_share_link()` and `read_share_link()` are security definer and take
  the public key, so they check everything themselves: 40 to 4,096
  characters of base64url, and for new links 60 an hour per connection hash,
  600 an hour and 2,000,000 characters a day in all. A caller that skips the
  route can keep text that is no solve, up to those limits; its page is a 404.
- Neither function lists links. Nobody reads or writes the tables directly
  (row-level security on, no policies, no grants).

## Deleting a link

Someone who wants a link gone writes through the contact page with the link.
In Supabase's **SQL Editor**, with the part after `/s/`:

```sql
delete from public.share_links where id = 'ab3dE9xK';
```

It stops opening within the hour. Someone who has the solve can share it
again, which gives the same link. A long link holds the solve itself and
cannot be taken back.

## Backup

The links are in the [daily backup of the database](accounts.md#backup). A
deleted link is gone from the backups 30 days later, as the privacy policy says.
After restoring one, delete again the links deleted since it was made.

## Applying to production

Once, by hand, before or after the deploy: until it has run, long links are
given. The migration
([`20261225000000_share_links.sql`](../supabase/migrations/20261225000000_share_links.sql))
only adds two tables and three functions.

1. Paste the file into Supabase's **SQL Editor** and run it.
2. Check it, in the same editor. It answers `true`:

   ```sql
   select public.read_share_link('zzzzzzzz') is null and has_function_privilege('anon', 'public.save_share_link(text, text)', 'EXECUTE') and not has_table_privilege('anon', 'public.share_links', 'SELECT') as ok;
   ```

## Checks

- `scripts/verify-share-link.mts` (CI): the server's two sides and the
  device's, with a stand-in for the database.
- `scripts/verify-share-link-db.mts` (CI): the migration as written in
  PGlite, installed outside the repository: ids, two links with the same id,
  the limits, the grants.
- `scripts/verify-share-link-browser.mts` (CI): the dialog and an opened link
  in Chromium and WebKit.
