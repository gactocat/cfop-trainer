// Run with Node 24 and an emulator running, by android.yml:
// node --import ./scripts/register-src-alias.mjs scripts/android-sign-in-check.mts <the app built with accounts> <folder for the pictures>
//
// Signing in as Android itself does it (docs/android.md, Signing in), with this
// script as Supabase (fakes/supabase.mts; the app reaches it by `adb reverse`):
// the links of the emails opened by the system, through Chrome where the device
// has it, with the app there, ended, and opened from the recent apps; the
// session in the Keystore over a restart; Google's sheet on a device without
// Google Play services and on one without a Google account. The same screens
// with every answer Google can give are in verify-app-sign-in.mts. A picture
// beside each part. Fails at the end when any check did.
import { setTimeout as sleep } from 'node:timers/promises';
import { APP, adb, api, attach, check, evaluate, findView, finish, front, logcat, note, open, part, press, restart, screen, shell, shot, stop, tap, until } from './android-device.mts';
import { FakeSupabase } from './fakes/supabase.mts';

const [APK] = process.argv.slice(2);
const PORT = 54321;
const server = new FakeSupabase(`http://127.0.0.1:${PORT}`);
server.googleClients = ['web.apps.googleusercontent.com'];
await server.serve(PORT);

const PANEL = '[data-ui="AccountPanel"]';
const EMAIL = '#account-email';
const PASSWORD = '#account-password';
const AGAIN = '#account-confirm-password';
const NEW = 'new@example.test';
const PLL = 'pll-app:algorithms:v1';
/** A guest's own algorithm with a time, so the device has something to take along. */
const OWN = JSON.stringify([{ id: 'own', pllId: 'T', auf: 'U0', algorithm: "R U R' U' R' F R2 U' R' U' R U R' F' U2", isStarred: true, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', v: 2, times: [{ id: 't1', seconds: 1.22, recordedAt: '2026-12-02T00:00:00Z' }] }]);

const panel = async () => (await evaluate<string>(`document.querySelector('${PANEL}')?.innerText`)) ?? '';
const says = (words: string, ms?: number) => until(`document.querySelector('${PANEL}')?.innerText.includes(${JSON.stringify(words)})`, ms);
const gone = () => until(`!document.querySelector('${PANEL}')`);
/** Presses the panel's button of this name. */
async function button(name: string) {
  const found = `[...document.querySelectorAll('${PANEL} button, ${PANEL} a')].find((one) => one.innerText.trim().startsWith(${JSON.stringify(name)}) && !one.disabled)`;
  await until(found);
  await evaluate(`(() => { document.querySelector('[data-check="press"]')?.removeAttribute('data-check'); ${found}?.setAttribute('data-check', 'press'); })()`);
  await tap('[data-check="press"]');
  await sleep(700);
}
/** Types into a field as the keyboard does. */
async function type(field: string, words: string) {
  await until(`document.querySelector('${field}')`);
  await tap(field); await sleep(900);
  shell(`input text '${words}'`); await sleep(500);
  const typed = await evaluate<string>(`document.querySelector('${field}').value`);
  if (typed !== words) check(`${field} takes what is typed`, false, typed);
}
const submit = async () => { await evaluate(`document.activeElement?.blur()`); await sleep(900); await evaluate(`[...document.querySelectorAll('${PANEL} form button[type="submit"], ${PANEL} form button:not([type])')].at(-1).setAttribute('data-check', 'submit')`); await tap('[data-check="submit"]'); await sleep(900); };
const come = async (what: string, done: () => unknown, ms = 15_000) => {
  let ok = false;
  for (const end = Date.now() + ms; Date.now() < end && !(ok = !!await done()); await sleep(200));
  check(what, ok);
};
async function account() {
  await evaluate(`location.assign('/account/')`); await sleep(1500);
  await until(`document.querySelector('${PANEL} form, ${PANEL} button')`, 25_000);
}
/** The app's file with the session: the names of what it keeps stand in it, the rest is not to be read. */
const kept = () => shell(`run-as ${APP} cat shared_prefs/cfop-session.xml`);
const asked = (what: string) => server.asked.filter((line) => line.includes(what)).length;

const PLAY = shell('dumpsys package com.google.android.gms').match(/versionName=\S+/)?.[0];
/** Ends the app behind the home screen as the system does for want of memory, which it lets happen only once the app is at rest. */
async function ended() {
  for (let tries = 0; tries < 10; tries++) { shell(`am kill ${APP}`); await sleep(1000); if (!/^\d+$/.test(shell(`pidof ${APP}`))) return true; }
  return false;
}
const chrome = api > 29 && shell('pm path com.android.chrome').startsWith('package:');
/**
 * Opens an email's link as the mail app does: in the browser, which our server
 * sends on to the app. Without one, the address it would send it to.
 */
async function openLink(link = server.mails.at(-1)!.link) {
  if (chrome) {
    shell(`am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -p com.android.chrome -d '${link}'`);
    for (const end = Date.now() + 40_000; Date.now() < end && front() !== APP; await sleep(700)) {
      const ask = screen().buttons.find(({ text }) => /^(Continue|Open|Allow|Accept & continue|Use without an account|No thanks|Got it)$/i.test(text));
      if (ask) { note('the browser asks', ask.text); shot('browser-asks'); shell(`input tap ${ask.at[0]} ${ask.at[1]}`); }
    }
    if (front() !== APP) { shot('still-in-the-browser'); note('still in the browser', screen().text.slice(0, 500)); }
    return;
  }
  const { headers } = await server.answer({ method: 'GET', url: link, headers: {}, body: '' });
  note('opened', shell(`am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '${headers.location}'`).match(/Status: \w+/)?.[0]);
}

if (api < 30) { try { adb('root'); } catch { /* it is already */ } await sleep(2000); adb('wait-for-device'); }
shell('settings put system screen_off_timeout 1800000');
if (chrome) {
  // Chrome's own first questions are not ours.
  shell(`echo 'chrome --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line`);
  shell('am set-debug-app --persistent com.android.chrome');
}
note('Android', `API ${api}, Chrome ${chrome ? shell('dumpsys package com.android.chrome').match(/versionName=\S+/)?.[0] : 'not used'}, Play services ${PLAY ?? 'none'}`);
note('install', adb('install', '-r', APK).trim());
adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);

await part('the form', async () => {
  await open('first start');
  await until(`document.querySelector('main')?.innerText.trim()`, 25_000);
  await sleep(1500);
  // Put into its file with the app ended, or what the app saves by itself could come after it.
  stop(); await sleep(500);
  const value = JSON.stringify({ [PLL]: OWN }).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const file = Buffer.from(`<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map><string name="cfop:guest:v1">${value}</string></map>\n`).toString('base64');
  // An app ended in the middle of saving leaves a .bak, which Android takes back over the file at the next start.
  const put = shell(`echo ${file} | run-as ${APP} sh -c 'cd shared_prefs && ls && rm -f CapacitorStorage.xml.bak && base64 -d > CapacitorStorage.xml && grep -c 1.22 CapacitorStorage.xml'`);
  note('before it, and how many lines of the new file have it', put);
  await restart('with something of its own');
  const own = await evaluate<{ value: string | null }>(`Capacitor.nativePromise('Preferences', 'get', { key: 'cfop:guest:v1' })`);
  check('the device has something of its own', own?.value?.includes('1.22'), own?.value?.slice(0, 200) ?? `nothing: ${JSON.stringify(own) ?? 'the page did not answer'}`);
  await account();
  findView();
  shot('form');
  const offered = await evaluate<string>(`[...document.querySelectorAll('${PANEL} [data-provider]')].map((one) => one.dataset.provider).join()`);
  check('Google is offered, Apple is not', offered === 'google', offered);
  check('and Apple\'s accounts are told what to do', (await panel()).includes('Did you make your account with Apple?'));
});

await part('Google\'s sheet', async () => {
  await tap(`${PANEL} [data-provider="google"]`);
  const unavailable = 'Google’s sign-in needs Google Play services';
  const none = 'This device has no Google account that can be used';
  const closed = 'Google’s sign-in was closed';
  if (PLAY) {
    // What Google shows for want of an account is Google's: a sheet or a page of its own to add one, or nothing.
    for (const end = Date.now() + 20_000; Date.now() < end && front() === APP && !/Google’s sign-in|no Google account/.test(await panel()); await sleep(700));
    await sleep(6000);
    shot('google');
    note('in front', [front(), screen().text.slice(0, 500)]);
    // Back closes what is Google's, and no more than that.
    for (let tries = 0; tries < 5 && front() !== APP; tries++) await press(2500);
    await until(`/Google’s sign-in|no Google account/.test(document.querySelector('${PANEL}')?.innerText)`);
    const told = await panel();
    const words = [none, closed, unavailable].filter((one) => told.includes(one));
    note('told', words);
    note('Google said', logcat().split('\n').filter((line) => line.includes('Google\'s sign-in')));
    check('without a Google account it says what happened', words.length === 1 && words[0] !== unavailable, told.slice(0, 600));
  } else {
    check('without Google Play services it says so', await says(unavailable), (await panel()).slice(0, 600));
  }
  shot('google-told');
  check('and nothing was asked of the server', asked('id_token') === 0);
  check('the email\'s form is there still', await evaluate(`!!document.querySelector('${EMAIL}') && !document.querySelector('${EMAIL}').disabled`));
});

await part('signed up by email', async () => {
  await button('Create account');
  await type(EMAIL, NEW); await type(PASSWORD, 'longenough');
  shot('keyboard');
  await type(AGAIN, 'longenough');
  await submit();
  check('it says to open the link', await says('Confirm your email address'), (await panel()).slice(0, 400));
  shot('confirm');
  check('one email is sent', server.mails.length === 1, server.mails.length);
  await openLink();
  check('the link opens the app', front() === APP, front());
  check('which asks about this device\'s data', await says('Import'));
  shot('import');
  await button('Import');
  await come('the device\'s data is in the account', () => (server.find(NEW)?.row?.data[PLL] ?? '').includes('1.22'));
  await gone();
});

await part('the session over a restart', async () => {
  check('the session is kept, unreadable', /auth-token/.test(kept()) && !/access_token|eyJ/.test(kept()), kept().slice(0, 200));
  const before = asked('?password') + asked('?pkce');
  await restart('restarted, signed in');
  await account();
  check('still signed in', await says(NEW), (await panel()).slice(0, 300));
  check('without signing in again', asked('?password') + asked('?pkce') === before);
  shot('signed-in');
  await button('Sign out');
  check('signed out: the form again', await until(`document.querySelector('${EMAIL}')`));
  check('and no session is left', !/auth-token"/.test(kept()), kept().slice(0, 300));
});

await part('a new password, the app ended before the link', async () => {
  await account();
  await button('Reset password');
  await type(EMAIL, NEW); await submit();
  check('it says an email will come', await says('a password reset link will arrive'), (await panel()).slice(0, 300));
  shell('input keyevent KEYCODE_HOME'); await sleep(1500);
  check('the app is ended by the system', await ended());
  await openLink(); await sleep(1500);
  await attach();
  check('the link starts the app', front() === APP, front());
  check('which asks for the new password', await until(`document.querySelector('${AGAIN}')`, 25_000), (await panel()).slice(0, 300));
  shot('new-password');
  await type(PASSWORD, 'anewpassword'); await type(AGAIN, 'anewpassword'); await submit();
  await come('the password is changed', () => server.find(NEW)?.password === 'anewpassword');
  shot('new-password-set');

  // The task began with the link: from the recent apps Android starts the app with it again.
  shell('input keyevent KEYCODE_HOME'); await sleep(1500);
  check('ended once more', await ended());
  const codes = asked('?pkce');
  shell('input keyevent KEYCODE_APP_SWITCH'); await sleep(2500);
  shot('recent-apps');
  const [width, height] = (shell('wm size').match(/\d+/g) ?? []).map(Number);
  shell(`input tap ${Math.round(width / 2)} ${Math.round(height * 0.45)}`); await sleep(3000);
  check('opened from the recent apps', front() === APP, front());
  await attach();
  await until(`document.querySelector('main')?.innerText.trim()`, 25_000); await sleep(2500);
  shot('from-the-recent-apps');
  check('it does not take the used link for a new one', !(await panel()).includes('could not sign you in') && asked('?pkce') === codes, [(await panel()).slice(0, 200), asked('?pkce') - codes]);
  await account();
  check('and is signed in still', await says(NEW), (await panel()).slice(0, 300));
});

await part('a link used before', async () => {
  await openLink();
  check('the app says the link is of no use', await says('The email link could not sign you in'), (await panel()).slice(0, 300));
  shot('used-link');
  check('and the account stays signed in', /auth-token/.test(kept()));
});

await part('the account deleted', async () => {
  await account();
  await says(NEW);
  await button('Delete account');
  await type('#account-delete-password', 'anewpassword');
  shot('delete');
  await submit();
  await come('it is gone from the server', () => !server.find(NEW));
  check('and the form is there again', await until(`document.querySelector('${EMAIL}')`), (await panel()).slice(0, 300));
  check('with no session left', !/auth-token"/.test(kept()), kept().slice(0, 300));
  shot('deleted');
});
note('asked of the server', [...new Set(server.asked)]);
finish();
