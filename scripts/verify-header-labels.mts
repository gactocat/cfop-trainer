// Run with Node 24, against a running app (npm run build && npm start):
// node --import ./scripts/register-src-alias.mjs scripts/verify-header-labels.mts [base URL, default http://localhost:3000]
//
// The header's links to other screens (HeaderPageLink: a solve's records, a
// case's times, a practice's session, Stats) have their words beside their
// icons where the header has room for them (fitLabels in HeaderLogo.tsx). On
// each kind of page, in every language, as the window widens step by step:
// - the logo and the title are what and where they are with icons alone, and
//   the words are whole, on one line, inside the header;
// - words once shown stay shown on every wider window, and each width shows the
//   same on the way back down;
// - in a wide window the words are there; the link's name is the words
//   with them and without, said once; an icon alone is 32 px square as ever.
// Then every frame of a load and of moves between pages: the link comes as it
// stays, never first without its words, and the header's parts stay in place.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type BrowserContext, type Page } from 'playwright';
import { modeHandSolve } from '@/lib/solve/mode-record';
import { SOLVE_MODES } from '@/lib/solve/solve-modes';
import { timeAttempt } from './timer-keys.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const LANGUAGES = ['en', 'ja', 'de', 'es', 'fr', 'vi', 'th', 'zh-Hans', 'zh-Hant'];
/** Pages with such a link, and where it leads. */
const PAGES = [
  ['/solve/cfop', '/solve/cfop/records'], ['/solve/cross', '/solve/cross/records'], ['/solve/f2l', '/solve/f2l/records'], ['/solve/ll', '/solve/ll/records'],
  ['/solve/cfop/records', '/stats'],
  ['/pll/T', '/pll/T/times'], ['/oll/OLL-27', '/oll/OLL-27/times'], ['/f2l/F2L-1', '/f2l/F2L-1/times'],
  ['/pll/random', '/pll/random/session'], ['/oll/random', '/oll/random/session'], ['/f2l/random', '/f2l/random/session'],
  ['/pll/T/practice?alg=pll', '/pll/T/practice/session'],
] as const;
/** The other languages than these are looked at on one page of each kind: what differs is the length of the words. */
const EVERY_PAGE = ['en', 'de'];
const ONE_OF_EACH = ['/solve/cfop', '/solve/cfop/records', '/pll/T', '/pll/random'];
const NARROWEST = 320, WIDEST = 1240;

let checked = 0;

/** A guest with solves of every kind and times of a case of each list. */
async function guest(browser: Browser, language: string): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width: WIDEST, height: 800 }, locale: language, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(`${BASE}/robots.txt`);
  const solves = SOLVE_MODES.map((mode) => modeHandSolve(mode, "R U R' U' F2 L D", 20_000));
  await page.evaluate(async ({ solves, language }) => {
    const at = '2026-12-01T00:00:00.000Z';
    const times = [{ id: 'time', seconds: 2, ms: 2000, recordedAt: at }];
    const record = { auf: 'U0', algorithm: "R U R' U'", times, isStarred: true, createdAt: at, updatedAt: at, v: 1 };
    localStorage.setItem('pll-app:locale:v1', language);
    localStorage.setItem('pll-app:algorithms:v1', JSON.stringify([{ ...record, id: 'pll', pllId: 'T' }]));
    localStorage.setItem('pll-app:oll-algorithms:v1', JSON.stringify([{ ...record, id: 'oll', ollId: 'OLL-27' }]));
    localStorage.setItem('pll-app:f2l-algorithms:v1', JSON.stringify([{ ...record, id: 'f2l', f2lId: 'F2L-1', slot: 'FR' }]));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cfop-solves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('solves', 'readwrite');
    for (const solve of solves) tx.objectStore('solves').put(solve);
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, { solves, language });
  await page.close();
  return context;
}

const linkTo = (target: string) => `#header-actions a[data-ui="HeaderPageLink"][href*="${target}"]`;
/** The next frame is drawn, the observers of sizes told in it. */
const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => setTimeout(done)); }));

/** Opens a page and, on a practice, makes the attempt its session needs. */
async function open(page: Page, path: string, target: string) {
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  if (target.endsWith('/session')) await timeAttempt(page);
  await page.locator(linkTo(target)).waitFor({ timeout: 15_000 }).catch(() => { throw new Error(`${path}: no link to ${target} in its header`); });
  await page.locator('[data-ui="AppHeader.logo"]').waitFor({ timeout: 15_000 });
}

