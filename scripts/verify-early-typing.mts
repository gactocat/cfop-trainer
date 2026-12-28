// Run with Node 24, against a running app with the contact form on (NEXT_PUBLIC_INQUIRY_FORM=1):
// node scripts/verify-early-typing.mts [base URL, default http://localhost:3000]
//
// What is typed into the contact form, and its topic, before React has the
// page (lib/early-input.ts), in Chromium and WebKit: kept, shown all the while
// and sent. The form is the one page served ready-made with fields to type in.
// Nothing leaves the machine: the form's request is answered here.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const MESSAGE = 'Typed before the page had its scripts, and on while they came.';

const cases: Record<string, (page: Page, release: () => void) => Promise<void>> = {
  /** All of it before a script has come. */
  async 'before the scripts'(page, release) {
    await page.locator('textarea').fill(MESSAGE);
    await page.locator('[data-ui="ContactForm.category"] select').selectOption('bug');
    await page.locator('input[type="email"]').fill('someone@example.test');
    assert.ok(await page.evaluate(() => !Object.keys(document.querySelector('textarea')!).some((key) => key.startsWith('__react'))), 'React had the page before the text');
    release();
  },
  /** Key by key, the scripts coming in the middle of it. */
  async 'as the scripts come'(page, release) {
    await page.locator('[data-ui="ContactForm.category"] select').selectOption('bug');
    await page.locator('input[type="email"]').fill('someone@example.test');
    await page.locator('textarea').click();
    await page.keyboard.type(MESSAGE.slice(0, 12), { delay: 20 });
    release();
    await page.keyboard.type(MESSAGE.slice(12), { delay: 20 });
  },
};

async function run(browser: Browser, name: string) {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    context.setDefaultTimeout(10_000);
    const page = await context.newPage();
    const sent: Record<string, unknown>[] = [];
    let release = () => {};
    const free = new Promise<void>((resolve) => { release = resolve; });
    await context.route((url) => url.origin !== new URL(BASE).origin, (route) => route.abort());
    await context.route('**/api/inquiry', async (route) => {
      sent.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await context.route(/\/_next\/static\/.*\.js/, async (route) => {
      await free;
      await route.continue().catch(() => { /* Given up by the page. */ });
    });
    // Each length the text is seen at, frame by frame.
    await page.addInitScript(() => {
      const seen: number[] = [];
      Object.assign(window, { __lengths: seen });
      const look = () => {
        const length = document.querySelector('textarea')?.value.length;
        if (length !== undefined && length !== seen.at(-1)) seen.push(length);
        requestAnimationFrame(look);
      };
      look();
    });
    await page.goto(`${BASE}/contact`, { waitUntil: 'commit' });
    await cases[name](page, release);
    const send = page.locator('[data-ui="ContactForm.send"]');
    await send.click().catch(async () => { assert.fail(`the button stayed dead, the field says "${await page.locator('textarea').inputValue()}"`); });
    await page.locator('[data-ui="ContactForm.sent"]').waitFor();
    assert.deepEqual(sent.map(({ message, category, replyEmail }) => ({ message, category, replyEmail })), [{ message: MESSAGE, category: 'bug', replyEmail: 'someone@example.test' }]);
    const lengths = await page.evaluate(() => (window as unknown as { __lengths: number[] }).__lengths);
    assert.deepEqual(lengths, [...lengths].sort((a, b) => a - b), 'the text went away for a moment');
  } finally {
    await context.close();
  }
}

const failed: string[] = [];
await Promise.all([chromium, webkit].map(async (engine) => {
  const browser = await engine.launch();
  try {
    await expectWorkingBrowser(browser);
    for (const name of Object.keys(cases)) {
      try {
        await run(browser, name);
        console.log(`ok: ${engine.name()}, ${name}`);
      } catch (error) {
        failed.push(`${engine.name()}, ${name}`);
        console.error(`FAILED: ${engine.name()}, ${name}\n  ${String(error instanceof Error ? error.message : error).split('\n').slice(0, 14).join('\n  ')}`);
      }
    }
  } finally {
    await browser.close();
  }
}));
assert.deepEqual(failed, [], `${failed.length} cases failed`);
console.log('ok: what is typed before the page has its scripts');
