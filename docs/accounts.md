# Account setup

CFOP Trainer uses Supabase Auth (email and password, and optionally Google and
Apple) and PostgreSQL. Google and Apple sign-in are off until they are set up
and switched on; see [Google and Apple sign-in](auth/google-apple-setup.md), also for how Google
returns to `/auth/google` on the web instead of through Supabase. Without the two
public environment variables below, guest mode remains available and sign-in is
shown as unavailable.

## Current provisioning status

As of September 20, 2026:

- Created the `cfop-trainer` Supabase resource on the Free plan in Tokyo (`hnd1`).
- Connected it to the `cfop-trainer` Vercel project's Production environment.
- Supabase project reference: `lwlsbgcksljmonggtiex`.
- Applied `20260919000000_account_data.sql`, including the `PT409` conflict code.
  Do not run the initial migration again on this project.
- Verified live email/password authentication, database saves, and account isolation.
- Email sign-up and email confirmation are enabled, with an 8-character minimum
  password. The Site URL and redirect allowlist match the production/local URLs
  documented below.
- Custom SMTP is enabled: Supabase sends authentication emails through Resend
  from `CFOP Trainer <noreply@auth.cfop.app>`. See
  [Email delivery](#email-delivery).
- On November 26, 2026 the project was paused for inactivity and resumed by
  hand. Since then Vercel Cron keeps it active; see
  [Keep the Free project from pausing](#keep-the-free-project-from-pausing).

Open the project in the
[Supabase dashboard](https://supabase.com/dashboard/project/lwlsbgcksljmonggtiex)
(Supabase Studio). From Vercel, the same project is reached through the
`cfop-trainer` resource under the team's **Storage** (Vercel's old direct link
to the resource no longer opens). Authentication configuration is documented below.

## Create Supabase through Vercel

Use the Vercel Marketplace integration for this app. It creates the Supabase
organization/project, handles billing through Vercel, and synchronizes connection
variables. A separate, directly billed Supabase project is not required.
See the [integration guide](https://supabase.com/docs/guides/integrations/vercel-marketplace).

1. Open the Vercel team that owns the app and select its **Storage** area, or open
   [Supabase in the Marketplace](https://vercel.com/marketplace/supabase).
2. Add the Supabase integration. For initial use, select the **Free** plan and
   the Tokyo region (`hnd1`). Review the plan shown before confirming creation.
3. Name the resource `cfop-trainer` and connect it to the Vercel project
   `gactocats-projects/cfop-trainer`, whose public domain is
   `https://cfop-trainer-ten.vercel.app`.
4. Select **Production** for the public app. Only include Development or Preview
   when those environments should share its database. A separate database is
   preferable for development data.
5. From the resource's integration page, open **Supabase Studio**. Use this
   dashboard for the SQL and Authentication steps below. Creating the resource
   does not create the app's tables or configure authentication redirect URLs.

The same resource can also be created with the Vercel CLI. The commands below
are an alternative to the dashboard steps; do not run them after creating a
resource there. The confirmed target is `gactocats-projects/cfop-trainer`:

```sh
npx vercel@latest link --yes --scope gactocats-projects --project cfop-trainer
npx vercel@latest integration add supabase --name cfop-trainer --plan free --metadata region=hnd1 --environment production --no-env-pull
```

For a new installation, Vercel may require the team's
[marketplace terms](https://vercel.com/gactocats-projects/~/integrations/accept-terms/supabase?source=cli)
to be accepted in the browser before provisioning can finish. This step is
already complete for `gactocats-projects`. An
`integration_terms_acceptance_required` response means no database was created;
complete the browser step and then retry the installation.

Keep the Data API enabled; this app uses it to access
`public.account_data` and `public.save_account_data`.

## Create the database table

Open **SQL Editor**, create a new query, paste the complete contents of
[the migration](../supabase/migrations/20260919000000_account_data.sql), and run
it once on the new project. This creates the table, access policy, and save
function together. Check that `public.account_data` appears in **Table Editor**.
An empty table is expected until an account completes its first-login choice.

If you later use the Supabase CLI, track this migration as already applied
before running `supabase db push` against the same project. Do not rerun it or
remove the existing table to resolve an “already exists” message.

## Configure email authentication

In **Authentication**, enable the Email provider and allow new user sign-ups.
Keep email confirmation enabled and set the minimum password length to at least
8 characters. Google and Apple are set up separately
([Google and Apple sign-in](auth/google-apple-setup.md)).

In **Authentication → URL Configuration**, enter the confirmed production
domain for `cfop-trainer`:

| Setting | Value |
| ------- | ----- |
| Site URL | `https://cfop.app` |
| Redirect URL | `https://cfop.app/account` |
| Legacy web redirect | `https://cfop-trainer-ten.vercel.app/account` |
| Redirect URL for local testing | `http://localhost:3000/account` |
| Redirect URL for iOS | `cfoptrainer://auth/callback` |

Add each redirect URL as a separate entry. If you use a different local port or
preview deployment, add its exact `/account` URL too. Keep the default
confirmation/reset email links using `{{ .ConfirmationURL }}`. The app passes
`/account` as the destination and opens the same account modal over the top
page for confirmation and password recovery. Normal sign-in opens from Account
in the settings on the top page (the header's back button leads there).

`/account` opens the dialog once. When the dialog closes, by hand, by itself
after a sign-in or by a link in it, the address becomes the top page's own in
the language shown (`/`, `/ja`), in place: the same history entry, no request,
nothing drawn again (`AppDialogs.tsx`). So a reload, a restored tab or going
away and back does not open it again. While it is open the address stays
`/account`, and a reload keeps the dialog: a password recovery, a new
account's start, a failed sign-in. Closed before the session is known, only
the path changes, as Supabase still has to read what follows the `#`. Page
views count both, `/account` and then the top page. The iOS app has no such
address and leaves it alone. The page's title is the top page's from the start
(`accountMetadata`), so the tab has the right name after that too.

A link in an email that has expired or was used comes back to `/account` with
`#error=…&error_code=otp_expired…`. The dialog then says so and what to do
(`account.linkFailed`); any other error there is a provider's sign-in this tab
no longer knows of (`account.providerFailed`). `takeLinkError` in
`lib/oauth.ts` reads it and clears it from the address, so a reload opens the
plain dialog and analytics never see it. The words go once someone signs in.

See [password authentication](https://supabase.com/docs/guides/auth/passwords)
and [redirect URL configuration](https://supabase.com/docs/guides/auth/redirect-urls).

## Email delivery

Confirmation and password-reset emails go out through the custom SMTP set in
Supabase Authentication's email settings, sent by Resend:

| Setting | Value |
| --- | --- |
| Host | `smtp.resend.com` |
| Port | `465` (TLS) |
| Sender email | `noreply@auth.cfop.app` |
| Sender name | `CFOP Trainer` |

The SMTP credentials (a Resend API key that can only send from
`auth.cfop.app`) are kept in Supabase only, never in the repository, the
browser or Vercel's public variables.

`cfop.app` uses Vercel DNS (`ns1.vercel-dns.com`, `ns2.vercel-dns.com`), where
Resend's records for the sending domain `auth.cfop.app` are set:

| Name | Records |
| --- | --- |
| `resend._domainkey.auth.cfop.app` | TXT: Resend's DKIM key |
| `send.auth.cfop.app` | TXT: SPF `v=spf1 include:amazonses.com ~all`; MX: `feedback-smtp.ap-northeast-1.amazonses.com` (Amazon SES, Tokyo), the return path |
| `_dmarc.auth.cfop.app` | TXT: DMARC `v=DMARC1; p=none;` |

Supabase allows 30 authentication emails per hour, and Resend's Free plan 100
a day. Keep email confirmation enabled. Without custom SMTP (a new project,
for example), Supabase's built-in sender only reaches the project's team
members at a very low rate. See
[Supabase's SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp) and
[Resend's Supabase setup](https://resend.com/docs/send-with-supabase-smtp);
[release preparation](release.md#email-delivery-configured-and-verified)
records how delivery was verified.

## Connect the local app

Open the project's **Connect** panel and copy its **Project URL** and
**Publishable key**. The key is also available under the project's API Keys
settings. Use the publishable key, not the secret/service-role key or database
password. See [API key types](https://supabase.com/docs/guides/getting-started/api-keys).

Create `.env.local` in the repository root using `.env.example` as a template.
If `.env.local` already exists, add these entries without replacing its other
values:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

Then start or restart the dev server:

```sh
npm ci
npm run dev
```

Open `http://localhost:3000/account`, create an account using your test email,
and open the confirmation link. Choose whether to import device data. Change a
setting and reload; confirm the setting is restored and no storage error appears.

## Verify Vercel connection and deploy

1. Open the connected Vercel project and its **Settings → Environment Variables**.
2. Confirm the integration created `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for **Production**. If an integration
   prefix changed their names, map the correct values to the exact names above.
   Keep other integration-generated credentials private; the app only needs
   these two public values. Do not overwrite unrelated variables.
3. Deploy the code containing the account feature. If it is already deployed,
   create a new deployment using **Redeploy**. Saving environment variables alone
   does not update an existing deployment.
4. Open the chosen project's production `/account` page and repeat the sign-up,
   confirmation, save/reload and password-reset checks. The Site URL and redirect
   allowlist in Supabase must match this project's actual public domain.

Both variables are compiled into the client bundle, so changes require a new
build. See [Vercel environment variables](https://vercel.com/docs/environment-variables).

## Troubleshooting setup

| Symptom | Check |
| ------- | ----- |
| Sign-in is unavailable | Both variables are set for the deployment's environment and it was rebuilt afterward. |
| Confirmation/reset email does not arrive | SMTP configuration, spam folder, recipient restrictions and sending limits. |
| Email link opens the wrong address | Site URL and the exact `/account` redirect URL match the app being tested. |
| Account data will not load or save | The migration ran successfully, the Data API is enabled, and the URL/key belong to the same project. |
| SQL says an object already exists | Check whether the migration was already applied; do not delete existing data. |

## Storage behavior

- Web guests use the existing versioned `localStorage` keys and can work offline.
  iOS guests use a native Preferences document with the same record formats.
  Browser guest data and iOS guest data are separate; sign in to share data.
- Signed-in accounts use a database document containing the same serialized
  formats. Settings (including language), algorithms, times, selected cases,
  and labels on cases are included. The client works on it in memory, sends
  changes in the background, and keeps a copy on the device
  ([The copy on the device](#the-copy-on-the-device)). The auth SDK persists
  session credentials to maintain sign-in. iOS stores session credentials and
  PKCE verifiers in the device Keychain.
- The first login offers import of all supported device data or a fresh start.
  Import is a single atomic write; it never deletes the guest data. Later
  logins load the server document and never automatically re-import guest data.
  Until it is chosen the app works on the device's data
  ([A new account](#a-new-account)).
- Signing out clears account memory, removes the copy and restores guest data.
  Account changes never get copied into guest storage, but for one press
  ([Deleted accounts](#changes-for-an-account-that-is-gone)). Another user, or
  a guest, remounts practice screens to discard timers, form drafts and
  previous-account component state; the same user's session coming back does not.
- Writes are serialized and use a revision check to prevent overwriting changes
  from another tab/device. On a conflict the server's version is loaded, merged
  ([How changes are merged](#how-changes-are-merged)) and saved, without a word.
  Saving shows nothing on screen. A failed save is retried by itself
  with the same write id (after 2 s, then longer, up to once a minute, and at
  once when back online or after the next change), so a lost response never
  commits twice. Data stays editable meanwhile. After three failed saves in a
  row the Account dialog (the page itself when nothing can be kept on the
  device) says the account is not saved yet, until a save succeeds. The browser's leave-page warning comes only when a change is
  neither on the server nor in the copy.
- Use **Reload server data** in the Account modal to pick up another device's
  changes; opening the app does so too. This version does not stream live
  updates between devices.
- Each document is limited to 8 MiB. A size-limit failure keeps failing, so it
  shows as not saved yet. Large histories may eventually need normalized,
  paginated tables.
- The service worker caches public pages and assets only (`docs/offline.md`); auth/account
  routes and API requests are excluded. Supabase requests bypass it entirely.

## A new account

An account without a row in `account_data` has not been started: whether to
bring this device's data in or to start fresh is still to be chosen
(`mode: 'choice'` in `lib/persistence.ts`). The account dialog asks, and may be
closed without an answer.

- **Nothing to bring in**: on a device with nothing of the person's own, both
  answers are the same, so the account is started without the question.
  `lib/device-own.ts` says what counts: anything but what the app writes by
  itself (untouched presets, default settings), and any solve or attempt. What
  cannot be read counts, and a start that could not be saved is asked about.
- **Until then the app works as signed out**: every page shows this device's
  data, and saves to it, solves too (`solveSource` in `lib/solve-store.ts`).
  Nothing goes to the server. A line atop every page (`AccountChoice`) says the
  choice is open and opens the dialog; it steps aside while timing. The user's
  id is noted on the device (`cfop:account-choice:v1`) while it is open, so the
  line has its place from the first paint.
- **Import** takes the device's data as it is when pressed, with what was done
  while undecided. What is done while that save is still on its way is added
  once it arrives. The device keeps its data whatever is chosen.
- **Started elsewhere meanwhile**, in another tab or on another device: looked
  for when the page is shown again, when the connection is back and when
  another tab writes the account's copy. The page then goes on with the
  account's data, never under a running timer. What was done here since stays
  on the device.
- **Opened again without an answer from the server** (offline): on with the
  device's data, by the note. An account with data and no copy here says
  instead that it could not be loaded.
- **Signing out**, or a session the server refuses, goes back to the device's
  data, which was on screen all along.

`scripts/verify-account-start-browser.mts` checks this in the browser.

## The copy on the device

A signed-in user's data is also kept on the device, so the app opens as theirs
at once and practice works without a connection, or with Supabase not
answering, whatever the age of the session. `lib/account-copy.ts` keeps it in
the IndexedDB database `cfop-account`, `lib/persistence.ts` decides about it.

- **What is in it**, per user id: their data, the server's version it began
  from (`base`, with its revision), and a save that was sent and not answered.
  Each key is a row, so a time saved writes one list. A practice's or a solve's
  moves are not in it (`docs/solve.md`, the outbox).
- **Opening.** `account-session.ts` reads which user's session the device has,
  before the session is checked or renewed, and shows their copy. Without a
  copy (the first run, storage cleared or blocked) the account waits for the
  server, and says so if there is no answer. When the session is good the
  revision is asked for, and the document only when it differs.
- **The server never waits for the device.** IndexedDB can answer late or never
  (WebKit, `lib/indexed-db.ts`), and a stuck page can hold the lock. Opening
  gives the copy 150 ms, whatever else asks for the server meanwhile, a save the
  lock half a second, once; then they go on.
  A copy that answers later is merged as another tab's would be. One that
  could not be read is not "no copy": it is read, and written, again after 2 s,
  then longer, up to once a minute, never over what waits in it. After 2 s
  without an answer the changes count as not kept (`kept`), and the page says
  to stay open while there is no connection either (`stuck`).
- **Never a guest by mistake.** Supabase reports "no session" also when one
  could not be renewed for lack of an answer. It removes the stored session
  only when the server refuses it, so one still stored is still theirs, and
  storage that cannot be read says nothing about who is signed in.
  Nothing is sent until it is renewed.
- **Only Auth ends a session.** Supabase's client also removes the stored
  session when a renewal is answered "too many requests" (429), or refused by a
  gateway on the way. `lib/session-renewal.ts` lets it see a refusal only when
  Auth names one of its reasons for a session that is over; the rest it takes
  for a server's trouble. The session stays, and is tried again, at most every
  ten seconds and then after a minute.
- **A good token refused.** On the first requests after a quiet time PostgREST
  now and then answers 401, `PGRST303`, to a token just renewed, while others
  with the same token pass in the same second. Most likely it is
  [a known bug of its older releases](https://supabase.com/kb/troubleshooting/postgrest-error-pgrst303-jwt-issued-at-future-dc3630)
  ("JWT issued at future"), fixed in 14.18. Such an answer is a failure like
  any other, never the end of a session: the document, saves, the lists of
  solves and the question whether the account is a developer's are each tried
  again by themselves, after 2 s, then longer, up to once a minute.
  The server's own questions (`askDatabase` in `lib/dev-mode/developer-check.ts`,
  for the reports and the notes' webhook) are asked once more after a second.
- **Online or not.** The browser's word is not the last: a page put aside can
  miss that the connection is back, and a browser can say there is none where
  there is one. While it says so, and only then, Supabase is asked as the page
  opens, is shown again or is used (`lookAgain` in `account-session.ts`). Any
  answer means there is a connection, and what waits is sent. The sign-in form
  can be sent all the while: without an answer it says so.
- **No restart.** The session coming back, a load and a merge keep the page as
  it is. On the practice, solve and drill pages what came from elsewhere is
  merged and sent but shown only once the page is left (`holdAccountChanges`).
- **Tabs.** Every write has an id, and the copy names those it grew from
  (`marks`). It is written only over the version last read, else the two are
  merged, from what both had: a write that one of them grew from. Tabs tell
  each other of a write, and one sends at a time (Web Locks). A tab on a version without the copy goes on as it did: the
  server's revision keeps the two apart, and what it saves is merged.
- **Leaving.** Signing out, a session the server refuses, account deletion and
  developer mode's reset remove the copy. Changes the server does not have stay
  under the user's id, without the rest of their data (`left`), are never
  shown, and are sent at that user's next sign-in. Deletion and the reset
  leave nothing. Without a connection Supabase tells no other tab of a
  sign-out: they see the session gone from storage, or the copy removed, and
  end too, writing nothing back. The copy is removed only as it was read: what
  another tab kept since is looked at again. Where storage is silent the
  changes stay in the page, which warns before closing, and are tried for about
  two minutes.
- **Bad storage.** Full or blocked: the app works from memory as it did before
  there was a copy, view-only offline. A copy that cannot be brought up to date
  is removed once the server has everything, else it would bring back what was
  deleted since. A copy with a row missing or cut short is
  not shown. One of a later format (`FORMAT`) is left alone, and the account
  loads from the server.

### How changes are merged

`lib/account-merge.ts` compares three versions: the server's as this device
last knew it, this device's, and the server's now. It is pure, and the same for
two devices and for two tabs. A record is a time, an algorithm or a saved
selection.

| What happened | Outcome |
| --- | --- |
| Changed on one side only | That change |
| Times or algorithms added on both | All of them |
| Deleted on one side, untouched on the other | Deleted |
| An algorithm deleted on one side, with new times or edited on the other | It stays, unstarred, with only the new work |
| The same algorithm added on both | One, with all times |
| An algorithm's moves edited differently on both | Both stay |
| A case's star moved on one side | That star |
| A case's star moved on both | The one put later |
| A setting, the language or a list's chosen cases changed on one side | That value |
| The same one changed on both | The later change |
| Different settings changed on both | Both |
| A case given a label on one side, or it taken off | That, whatever the other side did with the label's other cases |
| Learning given on one side, Learned on the other | Both |
| A label of the same name made on both | Both, one named "(2)"; one if they have the same cases |
| A label renamed differently on both | Both stay |
| A label's colour or icon changed on both | The server's |
| A label deleted on one side, its name or cases changed on the other | It stays |
| Sent without an answer, and all of it is there | It arrived: not taken for a new change |
| Sent without an answer, and some of it is not there | It may never have arrived: what is missing is added |
| Refused by the server | It never arrived, whatever the server has of the same |

The time of a settings change is kept beside the settings
(`at`, in `pll-app:practice-settings:v1`). A change from a version of the app
without it counts as made when the server saved it; a setting that has the
same value as before was not changed by it, note or not. Preset algorithms have
the same id on every device.

What the server has is taken to the letter when nothing changed here, so
loading a document never saves it. A loaded version older than one reached
since it was asked for is dropped, and an answer to an old save never takes the
account back. One older than what was known when it was asked for was put back
by hand ([Restoring a row by hand](#restoring-a-row-by-hand)): the account goes
on from it, with everything this device has. So does one whose row was deleted
while the account is there. No row where the browser holds another user's
session by then is a failed load, not an empty account.

Some cases have no good answer:

- Deleted here, practised there: the new times are kept, so the algorithm comes
  back with them.
- Chosen cases are taken as a whole, not mixed: the later choice wins.
- A star is later by its algorithm's last change, which a new time also is.
- "Later" is by the devices' own clocks; one set wrong wins or loses wrongly.
- A deleted record can come back, never a recorded one get lost, where nobody
  can tell any more that it had been sent: a save arrived without its answer
  and another device changed something of it before this one was back; or a
  page closed while its copy could not be written, and the old copy still says
  that the record waits. Knowing better needs the id of the server's last
  write, which clients may not read.
- Changes that wait when the device can keep nothing are only in the page.
  Closing it warns, and signing out asks first.
- Only the changes wait after signing out (`onlyChanges`), so a star moved on
  both sides can end on another algorithm of its case than the whole document
  would have given (9 of 15,000 random pairs). Times and algorithms do not
  differ.

### Changes for an account that is gone

An account deleted elsewhere can no longer be signed in to, so what waits is
asked about once (`lib/account-waiting.ts`): **Keep on this device** merges the
changes, and only them, into the guest's data; **Delete changes** drops them.
The server says an account is gone only to a session that has not ended, or by
the same address signing in as someone new. A session it refuses may be a
deleted account's or not, so then the dialog asks to sign in, with **I deleted
the account** beside it.

### Going back to the version before

The website can go back to a version without the copy, and forward again. There
is no database change to undo, and the accounts stay apart. But it is safe for
a short time only:

- What waits offline is out of sight: neither shown nor sent until a version
  with the copy runs again on that device, and never sent if none does.
- Signing out on the version before leaves the copy on the device, unread. The
  next version with the copy keeps only what waits, and shows it to nobody else.
- A record deleted on the version before can come back after going forward, if
  the save that recorded it had arrived without its answer.
- The iOS app carries its own files and does not change with the website.

### Restoring a row by hand

A row of `account_data` put back from a backup must get a revision **above the
last one it had**, and no write id:

```sql
update public.account_data
set data = '<the backup''s data>'::jsonb, revision = revision + 1, last_write_id = null, updated_at = now()
where user_id = '<user id>';
```

For a row that is gone, insert it with a revision no device can have reached
(1000000, say). Every device then takes the row as it is: what the backup lacks
goes from the devices too, but for changes that were never sent, which are
added.

Never put the old revision back with the old data. The app copes with one
device: it goes on from the row and puts back everything it still has. But the
server counts up again from there, to numbers another device has different data
for. It cannot tell that device's save from a good one, so what was saved in
between can be lost without a conflict. The same goes for deleting a row by
hand while the account is there.

## Verification

Run the persistence regression scripts with Node 24:

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-account-storage.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-practice-settings.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-account-merge.mts [runs] [seed]
node --import ./scripts/register-src-alias.mjs scripts/verify-account-copy.mts [runs] [seed] [part]
```

`verify-account-merge.mts` checks each rule above and random histories of two
devices, whose changes are sent in any order. `verify-account-copy.mts` runs the
app's own `persistence.ts` as several tabs and devices over a store and a server
in memory: closed at every step of a save, full and blocked storage, a later
version's copy, someone else signing in, a deleted account, answers that come
late, out of order or never, a row put back by hand, and random histories. A failure prints its seed;
for a long run, give `allAtRandom` as the part, a few hundred runs at a time, as
every tab stays in memory. In a browser, for the website and for the
iOS app's web files, with a stand-in Supabase:

```sh
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake
npm run build && npm start -- -p 3100
node scripts/verify-offline-account.mts http://localhost:3100   # Chromium, then WebKit; ENGINE=webkit for that alone
npm run build:ios:web
node scripts/verify-offline-account.mts out
```

Before enabling production sign-in, verify with a configured test project:

- Create and confirm an email account, sign in, and reset its password.
- Import guest data, edit settings and record times; reload and use a second
  device to verify persistence. Confirm the guest keys remain unchanged.
- With two accounts, check that each can only read its own row and cannot write
  directly to the table. Passing another expected user id to the save function
  must be rejected, including during an account switch.
- Edit from two tabs and two devices to verify both changes are kept, and
  interrupt a save to verify it is retried by itself. Sign out and confirm
  guest data returns.
- Test guest and account practice offline, closing the app before the
  connection is back, including the full-screen trainer. Confirm private data never appears in Cache Storage.

Password managers (1Password, Bitwarden, Chrome's own, iCloud Keychain) fill
the account dialog's fields. Each mode (sign in, create account, reset, a new
password) is a `<form>` of its own with `name`, `id` and `autocomplete`
(`username`, `current-password`, `new-password`; a hidden `username` beside a
new password). The fields are uncontrolled and read on submit, so a value
filled without a typing event is the one sent. The dialog is an `AppModal`
with `inPage`: shown with `show()`, not `showModal()`, because a modal
dialog's top layer covers a manager's fill menu and makes it inert. Check it
against a build with a stand-in Supabase:

```sh
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
npm start -- -p 3100
node scripts/verify-account-autofill.mts
```

References: [password authentication](https://supabase.com/docs/guides/auth/passwords),
[custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp),
[row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Solves table (not applied yet)

Timed solves from a scramble (`/solve/cfop`, `/solve/cross`, `/solve/f2l`, `/solve/ll`) are kept per row in
`public.solves`, outside `account_data`, so older app versions are not
affected. Until this migration runs, signed-in users keep their solves on the
device, as before (the app treats a missing table as "not ready").

To apply it, open **SQL Editor** in Supabase Studio for `cfop-trainer`, paste
the whole of
[the migration](../supabase/migrations/20261126000000_solves.sql) and run it
once. It only adds the table, its read policy, an index and the functions
`save_solves` and `delete_solves`; it does not touch `account_data` or
`save_account_data`. Check that `public.solves` appears in **Table Editor**.
PostgREST normally picks up the new table at once; if the app still keeps
solves on the device after a reload, run `notify pgrst, 'reload schema';`.

After it runs, signed-in users see their account's solves, are offered to add
the device's solves (`docs/solve.md`), and every change is saved to the account. Older app
versions behave as before.

To undo it (this deletes the solves kept in accounts; devices keep their own):

```sql
drop function public.delete_solves(uuid[], uuid);
drop function public.save_solves(jsonb, uuid);
drop table public.solves;
```

The app then goes back to keeping signed-in users' solves on the device.
Changes waiting in a device's outbox stay there until the table exists again.

## Shared links tables

`share_links` and its helper table keep short share links, tied to no
account: deleting an account leaves them. See
[Short share links](share-links.md).

## Backup

Supabase's Free plan keeps no backup. Once a day a workflow in the private
repository `cfop-reports` copies the database (accounts and every table of
`public`, without sign-in sessions), checks the copy by restoring it, encrypts
it, and keeps it there for 30 days. How it works and how to restore, all of it
or one account, is in that repository (`backup/README.md`,
`backup/RESTORE.md`). Before putting back a row of `account_data`, read
[Restoring a row by hand](#restoring-a-row-by-hand).

The privacy policy states what is in it, the 30 days and that GitHub keeps it
(`privacy.retention.body`, `privacy.providers.body`): change them together. What
was deleted on purpose must not come back with a restore.

A new table in `public` is included by itself. One that holds something new
about people needs a word in the policy.

## Developer notes tables

Developer mode keeps its notes in `public.dev_notes`, and who is a developer
in `public.dev_users`, from
[`20261128000000_dev_notes.sql`](../supabase/migrations/20261128000000_dev_notes.sql).
Without it, nobody sees developer mode and nothing else changes. Replies to
the notes (written by the developers' bot) are in `public.dev_note_replies`,
from [`20261129000000_dev_note_replies.sql`](../supabase/migrations/20261129000000_dev_note_replies.sql),
not applied yet. How to apply them, register a developer or a reply token and
undo them is in [developer mode](dev-mode.md#database) and its
[replies](dev-mode.md#replies-in-the-database-not-applied-yet).

## Keep the Free project from pausing

Supabase pauses a Free plan project that shows low database activity over
7 days; a few requests to the database each day are enough to keep it
running ([free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)).
Supabase emails a warning about a week before pausing and again once paused.
While paused, sign-in and account saves fail; guest mode keeps working.

To keep it active without real users, Vercel Cron calls
`/api/supabase-keepalive` on the production deployment three times a day, at
00:00, 08:00 and 16:00 UTC (09:00, 17:00 and 01:00 in Japan). On the Hobby
plan each run may start anywhere within that hour. The jobs are in
[`vercel.json`](../vercel.json) and the route is
[`src/app/api/supabase-keepalive/route.web.ts`](../src/app/api/supabase-keepalive/route.web.ts).

Each call sends one read with the public key,
`GET /rest/v1/account_data?select=user_id&limit=1`. The anonymous role may not
read that table, so Postgres answers "permission denied" (`42501`). That answer
comes from the database itself, so every call is a request the database
handles; the route treats it, or a `200`, as success. The
route changes nothing, returns no data and needs no secret: it is the request
any visitor's browser can already send. It is a web-only route, left out of the
iOS static export.

To check by hand, open <https://cfop.app/api/supabase-keepalive>:

| Response | Meaning |
| -------- | ------- |
| `200 {"ok":true}` | The database answered. |
| `503 {"ok":false,"status":<HTTP status>,"reason":...}` | Supabase answered, but not from the database; the project may be paused or restoring. |
| `503 {"ok":false,"status":null,"reason":"TimeoutError"}` | No answer within 15 seconds. |
| `503 {"ok":false,"status":null,"reason":"not configured"}` | The deployment has no Supabase variables. |

The jobs and their logs are in the Vercel project: open **Schedules** in the
sidebar, then the **Cron Jobs** tab; each job has **View Logs**. Vercel does not
retry a failed run; the next one comes about 8 hours later. Removing the
`crons` entries from `vercel.json` and deploying stops the runs.

If the project is paused anyway (for example, the runs failed for a week):

1. Open the [Supabase dashboard for `cfop-trainer`](https://supabase.com/dashboard/project/lwlsbgcksljmonggtiex).
2. Select **Resume project** and confirm. Restoring takes a few minutes; data
   and settings come back as they were. A paused project can be restored for up
   to a year.
3. Open <https://cfop.app/api/supabase-keepalive> and wait for `{"ok":true}`,
   then sign in at <https://cfop.app/account> to confirm.

Paid Supabase plans are not paused for inactivity.

## Account deletion

`delete-account` runs as a Supabase Edge Function so both static iOS builds and
the website can use it. Deploy with the authenticated Supabase CLI:

```sh
npx supabase@latest functions deploy delete-account --project-ref lwlsbgcksljmonggtiex --use-api
```

`supabase/config.toml` configures only this function; do not push it as a full
remote Auth configuration. Gateway JWT verification is disabled because the
handler validates the bearer token using Auth's user endpoint, supporting
asymmetric keys and rejecting deleted users. It rechecks the current password
(an account without one, signed in with Google or Apple, must have signed in
within the last 10 minutes; an Apple account's Apple tokens are revoked first,
with the `APPLE_*` function secrets),
never accepts a target user ID, and hard-deletes the authenticated user through
the server-only admin API. The database foreign key cascades account_data.
The service-role key is supplied by the Edge Function environment, never clients.
CORS allows the production web origin, local port 3000 and the native iOS origin.
Add explicit origins if the production domain changes.

`/delete-account` (`components/DeleteAccountPage.tsx`, `deleteAccount.*`) tells
people how to delete an account, with and without the app, what is deleted and
what stays for how long. Google Play asks for its address. It is in every
language and in the sitemap, and only the support page and the policy link to
it. A change of what deletion removes, or of what stays (`privacy.retention.body`),
changes this page too. Someone who cannot sign in is told to write from the
account's address: such an account is deleted by hand in Supabase
(**Authentication** → **Users**), which takes its data with it as above. Apple is
not asked to withdraw the app's access then: tell someone who signed in with Apple
to remove CFOP Trainer in Apple's own settings (Sign in with Apple).

Run `node --import ./scripts/register-src-alias.mjs scripts/verify-account-deletion.mts`
for local authentication, isolation, CORS and failure-path checks, and for the
names of the buttons in the support page's and `/delete-account`'s words. Live verification uses disposable confirmed test
accounts without sending email; never run deletion checks against real users.

See [release preparation](release.md) for the remaining distribution steps.