type Header = { words: boolean; link: { left: number; right: number; width: number; height: number }; logo: string; title: string; whole: boolean; inside: boolean; oneLine: boolean };
/** The header now. */
const headerNow = (page: Page, target: string) => page.evaluate((link): Header => {
  const box = (element: Element) => { const { left, right, top, width, height } = element.getBoundingClientRect(); return { left, right, top, width, height }; };
  const place = (element: Element | null) => { if (!element) return 'none'; const b = box(element); return [b.left, b.top, b.width, b.height].map((n) => n.toFixed(1)).join(' '); };
  const a = document.querySelector<HTMLElement>(link)!;
  const row = document.querySelector('[data-ui="AppHeader"]')!.firstElementChild!;
  const logo = document.querySelector('[data-ui="AppHeader.logo"]');
  const title = document.querySelector<HTMLElement>('[data-ui="HeaderTitle"] > span');
  const words = a.querySelector('span')!;
  return {
    words: words.getClientRects().length > 0,
    link: box(a),
    logo: `${logo?.getAttribute('data-logo') ?? 'none'} ${place(logo)}`,
    title: `${place(title)}${title && title.scrollWidth > title.clientWidth ? ' cut' : ''}`,
    whole: a.scrollWidth <= a.clientWidth,
    inside: box(a).right <= box(row).right && row.scrollWidth <= row.clientWidth && document.documentElement.scrollWidth <= innerWidth,
    oneLine: words.getClientRects().length <= 1 && a.offsetHeight === 32,
  };
}, linkTo(target));

/** The same header with its links' words taken away by a style, as it was before there were any. */
const ICONS_ALONE = '[data-ui="HeaderPageLink"] { width: 2rem !important; padding: 0 !important } [data-ui="HeaderPageLink"] > span { display: none !important }';

async function sweep(page: Page, path: string, target: string, language: string) {
  // The header alone: a 3D cube drawn anew at each width is most of the work.
  await page.addStyleTag({ content: 'main { display: none !important }' });
  const every = EVERY_PAGE.includes(language);
  const step = every ? 20 : 40;
  const widths = Array.from({ length: (WIDEST - NARROWEST) / step + 1 }, (_, index) => NARROWEST + index * step);
  const walk = async (order: number[]) => {
    const seen = new Map<number, Header>();
    for (const width of order) {
      await page.setViewportSize({ width, height: 800 });
      await drawn(page);
      seen.set(width, await headerNow(page, target));
    }
    return seen;
  };
  const style = await page.addStyleTag({ content: ICONS_ALONE });
  const icons = await walk(widths);
  await style.evaluate((element) => (element as Element).remove());
  const up = await walk(widths);
  const down = every ? await walk([...widths].reverse()) : up;
  let first: number | null = null;
  for (const width of widths) {
    const now = up.get(width)!, before = icons.get(width)!, where = `${path} ${language} ${width}px`;
    assert.equal(now.logo, before.logo, `${where}: the logo is not as it is with an icon alone`);
    assert.equal(now.title, before.title, `${where}: the title is not as it is with an icon alone`);
    assert.ok(now.inside && now.whole && now.oneLine, `${where}: the link does not fit: ${JSON.stringify(now)}`);
    assert.deepEqual(down.get(width), now, `${where}: another header when the window narrows than when it widens`);
    if (now.words) {
      first ??= width;
      assert.ok(!now.logo.startsWith('none') && !now.title.endsWith('cut'), `${where}: words, but the logo or the title has no room`);
      assert.ok(now.link.width > 44, `${where}: the link with words is ${now.link.width} px wide`);
    } else {
      assert.equal(first, null, `${where}: the words shown at ${first}px are gone`);
      assert.equal(now.link.width, 32, `${where}: the icon alone`);
    }
  }
  assert.ok(first !== null && first <= 1000, `${path} ${language}: no words in a window 1000 px wide (first at ${first})`);
  checked += widths.length;
  return first;
}

/** The link's name, once, whatever it shows. */
async function named(page: Page, target: string, language: string) {
  const session = await page.context().newCDPSession(page);
  for (const width of [WIDEST, NARROWEST]) {
    await page.setViewportSize({ width, height: 800 });
    await drawn(page);
    const { root } = await session.send('DOM.getDocument');
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: linkTo(target) });
    const { nodes } = await session.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    const words = await page.locator(`${linkTo(target)} > span`).textContent();
    const { name, description } = nodes[0];
    assert.equal(name?.value, words, `${target} ${language} ${width}px: the link's name`);
    // An icon alone has its name as a tooltip too, as every icon button; words on the screen are not said again.
    if (width === WIDEST) assert.equal(description?.value ?? '', '', `${target} ${language}: said beside the link's name`);
    checked++;
  }
  await session.detach();
}

