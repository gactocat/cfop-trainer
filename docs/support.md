# Support and inquiries

People reach the developer from the support page (**Support** at the foot
of the top page, website and iOS app), which leads to the contact form once
it is on. With the form on, what they send is saved as data in the database
and read by the developers on **Inquiries** (`/inquiries`); the email
address `gactocat@gmail.com` stays on the support page and the form as a
fallback (it is the App Store's support contact).

At the page's foot is a link to the [Licenses page](licenses.md): the open source
code and fonts we ship. A new package, ported file, font or plugin needs an
entry there, which CI asks for.

Its section on deleting an account leads to `/delete-account`
([accounts](accounts.md#account-deletion)).

## The switch

The form is shown only when `NEXT_PUBLIC_INQUIRY_FORM` is `1` at build time.
Off (the default), nothing changes for visitors: the support page shows the
email address only, without its link to the form, and
`/contact` shows the same email text. Turn it on only after the migration
below is applied, or the form would fail to send.

- Website: set `NEXT_PUBLIC_INQUIRY_FORM=1` in Vercel (Production) and
  redeploy. Turning it off is the same with the variable removed.
- iOS app: the static export reads it when the app is built
  (`npm run ios:sync`), so a build made without it keeps the email text
  until the next build. A build made with it sends to
  `https://cfop.app/api/inquiry`.

## Flow

1. The form (`components/ContactForm.tsx`, `/contact`) takes the message (up
   to 4000 characters), an optional topic (`bug`, `request`, `smart_cube`,
   `account`, `other`) and, signed out, an optional reply address. Signed
   in, the reply goes to the account's address, shown on the form.
2. **Information sent with it** lists everything that goes with the message
   (`lib/inquiry/collect-context.ts`). **Include device details** (on at
   first) leaves the device details out. Signed in, the account's ID always
   goes (the database takes it from the session) and the form says so.
3. The app posts to `/api/inquiry` (`app/api/inquiry/route.web.ts`, handler in
   `lib/inquiry/inquiry-handler.ts`) with the account's access token when
   signed in. The iOS app posts to `https://cfop.app/api/inquiry`; the route
   answers CORS for `capacitor://localhost`. The route is left out of the iOS
   export.
4. The route checks the body, drops a send whose hidden `website` field is
   filled (a bot; it answers as if saved), keeps only the known context
   fields (`cleanInquiryContext`), and calls the database's
   `submit_inquiry()` with the public key and the token. It passes a short
   hash of the connection's IP address for the limits (SHA-256 of the day and
   the address, 16 hex digits), never the address.
5. Once saved, the route posts to `INQUIRY_WEBHOOK_URL`, when set:

   ```json
   { "type": "inquiry", "id": "<uuid>", "category": "bug", "created_at": "2026-12-14T01:02:03.456Z" }
   ```

   with `Authorization: Bearer <INQUIRY_WEBHOOK_SECRET>` when that is set.
   Nothing the sender wrote, and no address, goes to the webhook: the
   receiver reads the inquiry from the database. A webhook that fails leaves
   the inquiry saved.
6. The form says **Received** (and that the reply comes by email when there
   is an address). A failure (offline, the server, too many sends) keeps what
   was written, says what happened with the email address, and the same
   message can be sent again: it keeps its id, so a send whose answer was
   lost is saved once.

Answers: `200 {"ok":true,"notified":true|false}`, `400` (a field, with
`reason`), `401` (the token was refused; the app refreshes the session once
and tries again), `413` (body over 32 KiB), `429` (a limit), `502` (the
database), `503` (Supabase not configured).

## What is kept

| Column | Content |
| --- | --- |
| `id` | Made by the app. |
| `created_at` | When it was saved. |
| `user_id` | The account, from the verified JWT (null for a guest). Deleting the account deletes its inquiries. |
| `reply_email` | The account's address when signed in (read from `auth.users`, not from the request), else the address given, or null. |
| `category` | The topic, or null. |
| `message` | What was written. |
| `context` | The device details shown on the form, or `{}` when left out. |
| `status`, `handled_at`, `handled_by` | `open` or `done`, and when and by whom it was marked done. |
| `staff_note` | The developers' own note. |

`context` holds only these fields: `platform` (`web` or `ios`), `appVersion`
and `appBuild` (iOS), `buildId` (the website's deployment), `os`,
`osVersion`, `browser`, `browserVersion` (from the user agent), `device`
(the iOS model identifier, such as `iPhone17,1`, from `NativeBridge.appInfo`, `lib/app-info.ts`),
`locale`, `theme`, `screen`, `viewport`, `signedIn`, `smartCube` (`brand`,
`protocol` and the model as PostHog gets it, `analyticsModel`), `errors`
(the latest five errors on this page load, through the same `redact` as
PostHog's: email addresses, IDs, smart cube names and MACs taken out) and
`pages` (up to three paths opened before the form, without query or hash;
`lib/inquiry/support-trail.ts`, memory only).

Never kept: passwords, tokens, sign-in links, a smart cube's advertised name
or MAC, solve or practice records, the IP address. Recent sends are kept in
`inquiry_sends` for the limits (the account's id, or the address's hash, and
the time) and deleted after an hour, on the next send or change of status.

## Limits and guards

- `submit_inquiry()` (security definer, callable with the public key): 5 sends
  an hour per account and per connection hash, 60 an hour in all (so a caller
  that skips the route still meets a ceiling), 4000 characters, a context of
  at most 16 KB.
- The route: 32 KiB a request, the honeypot field.
- The tables: row-level security on. `inquiries` is read only by developers
  (`is_developer()`); nobody inserts, changes or deletes rows directly.
  `inquiry_sends` has no grants. Status and note change through
  `set_inquiry_status()` and `set_inquiry_note()`, developers only.
- No new secret: the route uses the public Supabase key; the database takes
  the account from the token.

## Developers' page

**Inquiries** (`/inquiries`, `components/DevInquiries.tsx`, noindex) is in the
settings' developer group, below **Developer notes**, for accounts in
`dev_users` only. It lists the latest 50 inquiries, **Open** or **Done**,
newest first, each with its message, topic, reply address, account ID, time
and what was sent with it, and:

- **Mark done** / **Reopen**,
- a note (**Save note**),
- **Reply by email**: a mail draft to the reply address quoting the message,
- copy (the whole inquiry as text).

## Applying to production

Applied by hand in the Supabase dashboard, once; the migration only adds a
table, a table for the limits, three functions and a policy. It changes no
existing table, function, policy, sign-in setting or redirect URL.

1. Open **SQL Editor** and run the whole of
   [`supabase/migrations/20261214000000_inquiries.sql`](../supabase/migrations/20261214000000_inquiries.sql).
   It needs `public.is_developer()` (from `20261128000000_dev_notes.sql`,
   already applied).
2. Check it, in the same editor:

   ```sql
   -- Row-level security on, no direct writes, developers' reads only.
   select relname, relrowsecurity from pg_class where relname in ('inquiries', 'inquiry_sends');
   select has_table_privilege('anon', 'public.inquiries', 'SELECT') as anon_read,          -- false
          has_table_privilege('anon', 'public.inquiries', 'INSERT') as anon_insert,        -- false
          has_table_privilege('authenticated', 'public.inquiries', 'INSERT') as auth_insert, -- false
          has_table_privilege('authenticated', 'public.inquiry_sends', 'SELECT') as sends_read; -- false
   select policyname, cmd, roles from pg_policies where tablename = 'inquiries';
   select proname, prosecdef from pg_proc
     where proname in ('submit_inquiry', 'set_inquiry_status', 'set_inquiry_note');  -- all true
   select has_function_privilege('anon', 'public.submit_inquiry(uuid, text, text, text, jsonb, text)', 'EXECUTE'); -- true
   select has_function_privilege('anon', 'public.set_inquiry_status(uuid, text)', 'EXECUTE');                     -- false
   ```

   Do not send a test inquiry to production from the editor; the app's own
   first inquiry is the test.
3. Then turn the switch on (above) and, for notifications, set
   `INQUIRY_WEBHOOK_URL` (and optionally `INQUIRY_WEBHOOK_SECRET`) in Vercel,
   server-only, never `NEXT_PUBLIC_`. Both take effect on the next deployment.

To delete an inquiry on request, in **SQL Editor**:
`delete from public.inquiries where id = '<id>';` (or `where user_id = '<id>'`).

## Testing locally

The database part was checked on PGlite (Postgres in WebAssembly, outside
the repository's dependencies) with the migration as written: only developers
read, nobody writes directly, the limits hold, a retried send is kept once,
and deleting an account deletes its inquiries. `scripts/verify-inquiry.mts`
(in CI) drives the route's handler with fixtures.

For the form against a local server, run `next dev` with
`NEXT_PUBLIC_INQUIRY_FORM=1` and `NEXT_PUBLIC_SUPABASE_URL` pointing at a
local Supabase (or a stand-in); never at production. An iOS simulator build
can be pointed at it with `NEXT_PUBLIC_INQUIRY_ENDPOINT=http://localhost:3000/api/inquiry`
at `npm run ios:sync`.
