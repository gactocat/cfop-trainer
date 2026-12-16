// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   node scripts/verify-account-autofill.mts [base URL] [--shots <dir>]
//
// The account dialog's sign-in, sign-up and reset forms as a password
// manager reads and fills them. Each mode is a <form> of its own with named
// fields and the autocomplete a manager looks for (username,
// current-password, new-password). The dialog is not in the top layer, so
// an element a manager adds to the page (its fill menu) is drawn over it
// and takes a click, and the page behind is inert. Values set as autofill
// sets them, with input / change events and without any, are the ones sent
// to Supabase (answered here: nothing reaches a real one), and a sign-in
// that succeeds closes the dialog (with the form), the sign of a login to save.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const EMAIL = 'autofill-check@example.com';
const PASSWORD = 'not-a-real-password-1';

const browser = await chromium.launch();
const sent: { path: string; body: Record<string, unknown> }[] = [];

async function open(page: Page) {
  await page.route(`${SUPABASE}/**`, async (route) => {
    const url = new URL(route.request().url());
    const body = route.request().postDataJSON?.() ?? {};
    if (route.request().method() === 'POST') sent.push({ path: url.pathname + url.search, body });
    if (url.pathname === '/auth/v1/token' && body.password === PASSWORD) {
      const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: body.email, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [{ provider: 'email' }], created_at: new Date().toISOString() };
      return route.fulfill({ json: { access_token: 'x.e30.x', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user } });
    }
    if (url.pathname === '/auth/v1/token') return route.fulfill({ status: 400, json: { code: 'invalid_credentials', msg: 'Invalid login credentials' } });
    if (url.pathname === '/auth/v1/recover') return route.fulfill({ json: {} });
    if (url.pathname === '/auth/v1/signup') return route.fulfill({ json: { id: USER_ID, email: body.email, identities: [{ provider: 'email' }] } });
    if (url.pathname.startsWith('/rest/v1/rpc/')) return route.fulfill({ json: null });
    if (url.pathname.startsWith('/rest/v1/')) return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  await page.goto(`${BASE}/account`);
  await page.locator('dialog[data-ui="AppModal"] form').first().waitFor();
}

const dialog = (page: Page) => page.locator('dialog[data-ui="AppModal"]');
const textAction = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true });
type Field = { tag: string; type: string; name: string; id: string; autocomplete: string; hidden: boolean; readOnly: boolean; inForm: boolean };
const fields = (page: Page) => dialog(page).locator('form').first().evaluate((form) => ({
  id: form.id,
  fields: Array.from(form.querySelectorAll('input')).map((input): Field => ({
    tag: input.tagName, type: input.type, name: input.name, id: input.id, autocomplete: input.getAttribute('autocomplete') ?? '',
    hidden: input.hidden, readOnly: input.readOnly, inForm: input.form === form,
  })),
  ignored: !!form.querySelector('[data-1p-ignore],[data-lpignore],[autocomplete="off"]'),
}));
// As autofill does: the value set on the element, with or without the
// events a manager dispatches after it.
async function fill(page: Page, name: string, value: string, events: boolean) {
  await dialog(page).locator(`form input[name="${name}"]:not([hidden])`).evaluate((input: HTMLInputElement, [value, events]) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    if (events) { input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }
  }, [value, events] as const);
}

// --- The form as a manager reads it, in each mode
{
  const page = await browser.newPage();
  await open(page);
  const modal = await dialog(page).evaluate((d) => d.matches(':modal'));
  assert.equal(modal, false, 'the account dialog is not in the top layer');
  const signIn = await fields(page);
  assert.equal(signIn.id, 'account-signIn');
  assert.equal(signIn.ignored, false);
  assert.deepEqual(signIn.fields.map((f) => [f.type, f.name, f.id, f.autocomplete]), [
    ['email', 'email', 'account-email', 'username'], ['password', 'password', 'account-password', 'current-password'],
  ]);
  await textAction(page, 'Create account').click();
  const signUp = await fields(page);
  assert.equal(signUp.id, 'account-signUp');
  assert.deepEqual(signUp.fields.map((f) => [f.type, f.name, f.autocomplete]), [
    ['email', 'email', 'username'], ['password', 'password', 'new-password'], ['password', 'confirm-password', 'new-password'],
  ]);
  await textAction(page, 'Reset password').click();
  const reset = await fields(page);
  assert.equal(reset.id, 'account-reset');
  assert.deepEqual(reset.fields.map((f) => [f.type, f.name, f.autocomplete]), [['email', 'email', 'username']]);
  await page.close();
}