/** Per frame: where the header's link leads, the link's place, and the logo's kind and place (not its width, which is its font's). Stepping back, the URL changes a frame before the page does, so a frame is known by its link. */
function recordFrames() {
  const w = window as unknown as { frames_: string[] };
  w.frames_ = [];
  const tick = () => {
    const link = document.querySelector('#header-actions [data-ui="HeaderPageLink"]');
    const logo = document.querySelector<HTMLElement>('[data-ui="AppHeader.logo"]');
    const at = (element: Element | null) => { const b = element?.getBoundingClientRect(); return b ? `${Math.round(b.left)}+${Math.round(b.width)}` : 'none'; };
    // The place kept for a link has none of its own: the one it is kept for follows.
    const frame = `link ${at(link)} logo ${logo ? `${logo.getAttribute('data-logo')}@${logo.style.left || 'middle'}`.replaceAll(' ', '') : 'none'} ${link?.getAttribute('href') ?? '-'}`;
    if (w.frames_.at(-1) !== frame) w.frames_.push(frame);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const framesSeen = (page: Page) => page.evaluate(() => { const w = window as unknown as { frames_: string[] }; const seen = w.frames_; w.frames_ = []; return seen; });

/** What the frames say of a part, `none` until it has come left out. */
const placesOf = (frames: string[], part: 'link' | 'logo') => [...new Set(frames.map((frame) => new RegExp(`${part} (\\S+)`).exec(frame)![1]).filter((place) => place !== 'none'))];

/** Follows a link from code: where a press lands is not asked here (WebKit's go astray on some Macs, browser-state.mts). */
const follow = (page: Page, link: string) => page.locator(link).first().evaluate((element) => (element as HTMLElement).click());

async function moves(browser: Browser, width: number) {
  const context = await guest(browser, 'en');
  await context.addInitScript(recordFrames);
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 800 });
  const engine = browser.browserType().name();
  // From the top page, which has no header, between pages with one, and back.
  for (const [path, target, from] of [['/solve/cfop', '/solve/cfop/records', '/'], ['/pll/T', '/pll/T/times', '/pll']] as const) {
    const where = `${engine} ${path} ${width}px`;
    const steady = async (how: string) => {
      await page.locator(linkTo(target)).waitFor();
      await page.waitForTimeout(700);
      const frames = await framesSeen(page);
      const own = frames.slice(frames.findLastIndex((frame) => ![target, '-'].includes(frame.split(' ').at(-1)!)) + 1);
      assert.equal(placesOf(own, 'link').length, 1, `${where}, ${how}: the link changes: ${frames.join(' > ')}`);
      assert.equal(placesOf(own, 'logo').length, 1, `${where}, ${how}: the logo changes: ${frames.join(' > ')}`);
      checked++;
      return placesOf(own, 'link')[0];
    };
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    const at = await steady('opened');
    await page.goto(BASE + from, { waitUntil: 'networkidle' });
    await framesSeen(page);
    await follow(page, `main a[href="${path}"]`);
    await page.waitForURL(BASE + path);
    assert.equal(await steady(`from ${from}`), at, `${where}: from ${from} the link is not as when opened`);
    await follow(page, linkTo(target));
    await page.waitForURL(BASE + target);
    await page.waitForTimeout(700);
    await framesSeen(page);
    await page.goBack();
    await page.waitForURL(BASE + path);
    assert.equal(await steady('come back to'), at, `${where}: come back to, the link is not as when opened`);
  }
  await context.close();
}

const browser = await chromium.launch();
try {
  const jobs = [...LANGUAGES];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let language = jobs.shift(); language; language = jobs.shift()) {
      const context = await guest(browser, language);
      const page = await context.newPage();
      const at: string[] = [];
      for (const [path, target] of PAGES) {
        if (!EVERY_PAGE.includes(language) && !ONE_OF_EACH.includes(path)) continue;
        await page.setViewportSize({ width: WIDEST, height: 800 });
        await open(page, path, target);
        at.push(`${path} ${await sweep(page, path, target, language)}`);
        await named(page, target, language);
      }
      console.log(`${language}: words from ${at.join(', ')} px`);
      await context.close();
    }
  }));
  await Promise.all([1280, 390].map((width) => moves(browser, width)));
} finally {
  await browser.close();
}
const safari = await webkit.launch();
try {
  await Promise.all([1280, 390].map((width) => moves(safari, width)));
} finally {
  await safari.close();
}
console.log(`header labels: ${checked} checked`);
