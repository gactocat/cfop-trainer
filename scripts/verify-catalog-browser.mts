// Run with Node 24, against the built app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   npx playwright install chromium webkit   # once
//   node --import ./scripts/register-src-alias.mjs scripts/verify-catalog-browser.mts [base URL] [--engine chromium|webkit]
//
// The component catalog (/components, docs/dev-mode.md) in Chromium and
// WebKit, as a developer of a stand-in Supabase sees it; nothing reaches a
// real one. Checked: a guest and an account that is no developer's are sent
// to the top page and never fetch it; every variant of every part draws, with
// no error and no 3D cube until one is started, then one at a time; search,
// a part's address, and the copied names; every control of every specimen
// pressed leads nowhere, saves nothing and sends nothing; a note on a
// specimen, on an area and in a dialog one opened carries the names; the theme
// switch ends with the page; a part at a phone's width; nothing scrolls
// sideways at 320 px in Japanese and English; the session table's numbers
// stand apart on narrow phones, in Japanese, German and Vietnamese.
import assert from 'node:assert/strict';
import { chromium, webkit, type BrowserType, type Page } from 'playwright';
import { PART_IDS, PARTS, type CatalogPart } from '@/components/catalog/parts';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const engineAt = args.indexOf('--engine');
const ENGINE = engineAt >= 0 ? args[engineAt + 1] : undefined;
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--engine') ?? 'http://localhost:3100').replace(/\/$/, '');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const VARIANTS = PART_IDS.flatMap((id) => Object.keys(PARTS[id].variants).map((variant) => `${id}.${variant}`));
/** Only the catalog's own code has it. */
const MARKER = 'Catalog.copyName';

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const session = {
  access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: now + 86_400 })}.sig`,
  token_type: 'bearer', expires_in: 86_400, expires_at: now + 86_400, refresh_token: 'refresh', user,
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

interface Visit { page: Page; errors: string[]; writes: { path: string; body: string }[]; loaded: () => boolean; close: () => Promise<void> }

async function run(type: BrowserType) {
  const name = type.name();
  const browser = await type.launch();
  await expectWorkingBrowser(browser);

  async function open(path: string, { width = 1280, locale = 'ja-JP', developer = true, signedIn = true } = {}): Promise<Visit> {
    const context = await browser.newContext({ viewport: { width, height: 860 }, locale, colorScheme: 'light', serviceWorkers: 'block' });
    context.setDefaultTimeout(15_000);
    const errors: string[] = [], writes: Visit['writes'] = [];
    let loaded = false;
    context.on('response', async (response) => {
      if (response.url().includes('/_next/') && response.url().split('?')[0].endsWith('.js') && (await response.text().catch(() => '')).includes(MARKER)) loaded = true;
    });
    await context.route('**/api/dev-note', (route) => route.fulfill({ status: 204 }));
    await context.route(`${SUPABASE}/**`, (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const { pathname } = new URL(request.url());
      const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (request.method() !== 'GET' && !pathname.endsWith('/is_developer')) writes.push({ path: pathname, body: request.postData() ?? '' });
      if (pathname === '/auth/v1/user') return json(user);
      if (pathname.startsWith('/auth/v1/token')) return json(session);
      if (pathname.endsWith('/rpc/is_developer')) return json(developer);
      if (pathname === '/rest/v1/account_data') {
        const row = { data: {}, revision: 1 };
        return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
      }
      return json(pathname.startsWith('/rest/v1/rpc/') ? null : []);
    });
    await context.addInitScript((kept) => {
      if (kept) localStorage.setItem('sb-127-auth-token', JSON.stringify(kept));
      localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: true }));
      // What is copied, in a browser that lets no script read the clipboard.
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text: string) => { (window as unknown as { copied: string }).copied = text; return Promise.resolve(); } } });
    }, signedIn ? session : null);
    const page = await context.newPage();
    // WebKit reports a prefetch dropped by moving on as an error of the page.
    page.on('pageerror', (error) => { if (!/_rsc=.*access control checks/.test(error.message)) errors.push(error.message); });
    page.on('console', (message) => { if (message.type() === 'error' && !/Failed to load resource|_rsc=/.test(message.text())) errors.push(message.text()); });
    await page.goto(`${BASE}${path}`);
    return { page, errors, writes, loaded: () => loaded, close: () => context.close() };
  }
  const ready = (page: Page) => page.waitForSelector('[data-ui="Catalog"] [data-catalog-variant]');
  const at = (what: string) => `${name}: ${what}`;
  const specimen = (page: Page, id: string) => page.locator(`[id="${id}"]`);
  /** Everything this browser keeps for the site, as text. */
  const kept = (page: Page) => page.evaluate(async () => {
    const out = [JSON.stringify(Object.entries(localStorage).sort())];
    for (const { name: db } of await indexedDB.databases()) {
      const open = await new Promise<IDBDatabase>((resolve, reject) => { const asked = indexedDB.open(db!); asked.onsuccess = () => resolve(asked.result); asked.onerror = () => reject(asked.error); });
      for (const store of open.objectStoreNames) {
        out.push(await new Promise<string>((resolve) => { const asked = open.transaction(store).objectStore(store).getAll(); asked.onsuccess = () => resolve(`${db}/${store}: ${JSON.stringify(asked.result)}`); }));
      }
      open.close();
    }
    return out.sort().join('\n');
  });

  const checks: Record<string, () => Promise<void>> = {
    async 'others are sent away'() {
      for (const [who, how] of [['a guest', { signedIn: false }], ['an account that is no developer', { developer: false }]] as const) {
        const { page, loaded, close } = await open('/components', how);
        await page.waitForURL(({ pathname }) => pathname === '/' || pathname === '/ja'); // the top page, under its language's address once that is known
        await page.waitForSelector('[data-ui="LandingPage"]');
        assert.equal(loaded(), false, at(`${who} never fetches the catalog`));
        await close();
      }
    },

    async 'every part draws, and using one saves nothing'() {
      const { page, errors, writes, close } = await open('/console');
      await page.locator('[data-ui="DevModeSettings.catalog"]').click();
      await ready(page);
      assert.equal(await page.title(), 'Components | CFOP Trainer', at('the page has its name'));
      assert.equal(await page.locator('meta[name="robots"]').getAttribute('content').then((content) => content?.includes('noindex')), true, at('noindex'));
      await page.waitForTimeout(1200);
      const drawn = await page.evaluate(() => [...document.querySelectorAll('[data-catalog-variant]')].map((one) => {
        const box = one.lastElementChild!.getBoundingClientRect();
        const shows = [...one.lastElementChild!.querySelectorAll('*')].some((part) => { const { width, height } = part.getBoundingClientRect(); return width > 0 && height > 0 && part.checkVisibility({ visibilityProperty: true }); });
        return { id: one.id, ok: box.width > 0 && shows };
      }));
      assert.deepEqual(drawn.map(({ id }) => id), VARIANTS, at('every variant has its place'));
      assert.deepEqual(drawn.filter(({ ok }) => !ok).map(({ id }) => id), [], at('every variant draws something'));
      // The timer's own styles are here: a time's flag stands over its digits' right end, and the choices only where they are open.
      const flag = await page.evaluate(() => ['off', 'open'].map((variant) => {
        const of = (ui: string) => document.querySelector(`[id="penalty.${variant}"] [data-ui="${ui}"]`)!;
        const digits = of('TimerDigits').getBoundingClientRect(), set = of('PenaltySwitch.set').getBoundingClientRect();
        return [set.left >= digits.left + digits.width / 2 && set.bottom <= digits.top + digits.height / 2, of('PenaltySwitch').checkVisibility({ visibilityProperty: true })];
      }));
      assert.deepEqual(flag, [[true, false], [true, true]], at('the penalty’s flag and its choices are where the timer has them'));
      const ids = await page.evaluate(() => [...document.querySelectorAll('[id]')].map(({ id }) => id));
      assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], at('no id is used twice'));
      assert.equal(await page.locator('twisty-player, canvas, iframe').count(), 0, at('no 3D cube and no frame before one is asked for'));

      const before = await kept(page);
      const asked = writes.length;
      const pressed = await page.evaluate(async () => {
        const rest = () => new Promise((resolve) => { setTimeout(resolve, 0); });
        // A press made here has no pointer a control could capture.
        Element.prototype.setPointerCapture = () => {};
        let count = 0;
        for (const one of document.querySelectorAll('[data-catalog-variant]')) {
          for (const control of one.lastElementChild!.querySelectorAll<HTMLElement>('button, a, [role="checkbox"], [role="switch"], [role="slider"], input, textarea, select')) {
            if (!control.isConnected || control.matches('[data-catalog-live]')) continue;
            control.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            control.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
            control.click();
            control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
            count++;
            await rest();
            for (const dialog of document.querySelectorAll('dialog[open]')) dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
            await rest();
          }
        }
        return count;
      });
      assert.ok(pressed > 150, at(`the controls were pressed (${pressed})`));
      await page.waitForTimeout(800);
      assert.equal(new URL(page.url()).pathname, '/components', at('no press leads away'));
      assert.equal(await kept(page), before, at('nothing pressed is kept'));
      assert.deepEqual(writes.slice(asked), [], at('nothing pressed is sent'));
      assert.deepEqual(errors, [], at('no error'));
      await close();
    },

    async 'found, addressed and copied'() {
      const { page, errors, close } = await open('/components#hint-mark');
      await ready(page);
      const top = (id: string) => page.evaluate((key) => document.getElementById(key)!.getBoundingClientRect().top, id);
      await page.waitForFunction(() => { const { top: y } = document.getElementById('hint-mark')!.getBoundingClientRect(); return y > 50 && y < 200; });
      const search = page.locator('[data-ui="Catalog"] input[type="search"]');
      const shown = () => page.locator('[data-catalog-part]:visible').evaluateAll((all) => all.map((one) => (one as HTMLElement).dataset.catalogPart!));
      for (const [query, expected] of [['プルダウン', 'select'], ['iconButtonClass', 'icon-button'], ['ＧＵＩＤＥ', 'guide'], ['案内文', 'guide'], ['ヒント', 'hint-mark']] as const) {
        await search.fill(query);
        const found = await shown();
        assert.ok(found.includes(expected) && found.length < PART_IDS.length, at(`${query} finds ${expected}: ${found}`));
      }
      await search.fill('zzzz');
      assert.deepEqual(await shown(), [], at('and nothing where there is nothing'));
      await search.fill('');
      assert.equal((await shown()).length, PART_IDS.length, at('all of them again'));
      await page.locator('[data-ui="Catalog.index"] a[href="#switch"]').click();
      await page.waitForFunction(() => { const { top: y } = document.getElementById('switch')!.getBoundingClientRect(); return y > 50 && y < 200; });
      assert.ok(page.url().endsWith('/components#switch') && (await top('switch')) > 50, at('a part has an address'));

      const copied = () => page.evaluate(() => (window as unknown as { copied: string }).copied);
      await specimen(page, 'switch.off').locator('[data-ui="Catalog.copyName"]').click();
      assert.equal(await copied(), 'スイッチ「オフ」（Switch / off）', at('a variant’s names'));
      await page.locator('#switch [data-ui="CopyButton"]').first().click();
      assert.equal(await copied(), 'スイッチ（Switch）', at('a part’s names'));

      const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
      const setting = await kept(page);
      await page.getByRole('radio', { name: 'ダーク' }).click();
      assert.equal(await theme(), 'dark', at('dark on the page'));
      assert.equal(await kept(page), setting, at('and not in the settings'));
      await page.locator('[data-ui="HeaderTitle"] a').click();
      await page.waitForSelector('[data-ui="AdminConsole"]');
      assert.equal(await theme(), 'light', at('the console as it was'));
      assert.deepEqual(errors, [], at('no error'));
      await close();
    },

    async 'one live thing at a time'() {
      const { page, errors, close } = await open('/components#cube');
      await ready(page);
      const on = page.locator('[data-catalog-live="on"]');
      const press = (id: string) => specimen(page, id).locator('[data-catalog-live]').click();
      await press('cube.full');
      await page.waitForSelector('[id="cube.full"] twisty-player');
      await press('cube.pll');
      await page.waitForSelector('[id="cube.pll"] twisty-player');
      assert.deepEqual([await on.count(), await page.locator('twisty-player').count()], [1, 1], at('a cube started ends the one before'));
      await press('header.list');
      await page.frameLocator('[id="header.list"] iframe').locator('[data-ui="AppHeader"]').waitFor();
      assert.deepEqual([await on.count(), await page.locator('twisty-player').count()], [1, 0], at('so does a frame'));
      await page.locator('#panel [data-ui="Catalog.phone"]').click();
      const frame = page.frameLocator('#panel iframe');
      await frame.locator('[data-catalog-variant="normal"] [data-ui="Panel"]').waitFor();
      assert.deepEqual([await page.locator('iframe').count(), await frame.locator('[data-ui="AppHeader"]').isVisible(), await frame.locator('html').evaluate(() => innerWidth)], [1, false, 388], at('a part alone at a phone’s width'));
      assert.deepEqual(errors, [], at('no error'));
      await close();
    },

    async 'a note carries the names'() {
      const { page, writes, errors, close } = await open('/components#button');
      await ready(page);
      const pen = page.locator('[data-dev-layer] button[aria-pressed]');
      const save = async (comment: string) => {
        await page.locator('[data-dev-layer] textarea').fill(comment);
        await page.locator('[data-dev-layer] button[type="submit"]').click();
        await page.locator('[data-dev-layer] form').waitFor({ state: 'detached' });
        const body = JSON.parse(writes.findLast(({ path }) => path.endsWith('/save_dev_note'))!.body) as { p_note: { comment: string; target: { kind: string; catalog?: { name: string; file: string }[]; part: { ui: string | null } } } };
        assert.equal(body.p_note.comment, comment);
        return body.p_note.target;
      };
      const middle = async (id: string, inside: string) => { const { x, y, width, height } = (await specimen(page, id).locator(inside).first().boundingBox())!; return { x: x + width / 2, y: y + height / 2, left: x - 4, top: y - 4, right: x + width + 4, bottom: y + height + 4 }; };
      await pen.click();
      const danger = await middle('button.danger', 'button:not([data-ui])');
      await page.mouse.click(danger.x, danger.y);
      assert.deepEqual((await save('smaller')).catalog, [{ name: 'ボタン「削除」（buttonClass / danger）', file: 'src/components/ui.tsx' }], at('a specimen’s'));

      await pen.click();
      const first = await middle('button.primary', 'button:not([data-ui])'), second = await middle('button.secondary', 'button:not([data-ui])');
      await page.mouse.move(first.left, first.top);
      await page.mouse.down();
      await page.mouse.move(second.right, second.bottom, { steps: 4 });
      await page.mouse.up();
      assert.deepEqual((await save('as tall')).catalog?.map(({ name: one }) => one), ['ボタン「主」（buttonClass / primary）', 'ボタン「副」（buttonClass / secondary）'], at('an area’s'));

      // A dialog is outside its specimen, and the pen moves into it.
      await specimen(page, 'dialog.normal').getByRole('button', { name: '開く' }).click();
      const keep = (await page.locator('dialog[open]').getByRole('button', { name: '保存', exact: true }).boundingBox())!;
      await page.locator('dialog[open] [data-dev-layer] button[aria-pressed]').click();
      await page.mouse.click(keep.x + keep.width / 2, keep.y + keep.height / 2);
      assert.deepEqual((await save('wider')).catalog?.map(({ name: one }) => one), ['ダイアログ「標準」（AppModal / normal）'], at('of the dialog a specimen opened'));
      assert.deepEqual(errors, [], at('no error'));
      await close();
    },

    async 'nothing scrolls sideways at 320 px'() {
      for (const locale of ['ja-JP', 'en-US']) {
        const { page, errors, close } = await open('/components', { width: 320, locale });
        await ready(page);
        await page.waitForTimeout(800);
        const wide = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth,
// What reaches past the window's edge, but for what scrolls or is cut in a box of its own inside the specimen.
          out: [...document.querySelectorAll('[data-catalog-variant]')].filter((one) => [...one.querySelectorAll('*')].some((part) => {
            const { left, right, width } = part.getBoundingClientRect();
            if (width === 0 || (left >= -0.5 && right <= innerWidth + 0.5)) return false;
            for (let box = part.parentElement; box && box !== one; box = box.parentElement) if (getComputedStyle(box).overflowX !== 'visible') return false;
            return true;
          })).map(({ id }) => id),
        }));
        assert.deepEqual(wide, { page: 320, out: [] }, at(`${locale}: every specimen fits`));
        const part: CatalogPart = PARTS.switch;
        assert.equal(await page.locator('#switch h3').innerText(), part.name[locale === 'ja-JP' ? 0 : 1], at(`${locale}: in its language`));
        assert.deepEqual(errors, [], at('no error'));
        await close();
      }
    },

    // The words and numbers as drawn, not their cells: a number wider than its cell runs into the one before it.
    async 'the session table’s numbers stand apart on a narrow phone'() {
      for (const locale of ['ja-JP', 'de-DE', 'vi-VN']) {
        const { page, errors, close } = await open('/components#session', { width: 320, locale });
        await ready(page);
        for (const width of [320, 360, 375, 389]) {
          await page.setViewportSize({ width, height: 860 });
          for (const variant of ['normal', 'wide-values']) {
            const { cells, card, wrong } = await specimen(page, `session.${variant}`).locator('[data-ui="SessionStats"]').evaluate((section, wide) => {
              const box = section as HTMLElement;
              // As wide as on the session's own page, 16 px from each edge.
              box.style.width = `${wide}px`;
              box.style.maxWidth = 'none';
              const inner = box.getBoundingClientRect(), room = parseFloat(getComputedStyle(box).paddingLeft), wrongs: string[] = [];
              if (!(room >= 8)) wrongs.push(`the card's padding is ${room} px`);
              let count = 0;
              for (const row of box.querySelectorAll('tr')) {
                let before = -Infinity;
                for (const cell of row.cells) {
                  count++;
                  const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
                  let left = Infinity, right = -Infinity;
                  while (texts.nextNode()) {
                    const text = texts.currentNode as Text, style = getComputedStyle(text.parentElement!);
                    if (parseFloat(style.fontSize) < 10) wrongs.push(`${text.data} is ${style.fontSize}`);
                    // Word by word: "Best" may stand over its time, a time is never broken.
                    for (const word of text.data.matchAll(/\S+/g)) {
                      const range = document.createRange();
                      range.setStart(text, word.index);
                      range.setEnd(text, word.index + word[0].length);
                      if (range.getClientRects().length !== 1) wrongs.push(`${word[0]} is broken over lines`);
                      const drawn = range.getBoundingClientRect();
                      left = Math.min(left, drawn.left);
                      right = Math.max(right, drawn.right);
                    }
                  }
                  const said = cell.innerText.replace(/\s+/g, ' ');
                  if (left - before < 6) wrongs.push(`${said} is ${(left - before).toFixed(1)} px from the one before`);
                  if (left < inner.left + room || right > inner.right - room) wrongs.push(`${said} is out of the card's padding`);
                  before = right;
                }
              }
              return { cells: count, card: inner.width, wrong: wrongs };
            }, width - 32);
            assert.deepEqual([card, cells > 15], [width - 32, true], at('the table is there, at the page’s width'));
            assert.deepEqual(wrong, [], at(`${locale}, ${width} px, ${variant}`));
          }
        }
        assert.deepEqual(errors, [], at('no error'));
        await close();
      }
    },
  };
  // Three visits at a time, each its own browser context.
  const left = Object.entries(checks);
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let next = left.shift(); next; next = left.shift()) { await next[1](); console.log(`${name}: ${next[0]}`); }
  }));
  await browser.close();
}

for (const type of [chromium, webkit].filter((one) => !ENGINE || one.name() === ENGINE)) await run(type);