// --- A manager's menu, added to the page, is drawn over the dialog and takes a click
{
  const page = await browser.newPage();
  await open(page);
  const hit = await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('dialog form input[name="email"]')!;
    const box = input.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.id = 'manager-menu';
    Object.assign(menu.style, { position: 'fixed', left: `${box.left}px`, top: `${box.bottom}px`, width: `${box.width}px`, height: '80px', zIndex: '2147483647', background: 'red' });
    let clicked = false;
    menu.addEventListener('click', () => { clicked = true; });
    document.body.append(menu);
    const x = box.left + box.width / 2, y = box.bottom + 40;
    const top = document.elementFromPoint(x, y);
    menu.click();
    return { top: top?.id ?? top?.tagName, clicked, inert: menu.closest('[inert]') !== null, pageInert: document.querySelector('header')?.closest('[inert]') !== null };
  });
  assert.equal(hit.top, 'manager-menu', 'the menu is on top');
  assert.equal(hit.inert, false, 'the menu is not inert');
  assert.equal(hit.pageInert, true, 'the page behind the dialog is inert');
  // A real click on it reaches it and leaves the dialog open.
  await page.mouse.click(...await page.locator('#manager-menu').evaluate((m) => { const b = m.getBoundingClientRect(); return [b.left + 10, b.top + 10] as [number, number]; }));
  assert.equal(await dialog(page).isVisible(), true, 'a click on the menu leaves the dialog open');
  // Escape still closes the dialog, and the page is usable again.
  await page.evaluate(() => document.getElementById('manager-menu')?.remove());
  await page.keyboard.press('Escape');
  await dialog(page).waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.querySelectorAll('[inert]').length), 0, 'nothing left inert');
  await page.close();
}

// --- Filled values reach the sign-in, with and without events
for (const events of [true, false]) {
  const page = await browser.newPage();
  await open(page);
  // A wrong password first: the error, and the dialog stays.
  sent.length = 0;
  await fill(page, 'email', EMAIL, events);
  await fill(page, 'password', 'wrong', events);
  await dialog(page).getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await dialog(page).getByRole('alert').waitFor();
  assert.deepEqual(sent.map((s) => [s.path, s.body.email, s.body.password]), [['/auth/v1/token?grant_type=password', EMAIL, 'wrong']]);
  // A state change re-renders the panel: a value filled without events stays.
  await textAction(page, 'Create account').hover();
  sent.length = 0;
  await fill(page, 'password', PASSWORD, events);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  assert.equal(await dialog(page).locator('input[name="email"]').inputValue(), EMAIL);
  await dialog(page).getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await page.waitForFunction(() => sessionStorage.length + localStorage.length > 0 && !document.querySelector('dialog form input[name="password"]') || !document.querySelector('dialog'), null, { timeout: 10_000 });
  assert.deepEqual(sent[0] && [sent[0].path, sent[0].body.email, sent[0].body.password], ['/auth/v1/token?grant_type=password', EMAIL, PASSWORD], `events: ${events}`);
  if (SHOTS && events) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, 'after-sign-in.png') }); }
  await page.close();
}

// --- Sign up and reset send what was filled
{
  const page = await browser.newPage();
  await open(page);
  await textAction(page, 'Create account').click();
  sent.length = 0;
  await fill(page, 'email', EMAIL, false);
  await fill(page, 'password', PASSWORD, false);
  await dialog(page).locator('input[name="confirm-password"]').evaluate((i: HTMLInputElement, v) => { i.value = v; }, PASSWORD);
  await dialog(page).getByRole('button', { name: 'Create account', exact: true }).last().click();
  await page.waitForFunction(() => document.querySelector('[data-ui="AppModal.checkEmail"], [data-ui="AccountPanel.checkEmail"]'), null, { timeout: 10_000 });
  assert.deepEqual([sent[0].path.split('?')[0], sent[0].body.email, sent[0].body.password], ['/auth/v1/signup', EMAIL, PASSWORD]);
  await textAction(page, 'Sign in').click();
  await textAction(page, 'Reset password').click();
  sent.length = 0;
  await fill(page, 'email', EMAIL, false);
  await dialog(page).getByRole('button', { name: 'Reset password', exact: true }).last().click();
  await dialog(page).getByRole('status').waitFor();
  assert.deepEqual([sent[0].path.split('?')[0], sent[0].body.email], ['/auth/v1/recover', EMAIL]);
  if (SHOTS) {
    await textAction(page, 'Sign in').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: join(SHOTS, 'sign-in-390.png') });
  }
  await page.close();
}

await browser.close();
console.log('account autofill: ok');
