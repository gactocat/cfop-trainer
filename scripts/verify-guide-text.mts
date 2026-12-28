// Run with Node 24, against the built app (npm run build && npm start):
//   node --import ./scripts/register-src-alias.mjs scripts/verify-guide-text.mts [base URL]
//
// Text that says what to do now or next, or what will be in a place still
// empty, has one look wherever it is (`GUIDE` in components/ui.tsx): size, line
// height, weight and colour as computed (the grey of a sentence, --secondary),
// in both themes, on a 320 px wide
// window, and none of it makes the page or its dialog scroll sideways. The
// look is read in Chromium only: verify-case-labels.mts measures the choosing
// bar's line in WebKit too.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { en } from '@/i18n/messages.en';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
type Key = keyof typeof en;
type Stored = Record<string, string>;

const LABEL = [{ id: 'own', name: 'Before', ids: ['OLL-1', 'OLL-2'], createdAt: '2026-12-01T00:00:00.000Z' }];
const LABELS = 'pll-app:oll-selection-presets:v1', VIEW = 'cfop:case-view:v1', SELECTED = 'pll-app:oll-random-selection:v1';

/** A Full Solve timed by hand two years ago: in the records, in no period of Stats' progress. */
async function seedOldSolve(page: Page) {
  await page.goto(`${BASE}/robots.txt`);
  await page.evaluate(async (recordedAt) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cfop-solves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('solves', 'readwrite');
    tx.objectStore('solves').put({ id: '00000000-0000-4000-8000-000000000000', version: 1, event: 'cfop', recordedAt, scramble: "R U R' U'", ms: 20_000, timer: 'hand' });
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, new Date(Date.now() - 2 * 365 * 86_400_000).toISOString());
}

const opened = (path: string) => async (page: Page) => { await page.goto(`${BASE}${path}`); };
const choosing = async (page: Page) => { await page.goto(`${BASE}/oll`); await page.locator('[data-ui="ListTools.choose"]').click(); };
const dialog = async (page: Page) => { await page.goto(`${BASE}/solve/cfop`); await page.locator('[data-ui="CubeConnection"]').click(); };

/** Each screen with guiding text a guest can come to, and the text there. */
const SCREENS: { where: string; keys: Key[]; go: (page: Page) => Promise<void>; stored?: Stored; bluetooth?: 'off' | 'choosing' }[] = [
  { where: "a case's times, without any", keys: ['detail.noTimes'], go: opened('/oll/OLL-1/times') },
  { where: "choosing a label's cases", keys: ['labels.guide'], go: choosing, stored: { [LABELS]: JSON.stringify(LABEL), [VIEW]: '{"oll":"own"}' } },
  { where: 'choosing the selected cases', keys: ['labels.guide.selected'], go: choosing, stored: { [SELECTED]: '["OLL-1","OLL-2"]' } },
  { where: "a practice's session, without a time", keys: ['trainer.noScramble.empty'], go: opened('/oll/random/session') },
  { where: 'the account page, signed out', keys: ['account.description'], go: opened('/account') },
  { where: 'the records, without a solve', keys: ['solve.records.empty'], go: opened('/solve/cfop/records') },
  {
    where: 'the records, without a favourite', keys: ['solve.records.noFavorites'],
    go: async (page) => { await seedOldSolve(page); await page.goto(`${BASE}/solve/cfop/records`); await page.locator('[data-ui="SolveRecords.favorites"]').click(); },
  },
  { where: 'Stats, without a solve', keys: ['stats.empty'], go: opened('/stats') },
  { where: "Stats' PLL cases, without a solve", keys: ['stats.cases.none'], go: opened('/stats/pll') },
  { where: "Stats' progress, without a solve in its period", keys: ['stats.progress.none'], go: async (page) => { await seedOldSolve(page); await page.goto(`${BASE}/stats`); } },
  { where: "a solve that is not there", keys: ['solve.detail.missing'], go: opened('/solve/cfop/records/detail?id=none') },
  { where: "a time that is not there", keys: ['detail.time.missing'], go: opened('/oll/OLL-1/times/detail?id=none') },
  { where: "an algorithm that is not there", keys: ['casePractice.missing'], go: opened('/oll/OLL-1/practice?alg=none') },
  {
    where: "the smart cube dialog, the browser's own open", keys: ['smartCube.pick.title', 'smartCube.status.choosing'], bluetooth: 'choosing',
    go: async (page) => { await dialog(page); await page.locator('[data-ui="SmartCubePanel.brand"]').first().click(); },
  },
  {
    where: 'the smart cube dialog, Bluetooth off', keys: ['smartCube.bluetoothOff.macos'], bluetooth: 'off', go: dialog,
  },
];

const browser = await chromium.launch();
const faults: string[] = [];
let read = 0;
try {
  for (const colorScheme of ['light', 'dark'] as const) {
    const looks = await Promise.all(SCREENS.map(async ({ where, keys, go, stored = {}, bluetooth }) => {
      const context = await browser.newContext({
        viewport: { width: 320, height: 640 }, locale: 'en-US', colorScheme, serviceWorkers: 'block',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
      });
      await context.addInitScript(([stored, bluetooth]) => {
        for (const [key, value] of Object.entries(stored)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
        // Bluetooth off, or a chooser that stays open.
        if (bluetooth) Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { getAvailability: async () => bluetooth !== 'off', requestDevice: () => new Promise(() => {}) } });
      }, [stored, bluetooth] as const);
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      await go(page);
      const found = [];
      for (const key of keys) {
        const text = page.getByText(en[key], { exact: true }).filter({ visible: true });
        await text.waitFor();
        found.push({ where: `${where} (${String(key)})`, look: await text.evaluate((one) => { const { fontSize, lineHeight, fontWeight, color } = getComputedStyle(one); return [fontSize, lineHeight, fontWeight, color].join(' '); }) });
      }
      if (await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog, [role="dialog"]')].some((box) => box.scrollWidth > box.clientWidth))) faults.push(`${colorScheme}, ${where}: scrolls sideways`);
      await context.close();
      return found;
    }));
    const [first, ...others] = looks.flat();
    const probe = await browser.newPage({ colorScheme });
    await probe.goto(`${BASE}/`);
    const secondary = await probe.evaluate(() => { document.body.style.color = 'var(--secondary)'; return getComputedStyle(document.body).color; });
    await probe.close();
    read += others.length + 1;
    if (first.look !== `14px 20px 400 ${secondary}`) faults.push(`${colorScheme}, ${first.where}: ${first.look}, not in ${secondary}`);
    for (const { where, look } of others) if (look !== first.look) faults.push(`${colorScheme}, ${where}: ${look}, not ${first.look}`);
  }
} finally {
  await browser.close();
}
assert.deepEqual(faults, [], 'every guiding text has the one look');
console.log(`guide text: ${read} texts of one look, in both themes`);
