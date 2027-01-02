// Run with Node 24, against a running app built as Vercel builds it, every
// file's URL ending in ?dpl=<deployment>:
// NEXT_DEPLOYMENT_ID=dpl_check npm run build && NEXT_DEPLOYMENT_ID=dpl_check npm start
// node --import ./scripts/register-src-alias.mjs scripts/verify-offline-pages.mts [base URL, default http://localhost:3000] [case...]
// ENGINE=webkit (or chromium) for one of the two.
//
// The pages kept ahead for offline use (docs/offline.md), in Chromium and
// WebKit. The browser reaches the app through a server of this script's own,
// which notes every request, can be slow, and can serve a later deploy: the
// same app with other names for its scripts and styles, the earlier ones gone.
// - After one page opened online, a new tab offline has the top page, the
//   timers, the lists and the random practices, by a press and by their
//   address, and they work: scramble, 3D cube, timer, the time kept, a list's
//   labels.
// - Only in the reader's language, the other languages' words last, so one can
//   be chosen offline; other pages lead to the top page as before.
// - A page runs with the files of one build, its worker too, after a deploy.
// - A deploy with another service worker cuts nothing off that the first page
//   after it still loads, and the new worker takes over once that has come.
//   No case opens a page as one takes over: driven by Playwright, Chromium
//   leaves a page asked for within some 15 ms of it without an answer, which it
//   does not on its own (docs/deploys.md).
// - A page gets every file it has on the device, also when the service worker's
//   memory is tidied up while it answers (Chromium; made to happen all the
//   time here, now and then by itself).
// - Nothing is fetched for it before the page is quiet, while a solve is timed
//   or a cube connects, with Save-Data or on a slow line; one request at a
//   time, stopped by a press; nothing twice, and no more than once a day.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer, type ServerResponse } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, type Browser, type BrowserContext, type Page, type Request } from 'playwright';
import { LOCALES, type Locale } from '@/i18n/locales';
import { MESSAGES } from '@/i18n/messages';
import { localePath } from '@/lib/locale-path';
import { OFFLINE_PATHS } from '@/lib/offline-paths';
import { expectWorkingBrowser, live } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const only = process.argv.slice(3);
const PHONE = { width: 390, height: 844 };
const PAGES_CACHE = 'cfop-offline-pages-v1';
const LIST = '/_next/static/offline-files.json';
const AT_ONCE = 3;
/** Vercel's id of the deployment, in every file's URL; without it the check would miss what only happens there. */
const DEPLOYMENT = /\.js\?dpl=([\w-]+)/.exec(await (await fetch(`${BASE}/`)).text())?.[1] ?? '';
assert.ok(DEPLOYMENT, 'the app was built without NEXT_DEPLOYMENT_ID, which Vercel sets');
const BUILD = (await (await fetch(`${BASE}/api/build`)).text()).trim();

interface Asked { path: string; from: number; to: number | null; cut: boolean; bytes: number }
/** The app as deployed, and what was asked of it. `tag` names the build: a later deploy has another. `rate` is each file's bytes a second, `heavy` that of the 3D cube's large one, `worker` a script put before the service worker's. */
interface Site { url: string; asked: Asked[]; tag: string; renamed: (name: string) => boolean; delay: number; rate: number; heavy: number; worker: string; close(): void }

const isLoader = (name: string) => name.startsWith('turbopack-worker');

const fetched = new Map<string, Promise<{ status: number; headers: Record<string, string>; body: Buffer }>>();
function original(path: string, headers: Record<string, string>) {
  const key = `${path} ${JSON.stringify(headers)}`;
  if (!fetched.has(key)) {
    fetched.set(key, fetch(`${BASE}${path}`, { headers, redirect: 'manual' }).then(async (response) => {
      const kept: Record<string, string> = {};
      for (const name of ['content-type', 'cache-control', 'location', 'vary', 'service-worker-allowed']) if (response.headers.get(name)) kept[name] = response.headers.get(name)!;
      return { status: response.status, headers: kept, body: Buffer.from(await response.arrayBuffer()) };
    }));
  }
  return fetched.get(key)!;
}

async function site(): Promise<Site> {
  const state: Site = { url: '', asked: [], tag: '', renamed: () => true, delay: 0, rate: Infinity, heavy: Infinity, worker: '', close: () => server.close() };
  const server = createServer(async (request, response: ServerResponse) => {
    const { tag, renamed } = state;
    const path = request.url!;
    const asked: Asked = { path, from: performance.now(), to: null, cut: false, bytes: 0 };
    state.asked.push(asked);
    response.on('close', () => { asked.to = performance.now(); asked.cut = !response.writableFinished; });
    try {
      const name = /\/_next\/static\/chunks\/([^/?]+)\.(?:js|css)/.exec(path)?.[1];
      const inner = name && tag && name.endsWith(tag) ? name.slice(0, -tag.length) : name;
      // A file of another build than the one deployed is gone.
      if (name && inner && (renamed(inner) && tag !== '') !== (inner !== name)) { response.writeHead(404).end(); return; }
      const sent: Record<string, string> = {};
      for (const header of ['rsc', 'next-router-prefetch', 'next-router-segment-prefetch', 'next-router-state-tree', 'next-url', 'accept']) if (request.headers[header]) sent[header] = String(request.headers[header]);
      const found = await original(name ? path.replace(name, inner!) : path, sent);
      let { body } = found;
      if (/html|javascript|css|json|x-component|text\/plain/.test(found.headers['content-type'] ?? '')) {
        let text = body.toString('utf8');
        // The router's data comes in pieces that can part a name.
        if (tag && path[1] !== '_') text = text.replaceAll('"])</script><script>self.__next_f.push([1,"', '');
        // Another deployment's id is as long: the router's data tells the length of the head script, which has it.
        if (tag) text = text.replace(/(static\/chunks\/)([\w.~-]+)(\.(?:js|css))/g, (all, folder: string, file: string, end: string) => (renamed(file) ? `${folder}${file}${tag}${end}` : all)).replaceAll(BUILD, `${BUILD}${tag}`).replaceAll(DEPLOYMENT, `${DEPLOYMENT.slice(0, -tag.length)}${tag}`);
        // Every script says which build it is of; a worker's loader may be of several (Turbopack makes the same one).
        if (name && path.includes('.js') && !isLoader(name)) text = `(self.__builds??=new Set).add(${JSON.stringify(renamed(inner!) ? tag : 'same')});${text}`;
        // Another deploy's service worker is another file, and says which it is.
        if (path === '/sw.js') text = `${state.worker}\n${text}`;
        if (path === '/sw.js') text += `\nself.addEventListener('message', ({ data, ports }) => { if (data === 'which') ports[0].postMessage(${JSON.stringify(tag)}); });`;
        body = Buffer.from(text);
      }
      asked.bytes = body.length;
      const { delay } = state;
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      response.writeHead(found.status, { ...found.headers, 'content-length': body.length });
      const rate = name && body.length > 450_000 ? Math.min(state.rate, state.heavy) : state.rate;
      if (rate === Infinity) { response.end(body); return; }
      for (let at = 0; at < body.length && !response.destroyed; at += rate / 20) {
        response.write(body.subarray(at, at + rate / 20));
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      response.end();
    } catch { response.destroy(); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.url = `http://localhost:${(server.address() as AddressInfo).port}`;
  return state;
}

/** Counts what WebGL draws, and what threw. */
function watchPage() {
  const w = window as unknown as { __drawn: number };
  w.__drawn = 0;
  for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!type) continue;
    for (const name of ['drawArrays', 'drawElements'] as const) {
      const draw = type.prototype[name] as (...args: unknown[]) => void;
      (type.prototype as unknown as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) { w.__drawn += 1; return draw.apply(this, args); };
    }
  }
}

/** What each page still loads. */
const underWay = new WeakMap<Page, Set<Request>>();
/** Until a page loads nothing for a moment: Safari ends what is on its way as a page is left, and tells the page that its files failed. */
async function rest(page: Page) {
  for (let still = 0, looks = 0; still < 5 && looks < 100; looks++) {
    await page.waitForTimeout(100);
    still = [...underWay.get(page)!].some((request) => /\/_next\/static\/|_rsc=/.test(request.url())) ? 0 : still + 1;
  }
}

/** The case under way, and the pages each opened. */
const running = new AsyncLocalStorage<string>();
const opened = new Map<string, Page[]>();

/** What a page did and when, told only of a case that failed: did its answer come, is it busy or does it wait. */
const marks = new WeakMap<Page, string[]>();
/** A case's devices: the folder of each one's browser, which its processes name, and its server. */
const devices = new Map<string, { app: Site; context: BrowserContext; profile: string }[]>();
function noteMarks(page: Page) {
  const noted: string[] = [];
  marks.set(page, noted);
  const from = performance.now();
  const mark = (what: string) => { noted.push(`${Math.round(performance.now() - from)} ${what}`); };
  const short = (url: string) => url.replace(/^http:\/\/localhost:\d+/, '').slice(0, 90);
  page.on('request', (request) => { if (request.isNavigationRequest()) mark(`ask ${short(request.url())}`); });
  page.on('response', (response) => { if (response.request().isNavigationRequest()) mark(`answer ${response.status()}${response.fromServiceWorker() ? ' by the service worker' : ''}`); });
  page.on('requestfailed', (request) => mark(`failed ${short(request.url())} ${request.failure()?.errorText ?? ''}`));
  page.on('framenavigated', (frame) => mark(`nav ${short(frame.url())}`));
  page.on('domcontentloaded', () => mark('dcl'));
  page.on('load', () => mark('load'));
  page.on('worker', (worker) => { mark('worker'); worker.on('close', () => mark('worker closed')); });
  page.on('console', (message) => { if (!message.text().includes('was preloaded')) mark(`console ${message.text().slice(0, 100)}`); });
  page.on('pageerror', (error) => mark(`threw ${error.message.slice(0, 100)}`));
  page.on('crash', () => mark('crashed'));
}

const within = <T,>(ms: number, asked: Promise<T>) => Promise.race([asked.catch((error: unknown) => `no: ${String(error).slice(0, 150)}`), new Promise<string>((resolve) => { setTimeout(resolve, ms, `no answer in ${ms / 1000} s`); })]);
/** The processor time of the processes that draw a device's pages, in seconds since each began (Chromium's). */
function drawing(profile: string) {
  const all = execFileSync('ps', ['-axww', '-o', 'pid=,ppid=,time=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((line) => {
    const [pid, parent, time, ...args] = line.trim().split(/\s+/);
    return { pid, parent, time, args: args.join(' ') };
  });
  // The browser names its folder; those it began, or that these did, are its own.
  const own = new Set(all.filter(({ args }) => args.includes(profile)).map(({ pid }) => pid));
  for (let before = 0; before < own.size;) {
    before = own.size;
    for (const { pid, parent } of all) if (own.has(parent)) own.add(pid);
  }
  return new Map(all.filter(({ pid, args }) => own.has(pid) && args.includes('--type=renderer')).map(({ pid, time, args }) => [`${pid} (client ${/--renderer-client-id=(\d+)/.exec(args)?.[1] ?? '?'})`, time.split(/[:-]/).reduce((sum, part) => sum * 60 + Number(part), 0)] as const));
}
/** How a failed case's pages, their requests, the browser's processes, the locks and the service worker stand. */
async function standing(name: string) {
  for (const { app, context, profile } of devices.get(name) ?? []) {
    const before = drawing(profile);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const used = [...drawing(profile)].map(([process, seconds]) => `${process}: ${(seconds - (before.get(process) ?? 0)).toFixed(1)} s`);
    console.error(`  in 5 s the processes that draw used: ${used.join(', ') || 'not known'}`);
    console.error(`  open at the server: ${JSON.stringify(app.asked.filter(({ to }) => to === null).map(({ path }) => path))}; service workers: ${JSON.stringify(await Promise.all(context.serviceWorkers().map((worker) => within(3000, worker.evaluate(() => {
      const scope = self as unknown as { registration: { active: { state: string } | null; waiting: unknown; installing: unknown } };
      return `answers, active ${scope.registration.active?.state}, waiting ${!!scope.registration.waiting}, installing ${!!scope.registration.installing}`;
    })))))}`);
    for (const page of context.pages()) {
      const locks = await within(3000, page.evaluate(() => navigator.locks?.query().then(({ held, pending }) => JSON.stringify({ held: held?.map((lock) => lock.name), pending: pending?.map((lock) => lock.name) }))));
      console.error(`  page ${page.url()}: locks ${locks}; still asked for: ${JSON.stringify([...underWay.get(page) ?? []].map((request) => request.url().slice(-80)))}\n    ${(marks.get(page) ?? []).slice(-40).join('\n    ')}`);
    }
  }
}

interface Device { app: Site; context: BrowserContext; page: Page; errors: string[] }
/**
 * A device of its own: a browser with a profile on disk, as people have. A
 * context without one is a private window; WebKit's has no HTTP cache, and
 * loses what the service worker kept when the machine runs short of memory
 * (seen on a Mac that was swapping: every context's caches gone at once).
 */
async function device(browser: Browser, locale = 'en-US', script?: () => void, args: string[] = []): Promise<Device> {
  const app = await site();
  const profile = mkdtempSync(join(tmpdir(), 'offline-pages-'));
  const context = await browser.browserType().launchPersistentContext(profile, { locale, viewport: PHONE, args });
  context.on('close', () => rmSync(profile, { recursive: true, force: true, maxRetries: 5 }));
  context.setDefaultTimeout(15_000);
  await context.addInitScript(watchPage);
  if (script) await context.addInitScript(script);
  const errors: string[] = [];
  const name = running.getStore();
  if (name) devices.set(name, [...(devices.get(name) ?? []), { app, context, profile }]);
  context.on('page', (page) => {
    noteMarks(page);
    page.on('pageerror', (error) => {
      // WebKit's words for a link's RSC payload that did not come, as none does offline (docs/deploys.md) or once the page is left.
      if (!/[?&]_rsc=\S+ due to access control checks/.test(error.message)) errors.push(`${page.url().slice(app.url.length)}: ${error.message}`);
    });
    if (name) opened.set(name, [...(opened.get(name) ?? []), page]);
    const loading = new Set<Request>();
    underWay.set(page, loading);
    page.on('request', (request) => {
      if (request.isNavigationRequest()) loading.clear();
      loading.add(request);
    });
    page.on('requestfinished', (request) => loading.delete(request));
    page.on('requestfailed', (request) => loading.delete(request));
  });
  const page = await context.newPage();
  return { app, context, page, errors };
}
const finish = async ({ app, context }: Device) => { await context.close(); app.close(); };

/** Until nothing has been asked of the app for a while: whatever is kept ahead has come. */
async function quiet(app: Site, ms = 7000) {
  const begun = performance.now();
  for (;;) {
    const last = Math.max(begun, ...app.asked.map(({ from, to }) => Math.max(from, to ?? Infinity)));
    if (performance.now() - last > ms) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
const listAsked = (app: Site, from = 0) => app.asked.slice(from).filter(({ path }) => path.startsWith(LIST));
const keptPages = (page: Page) => page.evaluate(async (name) => {
  if (!await caches.has(name)) return [];
  return (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname).filter((path) => !path.startsWith('/_next/')).sort();
}, PAGES_CACHE);
const inLanguage = (locale: Locale) => OFFLINE_PATHS.map((path) => localePath(path, locale)).sort();

/** Until the pages of a language, and no others, are kept as the build deployed has them; a minute is four times what it takes, so more tells of a fault or of a machine with no time for the browser. */
async function allKept(page: Page, app: Site, locale: Locale) {
  const wanted = JSON.stringify(inLanguage(locale).map((path) => [path, `${BUILD}${app.tag}`]));
  const kept = () => page.evaluate(async (name) => {
    if (!await caches.has(name)) return [];
    const cache = await caches.open(name);
    const pages = (await cache.keys()).filter(({ url }) => !url.includes('/_next/'));
    return (await Promise.all(pages.map(async (request) => [new URL(request.url).pathname, (await cache.match(request))?.headers.get('x-build') ?? '']))).sort(([a], [b]) => (a < b ? -1 : 1));
  }, PAGES_CACHE);
  for (const end = performance.now() + 60_000; JSON.stringify(await kept()) !== wanted;) {
    assert.ok(performance.now() < end, `not all kept after a minute, only ${JSON.stringify(await kept())}`);
    await page.waitForTimeout(500);
  }
  await quiet(app, 1500);
}
/** A page opened, the service worker in charge, and what is kept ahead come. */
async function visit(page: Page, app: Site, path: string, locale: Locale = 'en') {
  await page.goto(`${app.url}${path}`);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await allKept(page, app, locale);
}

/** Until React has the page: a language chosen before is lost. (It marks the elements before it takes the page over.) */
const canChoose = (page: Page) => page.waitForFunction(() => {
  const select = document.querySelector('[data-ui="Select"] select') as unknown as Record<string, { return: unknown; stateNode: { current: { memoizedState: { isDehydrated: boolean } } } }>;
  let fiber = select[Object.keys(select).find((name) => name.startsWith('__reactFiber')) ?? ''];
  while (fiber?.return) fiber = fiber.return as typeof fiber;
  return fiber?.stateNode.current.memoizedState.isDehydrated === false;
});

const at = (page: Page, app: Site) => page.url().slice(app.url.length) || '/';
/** Full Solve's button opens Stats, the others' their records. */
const RECORDS = '#header-actions a:is([href$="/records"], [href$="/solve/cfop/stats"])';

/** A 3D cube is on the page and WebGL has drawn. */
const cubeDrawn = (page: Page) => page.waitForFunction(() => (window as unknown as { __drawn: number }).__drawn > 0 && document.querySelector('twisty-player') !== null);

/** The time runs: not the inspection, which the first press may only start. */
const timing = (page: Page) => page.evaluate(() => document.documentElement.hasAttribute('data-timer-focus') && document.querySelector('main [data-ui="SolveFrame"][data-stage="timing"]') !== null);
async function startTimer(page: Page) {
  for (let press = 0; press < 3 && !await timing(page); press++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(900);
    await page.keyboard.up('Space');
    await page.waitForTimeout(300);
  }
  assert.ok(await timing(page), 'the timer did not start');
}

/** The page is the one asked for, in the language, and does its work. */
async function works(page: Page, app: Site, path: string, locale: Locale, solves: boolean) {
  const what = path.replace(/^\/(?:de|ja|es|fr|vi|th|zh-hans|zh-hant)(?=\/|$)/, '') || '/';
  assert.equal(at(page, app), path);
  await page.waitForFunction((value) => document.documentElement.lang === value, locale);
  if (what === '/') { await page.locator('[data-ui="Select"] select').first().waitFor(); await rest(page); return; }
  if (/^\/(?:pll|oll|f2l)$/.test(what)) {
    const list = what.slice(1) as 'pll' | 'oll' | 'f2l';
    await page.locator('main h1', { hasText: MESSAGES[locale][`${list}.grid.title`] }).waitFor();
    await page.locator('[data-ui$="Grid.case"]').nth(20).waitFor({ state: 'attached' });
    await rest(page);
    if (!solves) return;
    // Its labels: one with a case is still what it shows after a load, one without gives way to every case, and every case comes back.
    const choose = async (label: string) => {
      await live(page, '[data-ui="ShowLabelMenu.button"]');
      await page.locator('[data-ui="ShowLabelMenu.button"]').click();
      await page.locator(`[data-ui="ShowLabelMenu"] [data-label="${label}"]`).click();
    };
    const cases = page.locator('[data-ui$="Grid.case"]');
    /** Gives the first case the label, or takes it off. */
    const press = async () => {
      await choose('learning');
      await page.locator('[data-ui="ListTools.choose"]').click();
      await cases.first().locator('[role="checkbox"]').click();
      await page.locator('[data-ui="LabelPickingBar.done"]').click();
    };
    await choose('learning');
    await page.locator('[data-ui="NoCases"]').waitFor();
    await page.reload();
    await cases.nth(20).waitFor({ state: 'attached' });
    await rest(page);
    await press();
    await cases.nth(1).waitFor({ state: 'detached' });
    await page.reload();
    await cases.nth(20).waitFor({ state: 'detached' });
    await cases.first().locator('a').waitFor();
    assert.equal(await cases.count(), 1, 'the label chosen is not what the list shows after a load');
    await rest(page);
    await press();
    await page.locator('[data-ui="NoCases"]').waitFor();
    await choose('all');
    await page.locator('[data-ui$="Grid.case"]').nth(20).waitFor({ state: 'attached' });
    await rest(page);
    return;
  }
  // A scramble or a setup of face turns, made by the worker.
  await page.waitForFunction(() => (document.querySelector('[data-ui="ScrambleMoves"]:not(.tc-ghosts *)')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5);
  await cubeDrawn(page);
  const builds = await Promise.all(page.workers().map((worker) => worker.evaluate(() => [...(self as unknown as { __builds: Set<string> }).__builds])));
  const own = await page.evaluate(() => [...(self as unknown as { __builds: Set<string> }).__builds]);
  assert.equal(new Set([...own, ...builds.flat()]).size, 1, `files of more than one build: ${JSON.stringify([own, builds])}`);
  if (!solves) { await rest(page); return; }
  const kept = () => page.evaluate(() => Object.keys(localStorage).map((key) => localStorage.getItem(key)!.length).reduce((a, b) => a + b, 0));
  const before = await kept();
  if (what.startsWith('/solve/')) assert.equal(await page.locator(RECORDS).count(), 0, 'a record before the first solve');
  await startTimer(page);
  await page.waitForTimeout(600);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-timer-focus'));
  if (what.startsWith('/solve/')) {
    await page.locator(RECORDS).waitFor();
    await rest(page);
    await page.reload();
    await page.locator(RECORDS).waitFor();
    await cubeDrawn(page);
  } else {
    await page.locator('[data-practice] .tc-next').waitFor();
    await rest(page);
    assert.ok(await kept() > before + 40, 'the practice time was not kept');
    await page.reload();
    await page.locator('[data-ui="ScrambleMoves"]:not(.tc-ghosts *)').waitFor();
    await cubeDrawn(page);
    assert.ok(await kept() > before + 40, 'the practice time was gone after a load');
  }
  await rest(page);
}

/** A press on the timer without moves going anywhere: the empty foot of the page. */
const pressNothing = (page: Page) => page.mouse.click(4, PHONE.height - 4);

const cases: Record<string, (browser: Browser) => Promise<void>> = {
  /** What was asked for: the top page opened once, then a new tab offline, and a press. */
  async 'a new tab, by a press'(browser) {
    const { app, context, page, errors } = await device(browser);
    await visit(page, app, '/');
    await page.close();
    await context.setOffline(true);
    for (const path of OFFLINE_PATHS.slice(1)) {
      const tab = await context.newPage();
      await tab.goto(`${app.url}/`);
      await works(tab, app, '/', 'en', false);
      if (path.endsWith('/random')) {
        await tab.locator(`a[href="${path.replace('/random', '')}"]`).filter({ visible: true }).first().click();
        await tab.waitForURL(`${app.url}${path.replace('/random', '')}`);
        await tab.locator('main h1').first().waitFor();
        await rest(tab);
      }
      await tab.locator(`a[href="${path}"]`).filter({ visible: true }).first().click();
      await tab.waitForURL(`${app.url}${path}`);
      await works(tab, app, path, 'en', false);
      await tab.close();
    }
    assert.deepEqual(errors, []);
    await finish({ app, context, page, errors });
  },
  /** By their address, each used to the end: a time made is there after a load. */
  async 'a new tab, by address'(browser) {
    const { app, context, page, errors } = await device(browser);
    await visit(page, app, '/');
    await page.close();
    await context.setOffline(true);
    for (const path of OFFLINE_PATHS) {
      const tab = await context.newPage();
      await tab.goto(`${app.url}${path}`);
      await works(tab, app, path, 'en', true);
      await tab.close();
    }
    // Not kept: the top page, at its own URL. So does a case pressed in a list.
    const tab = await context.newPage();
    for (const path of ['/pll/T', '/stats', '/oll?x=1']) {
      await tab.goto(`${app.url}${path}`);
      await works(tab, app, '/', 'en', false);
    }
    await tab.goto(`${app.url}/pll`);
    await works(tab, app, '/pll', 'en', false);
    await tab.locator('a[href="/pll/T"]').first().click();
    await tab.waitForURL(`${app.url}/`);
    await works(tab, app, '/', 'en', false);
    assert.deepEqual(errors, []);
    await finish({ app, context, page, errors });
  },
  /** From a case's page, in Japanese: that language only. After a change of language, the new one only. */
  async 'the language read, from any page'(browser) {
    const { app, context, page, errors } = await device(browser, 'ja-JP');
    await visit(page, app, '/ja/pll/T', 'ja');
    assert.deepEqual(await keptPages(page), inLanguage('ja'));
    await context.setOffline(true);
    const tab = await context.newPage();
    for (const path of ['/ja', '/ja/solve/cfop', '/ja/oll', '/f2l/random']) {
      await tab.goto(`${app.url}${path}`);
      await works(tab, app, path, 'ja', false);
    }
    // Another language's address leads to the copy that is here.
    await tab.goto(`${app.url}/fr/pll`);
    await works(tab, app, '/ja/pll', 'ja', false);
    await tab.close();
    await context.setOffline(false);
    await page.goto(`${app.url}/ja`);
    await canChoose(page);
    await page.locator('[data-ui="Select"] select').first().selectOption('fr');
    await page.waitForURL(`${app.url}/fr`);
    await rest(page);
    await visit(page, app, '/fr/pll', 'fr');
    assert.deepEqual(await keptPages(page), inLanguage('fr'));
    // WebKit draws the Language choice's Tiếng Việt with a font of its own, which a case's page does not bring.
    assert.deepEqual(errors.filter((error) => !/^\/ja: (?:Response served by service worker is an error|Cannot load \.)$/.test(error)), []);
    await finish({ app, context, page, errors });
  },
  /** Every language can be chosen without a connection, on a page opened there too. */
  async 'a language chosen offline'(browser) {
    const { app, context, page, errors } = await device(browser);
    await page.goto(`${app.url}/`);
    await page.waitForTimeout(3000);
    const early = app.asked.filter(({ path }) => path.includes('/media/words.')).map(({ path }) => path.split('/').pop()!.split('.')[1]);
    assert.deepEqual(early, ['en'], 'another language\'s words came before the page was quiet');
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await allKept(page, app, 'en');
    await page.close();
    await context.setOffline(true);
    const tab = await context.newPage();
    await tab.goto(`${app.url}/`);
    await canChoose(tab);
    for (const locale of [...LOCALES.slice(1), 'en'] as const) {
      await tab.locator('[data-ui="Select"] select').first().selectOption(locale);
      await works(tab, app, '/', locale, false);
    }
    // Vietnamese has a font file of its own, not kept for a page in English: the device's font draws it.
    assert.deepEqual(errors.filter((error) => !/^\/: (?:Response served by service worker is an error|Cannot load \.)$/.test(error)), []);
    await finish({ app, context, page, errors });
  },
  /** A deploy after the pages were kept: the kept ones go on with their own files; a day later they are the new build's. */
  async 'a deploy, never two builds in a page'(browser) {
    const { app, context, page, errors } = await device(browser);
    await visit(page, app, '/');
    // Loaded whole too: a day later the one kept ahead is the later one.
    await page.goto(`${app.url}/solve/cfop`);
    await works(page, app, '/solve/cfop', 'en', false);
    // The worker's loader keeps its name, as it does from one real deploy to the next: only its URL's '#' tells the builds apart.
    app.renamed = (name) => !isLoader(name);
    app.tag = '-later';
    // Opened on the new build: this page and its files are the new build's, the rest the earlier one's.
    await page.goto(`${app.url}/solve/cross`);
    await works(page, app, '/solve/cross', 'en', false);
    let from = app.asked.length;
    await quiet(app);
    assert.deepEqual(listAsked(app, from).map(({ path }) => path), [], 'the pages were kept again the same day');
    const offline = async () => {
      await context.setOffline(true);
      const tab = await context.newPage();
      const seen: string[] = [];
      for (const path of ['/solve/cross', '/solve/cfop', '/pll/random']) {
        await tab.goto(`${app.url}${path}`);
        await works(tab, app, path, 'en', false);
        seen.push(await tab.evaluate(() => [...(self as unknown as { __builds: Set<string> }).__builds].join()));
      }
      await tab.close();
      await context.setOffline(false);
      return seen;
    };
    assert.deepEqual(await offline(), ['-later', '', '']);
    // A day on.
    await page.evaluate(async (name) => {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = (await cache.match(request))!;
        if (!response.headers.has('x-at')) continue;
        const headers = new Headers(response.headers);
        headers.set('x-at', String(Date.now() - 25 * 60 * 60 * 1000));
        await cache.put(request, new Response(await response.arrayBuffer(), { headers }));
      }
    }, PAGES_CACHE);
    from = app.asked.length;
    await visit(page, app, '/');
    assert.equal(listAsked(app, from).length, 1);
    assert.deepEqual(await offline(), ['-later', '-later', '-later']);
    const files = await page.evaluate(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname).filter((path) => /chunks/.test(path)), PAGES_CACHE);
    assert.deepEqual(files.filter((path) => !path.includes('-later.') && !isLoader(path.split('/').pop()!)), [], 'the earlier build\'s files stayed');
    assert.deepEqual(errors, []);
    await finish({ app, context, page, errors });
  },
  /**
   * Chromium dropped what it read of the cache through the worker when the
   * worker's garbage was collected before the end: the page lost scripts that
   * were on the device, and offline it stayed without them. Collected without a
   * break here, one page in 150 did; one in five or so where each file is
   * longer on its way to the page, as with a request of the page's looked at by
   * this script (none is: that one is looked for makes all of them wait).
   */
  async 'the worker\'s memory tidied up as it answers'(browser) {
    const { app, context, page, errors } = await device(browser, 'en-US', undefined, ['--js-flags=--expose-gc']);
    app.worker = `self.collected = 0;
      let until = 0;
      addEventListener('fetch', () => { until = Date.now() + 250; });
      setInterval(() => { if (Date.now() < until) { gc(); self.collected += 1; } }, 2);`;
    await context.route('http://nowhere.test/**', (route) => route.abort());
    await page.goto(`${app.url}/`);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.goto(`${app.url}/solve/cross`);
    // Everything a page asks for is on the device then, what it loads once quiet too.
    await allKept(page, app, 'en');
    await rest(page);
    await context.setOffline(true);
    const lost: string[] = [];
    for (let time = 1; time <= 12; time++) {
      await Promise.all([1, 2, 3, 4].map(async (nth) => {
        const tab = await context.newPage();
        await (await context.newCDPSession(tab)).send('Emulation.setCPUThrottlingRate', { rate: 3 });
        tab.on('requestfailed', (request) => { if (request.url().includes('/_next/static/')) lost.push(`page ${time}.${nth}: ${new URL(request.url()).pathname} ${request.failure()?.errorText}`); });
        await tab.goto(`${app.url}/solve/cross`);
        await rest(tab);
        await tab.close();
      }));
      assert.deepEqual(lost, [], 'files on the device did not reach the page');
    }
    assert.ok(await context.serviceWorkers()[0].evaluate(() => (self as unknown as { collected: number }).collected) > 100, 'the worker\'s memory was hardly tidied up');
    assert.deepEqual(errors, []);
    await finish({ app, context, page, errors });
  },
  /**
   * The first page after a deploy that changed the service worker, on a line
   * that takes a while: Safari cut off what the earlier worker was answering as
   * the new one took over, and the page had no cube until it loaded itself anew.
   */
  async 'a deploy with another service worker'(browser) {
    const { app, context, page: before, errors } = await device(browser);
    const which = (page: Page) => page.evaluate(() => new Promise<string>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }) => resolve(data as string);
      navigator.serviceWorker.controller!.postMessage('which', [port2]);
    }));
    const until = async (is: () => Promise<boolean>, or: string) => {
      for (const end = performance.now() + 20_000; !await is();) {
        assert.ok(performance.now() < end, or);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    };
    await visit(before, app, '/');
    assert.equal(await which(before), '');
    await before.close();
    app.tag = '-later';
    app.rate = 600_000;
    // All else has come long before: the page is quiet, but for this file.
    app.heavy = 40_000;
    const from = app.asked.length;
    const page = await context.newPage();
    // Not by asking the worker: Chromium puts off its look for a new one with each word to the one it has.
    await page.addInitScript(() => navigator.serviceWorker.addEventListener('controllerchange', () => { document.documentElement.dataset.changed = 'yes'; }));
    const changed = () => page.evaluate(() => document.documentElement.dataset.changed === 'yes');
    await page.goto(`${app.url}/f2l/F2L-13`);
    const large = () => app.asked.slice(from).find(({ path, bytes }) => path.includes('/chunks/') && bytes > 450_000);
    for (const end = performance.now() + 30_000; !large()?.to;) {
      assert.ok(performance.now() < end, 'the 3D cube\'s file did not come');
      if (large()) assert.equal(await changed(), false, 'the new worker took over while a file was on its way');
      await page.waitForTimeout(250);
    }
    await cubeDrawn(page);
    assert.deepEqual(app.asked.slice(from).filter(({ path, cut }) => cut && path.startsWith('/_next/')).map(({ path }) => path), [], 'files were cut off');
    assert.equal(app.asked.slice(from).filter(({ path }) => path === '/f2l/F2L-13').length, 1, 'the page was loaded again');
    app.rate = app.heavy = Infinity;
    await until(changed, 'the new worker never took over');
    assert.equal(await which(page), '-later');
    // Left before it was quiet: the new worker comes to be in charge at the next visit.
    app.tag = '-newest';
    await page.goto(`${app.url}/pll`);
    await until(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting), 'no new worker came');
    await page.close();
    const next = await context.newPage();
    await next.goto(`${app.url}/pll`);
    await until(() => next.evaluate(async () => {
      const all = await navigator.serviceWorker.getRegistration();
      return !all?.waiting && all?.active === navigator.serviceWorker.controller;
    }), 'the new worker did not take over at the next visit');
    assert.equal(await which(next), '-newest');
    assert.deepEqual(errors, []);
    await finish({ app, context, page, errors });
  },
  /** What comes when: after the page is quiet, one at a time, a press stops it; then nothing twice. */
  async 'behind everything else'(browser) {
    const { app, context, page } = await device(browser);
    await page.goto(`${app.url}/`);
    const loaded = performance.now();
    while (listAsked(app).length === 0 && performance.now() - loaded < 20_000) await page.waitForTimeout(50);
    assert.equal(listAsked(app).length, 1, 'nothing was kept');
    assert.ok(listAsked(app)[0].from - loaded > 5000, `began ${Math.round(listAsked(app)[0].from - loaded)} ms after the load`);
    const first = app.asked.indexOf(listAsked(app)[0]);
    // A slow answer on its way as somebody presses.
    app.delay = 1200;
    while (app.asked.slice(first).filter(({ to }) => to === null).length === 0) await page.waitForTimeout(20);
    await page.waitForTimeout(150);
    const pressed = app.asked.length;
    await pressNothing(page);
    await page.waitForTimeout(600);
    assert.ok(app.asked[pressed - 1].cut, 'a press left a request on its way');
    await page.waitForTimeout(1900);
    assert.deepEqual(app.asked.slice(pressed).map(({ path }) => path), [], 'a request sooner than three seconds after a press');
    app.delay = 60;
    await allKept(page, app, 'en');
    const kept = app.asked.slice(first).sort((a, b) => a.from - b.from);
    for (const [index, { from, path }] of kept.entries()) if (index > 0) assert.ok(from >= kept[index - 1].to! - 1, `${path} was asked for beside ${kept[index - 1].path}`);
    assert.deepEqual(await keptPages(page), inLanguage('en'));
    const twice = kept.filter(({ cut }) => !cut).map(({ path }) => path).filter((path, index, all) => all.indexOf(path) !== index);
    assert.deepEqual(twice, []);
    // Nor what the page itself had brought, by whatever URL.
    const files = app.asked.filter(({ cut, path }) => !cut && path.startsWith('/_next/static/')).map(({ path }) => path.split('?')[0]);
    assert.deepEqual(files.filter((path, index) => files.indexOf(path) !== index), [], 'files the page had were fetched again');
    // Again the same day: the page's own requests only.
    const from = app.asked.length;
    await page.goto(`${app.url}/pll`);
    await quiet(app);
    assert.deepEqual(listAsked(app, from), []);
    // Nor a word of an account or an answer of the server's.
    const urls = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname)))).flat());
    assert.deepEqual(urls.filter((path) => /^\/(?:account|auth|api)\b/.test(path)), []);
    await context.close();
    app.close();
  },
  /** While a solve is timed, however long; it begins after. */
  async 'not while a solve is timed'(browser) {
    const { app, context, page, errors } = await device(browser);
    await page.goto(`${app.url}/solve/cfop`);
    await page.waitForFunction(() => (document.querySelector('[data-ui="ScrambleMoves"]:not(.tc-ghosts *)')?.textContent?.length ?? 0) > 20);
    await startTimer(page);
    await page.waitForTimeout(12_000);
    assert.ok(await timing(page), 'the timer stopped by itself');
    assert.deepEqual(listAsked(app), []);
    await page.keyboard.press('Space');
    for (let waited = 0; waited < 60 && listAsked(app).length === 0; waited++) await page.waitForTimeout(500);
    assert.equal(listAsked(app).length, 1, 'nothing was kept after the solve');
    await finish({ app, context, page, errors });
  },
  /** While a cube connects: here it takes its time. */
  async 'not while a cube connects'(browser) {
    const { app, context, page, errors } = await device(browser, 'en-US', () => {
      const w = window as unknown as { __asked: boolean; __fail: () => void };
      const gatt = { connected: false, disconnect() {}, connect: () => new Promise((_, reject) => { w.__asked = true; w.__fail = () => reject(new DOMException('Gone', 'NetworkError')); }) };
      const cube = Object.assign(new EventTarget(), { name: 'GoCube_slow', id: 'slow-gocube', gatt });
      Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => cube, getAvailability: async () => true } });
      localStorage.setItem('cfop:smart-cube:v1', JSON.stringify({ webBrand: 'gocube', verified: true }));
    });
    await page.goto(`${app.url}/solve/cfop`);
    await page.locator('[data-ui="CubeConnection"]').click();
    await page.waitForFunction(() => (window as unknown as { __asked?: boolean }).__asked === true);
    await page.waitForTimeout(11_000);
    assert.deepEqual(listAsked(app), []);
    await page.evaluate(() => (window as unknown as { __fail: () => void }).__fail());
    for (let waited = 0; waited < 40 && listAsked(app).length === 0; waited++) await page.waitForTimeout(500);
    assert.equal(listAsked(app).length, 1, 'nothing was kept once the cube had not connected');
    await finish({ app, context, page, errors });
  },
  /** Save-Data, a line the browser calls slow, and one that turns out so (Safari tells of neither). */
  async 'not where data is dear'(browser) {
    await Promise.all([{ saveData: true, effectiveType: '4g' }, { saveData: false, effectiveType: '3g' }].map(async (connection) => {
      const { app, context, page, errors } = await device(browser);
      await context.addInitScript((value) => { Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => value }); }, connection);
      await page.goto(`${app.url}/`);
      await quiet(app, 10_000);
      assert.deepEqual(listAsked(app), [], JSON.stringify(connection));
      await finish({ app, context, page, errors });
    }));
    // Few bytes a second; then a long wait for each answer.
    await Promise.all([{ rate: 40_000, delay: 0, most: 2 }, { rate: Infinity, delay: 250, most: 4 }].map(async ({ rate, delay, most }) => {
      const { app, context, page, errors } = await device(browser);
      await page.goto(`${app.url}/`);
      Object.assign(app, { rate, delay });
      await quiet(app, 10_000);
      assert.equal(listAsked(app).length, 1, 'nothing was begun');
      const asked = app.asked.slice(app.asked.indexOf(listAsked(app)[0])).map(({ path }) => path);
      assert.ok(asked.length <= most, `it went on over a slow line: ${asked.join(' ')}`);
      await finish({ app, context, page, errors });
    }));
  },
  /** After a deploy many files are not at the edge yet: long waits among quick answers are no slow line. */
  async 'a file or two that take long'(browser) {
    const { app, context, page, errors } = await device(browser);
    await page.goto(`${app.url}/`);
    let every = 0;
    Object.defineProperty(app, 'delay', { get: () => (every++ % 3 === 0 ? 5 : 400) });
    await allKept(page, app, 'en');
    assert.deepEqual(await keptPages(page), inLanguage('en'));
    await finish({ app, context, page, errors });
  },
  /** A day after, only what a deploy changed is fetched, beside the pages. */
  async 'only what changed'(browser) {
    const { app, context, page, errors } = await device(browser);
    await visit(page, app, '/');
    const all = app.asked.filter(({ path }) => path.startsWith('/_next/static/chunks/')).map(({ path }) => path);
    const html = await (await fetch(`${app.url}/solve/cfop`)).text();
    // One script the timers name and the top page does not.
    const top = await (await fetch(`${app.url}/`)).text();
    const changed = [...html.matchAll(/static\/chunks\/([\w.~-]+)\.js/g)].map(([, name]) => name).find((name) => !top.includes(name) && all.some((path) => path.includes(name)))!;
    // And, as in every deploy, the ones the build's id is written in; a new name changes the files that name it too.
    const { all: every } = await (await fetch(`${app.url}${LIST}`)).json() as { all: string[] };
    const texts = await Promise.all(every.map(async (path) => [path.split('/').pop()!.replace(/\.\w+$/, ''), await (await fetch(`${app.url}${path}`)).text()] as const));
    const renamed = new Set([changed, ...texts.filter(([, text]) => text.includes(BUILD)).map(([name]) => name)]);
    for (let before = 0; before < renamed.size;) {
      before = renamed.size;
      for (const [name, text] of texts) if ([...renamed].some((other) => text.includes(`${other}.`))) renamed.add(name);
    }
    app.renamed = (name) => renamed.has(name);
    app.tag = '-later';
    await page.evaluate(async (name) => {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = (await cache.match(request))!;
        if (response.headers.has('x-at')) await cache.put(request, new Response(await response.arrayBuffer(), { headers: { ...Object.fromEntries(response.headers), 'x-at': '1' } }));
      }
    }, PAGES_CACHE);
    const from = app.asked.length;
    await visit(page, app, '/pll');
    const list = app.asked.indexOf(listAsked(app, from)[0]);
    assert.ok(list > 0, 'the pages were not kept anew');
    const again = app.asked.slice(list + 1).map(({ path }) => path.split('?')[0]);
    const files = again.filter((path) => path.startsWith('/_next/'));
    assert.ok(files.includes(`/_next/static/chunks/${changed}-later.js`), 'the changed script was not fetched');
    assert.deepEqual(files.filter((path) => !path.includes('-later.')), [], 'files that had not changed were fetched again');
    assert.equal(new Set(again).size, again.length, 'something was fetched twice');
    assert.deepEqual(again.filter((path) => !path.startsWith('/_next/')).sort(), inLanguage('en'));
    await finish({ app, context, page, errors });
  },
};

/** For a failure: where in this file, and what the case's pages show, so a wait that ran out tells what did not come. */
const linesOf = (error: unknown) => [...(error instanceof Error ? error.stack ?? '' : '').matchAll(/verify-offline-pages\.mts:(\d+)/g)].map(([, line]) => line).join(' < ');
const shown = (name: string) => Promise.all((opened.get(name) ?? []).filter((page) => !page.isClosed()).map((page) => Promise.race([
  page.evaluate(() => ({
    path: location.pathname, ready: document.readyState, lang: document.documentElement.lang,
    controlled: navigator.serviceWorker.controller !== null,
    scramble: document.querySelector('[data-ui="ScrambleMoves"]:not(.tc-ghosts *)')?.textContent ?? null,
    cube: document.querySelector('twisty-player') !== null, drawn: (window as unknown as { __drawn: number }).__drawn,
  })).catch(String),
  new Promise<string>((resolve) => setTimeout(resolve, 5000, 'no answer in 5 s')),
])));

/** No other browser lets a script ask for its garbage to be collected. */
const CHROMIUM_ALONE = ['the worker\'s memory tidied up as it answers'];
const names = Object.keys(cases).filter((name) => only.length === 0 || only.includes(name));
assert.ok(names.length > 0, `no such case: ${only.join(', ')}`);
let failed = 0;
for (const type of [chromium, webkit].filter((engine) => !process.env.ENGINE || engine.name() === process.env.ENGINE)) {
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const left = names.filter((name) => type === chromium || !CHROMIUM_ALONE.includes(name));
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let name = left.shift(); name; name = left.shift()) {
      const from = performance.now();
      opened.delete(name);
      devices.delete(name);
      try {
        await running.run(name, () => cases[name](browser));
        console.log(`ok: ${type.name()}: ${name} (${Math.round((performance.now() - from) / 1000)} s)`);
      } catch (error) {
        failed += 1;
        console.error(`FAILED: ${type.name()}: ${name}: ${error instanceof Error ? error.message.slice(0, 1500) : String(error)}`);
        console.error(`  at lines ${linesOf(error)}; its pages: ${JSON.stringify(await shown(name))}`);
        await standing(name).catch((problem: unknown) => console.error(`  how it stands is not known: ${String(problem)}`));
      }
    }
  }));
  await browser.close();
}
process.exit(failed === 0 ? 0 : 1);
