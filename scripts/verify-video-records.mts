// Run with Node 24, against the built app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   npx playwright install chromium   # once
//   node --import ./scripts/register-src-alias.mjs scripts/verify-video-records.mts [base URL] [--before] [--shots <dir>]
//
// An account with a solve read from a video among its solves (`cfop-video`,
// docs/video-solve.md), the fastest of all and recorded in the middle of
// them. In developer mode it is in the list with its mark, opens, can be
// starred and deleted under its own kind, and is counted nowhere; with
// developer mode off, and for anyone else, there is no sign of it and
// nothing writes it; "Reset everything" deletes it like the rest. `--before`
// is for a build from before there were any (main's): no sign of it, with
// developer mode on too, and the reset deletes it. The solves are made up
// (scripts/evaluation-solves.mjs); nothing reaches a real Supabase.
//
// `--app <folder>` checks the other half, a solve being kept, on the app's
// own web files, made with the reader and the same two variables:
//   CFOP_VIDEO_MODELS=<folder> NEXT_PUBLIC_SUPABASE_URL=... npm run build:ios:web
//   node --import ./scripts/register-src-alias.mjs scripts/verify-video-records.mts --app out
// Each case opens the app afresh and goes straight to the video's screen, so
// no list of solves was read before one is kept: it reaches the account at
// once, or when back online, or the next time the app is opened. The native
// side and the reader's worker are stood in for; no video is read. One solve
// is kept from the camera's screen (docs/camera-solve.md) the same way, and a
// solve kept on the phone is read again there and added as a Full Solve that
// counts: once, in its place by date, with the averages worked out again.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { chromium, type Page } from 'playwright';
import { copySolve, evaluationFixtures } from './evaluation-solves.mjs';

const args = process.argv.slice(2);
const before = args.includes('--before');
const shotsAt = args.indexOf('--shots');
const SHOTS = shotsAt >= 0 ? args[shotsAt + 1] : undefined;
const appAt = args.indexOf('--app');
const APP = appAt >= 0 ? args[appAt + 1] : undefined;
const BASE = APP ? await serve(APP) : (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const VIDEO_ID = '00000000-0000-4000-8000-00000000f11d';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/** The app's web files as the app gets them: a folder's index.html, else a 404. */
async function serve(folder: string): Promise<string> {
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };
  const server = createServer((request, response) => {
    const path = join(folder, normalize(decodeURIComponent(new URL(request.url!, 'http://app').pathname)));
    try {
      const file = statSync(path).isDirectory() ? join(path, 'index.html') : path;
      const body = readFileSync(file);
      response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  server.unref();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return `http://localhost:${(server.address() as { port: number }).port}`;
}

type Row = { id: string; event: string; recordedAt: string };
const real = evaluationFixtures().cfop.slice(0, 12) as Row[];
const middle = new Date(Date.parse(real[2].recordedAt) + 1000);
const video = { ...copySolve(real[4] as never, VIDEO_ID, middle, 5000), event: 'cfop-video', videoFit: -0.4 } as unknown as Row;

const now = Date.now();
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = {
  id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test',
  app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date(now - 100 * 86_400_000).toISOString(),
};
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

const browser = await chromium.launch();

async function open({ developer = true, devMode = true, withVideo = true, scheme = 'light' as 'light' | 'dark', width = 390, signedIn = true } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, locale: 'ja-JP', serviceWorkers: 'block',
  });
  const solves = withVideo ? [...real, video] : [...real];
  const writes: { path: string; body: string }[] = [];
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const path = url.pathname;
    const body = request.postData() ?? '';
    if (request.method() !== 'GET') writes.push({ path, body });
    const json = (value: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(value) });
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(developer);
    if (path === '/rest/v1/rpc/save_account_data') return json(2);
    if (path === '/rest/v1/rpc/save_solves') {
      for (const solve of (JSON.parse(body) as { p_solves: Row[] }).p_solves) {
        const at = solves.findIndex((s) => s.id === solve.id);
        solves.splice(at < 0 ? solves.length : at, at < 0 ? 0 : 1, solve);
      }
    }
    if (path === '/rest/v1/rpc/delete_solves') {
      const { p_ids } = JSON.parse(body) as { p_ids: string[] };
      solves.splice(0, solves.length, ...solves.filter((s) => !p_ids.includes(s.id)));
    }
    if (path.startsWith('/rest/v1/rpc/')) return json(null);
    if (path === '/rest/v1/account_data') {
      const row = { data: {}, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    if (path === '/rest/v1/solves' && request.method() === 'GET') {
      const event = url.searchParams.get('event')?.replace(/^eq\./, '');
      return json(solves.filter((s) => !event || s.event === event).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).map((record) => ({ id: record.id, record })));
    }
    return json([]);
  });
  await context.addInitScript(({ session, devMode }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (session) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: devMode }));
  }, { session: signedIn ? session : null, devMode });
  return { page: await context.newPage(), context, writes, solves, close: () => context.close() };
}

const ROW = '[data-ui="SolveRow"]';
const MARK = '動画', CAMERA_MARK = 'カメラ';
const records = async (page: Page) => {
  await page.goto(`${BASE}/solve/cfop/records`);
  await page.waitForSelector(ROW);
  // Developer mode is known a moment after the solves are.
  await page.waitForTimeout(1200);
  const rows = await page.locator(ROW).allTextContents();
  return { rows: rows.length, marks: await page.locator(ROW).getByText(MARK, { exact: true }).count(), text: rows };
};
/** The words above the list (averages, bests, the chart) and Stats' figures: what a counted solve would change. */
const figures = async (page: Page) => {
  const list = await page.evaluate((row) => {
    const section = document.querySelector('[data-ui="SolveRecords"]')!.cloneNode(true) as HTMLElement;
    section.querySelectorAll(row).forEach((each) => each.remove());
    return section.textContent;
  }, ROW);
  await page.goto(`${BASE}/stats`);
  await page.waitForSelector('[data-ui="StatsPage.grid"]');
  await page.waitForTimeout(1500);
  const stats = await page.locator('[data-ui="StatsPage.grid"]').textContent();
  await page.goto(BASE);
  await page.waitForTimeout(1000);
  return { list, stats, top: await page.locator('main').first().textContent() };
};
const detail = (id: string) => `${BASE}/solve/cfop/records/detail?id=${id}`;
const touched = (writes: { path: string; body: string }[]) => writes.filter((w) => w.body.includes(VIDEO_ID));
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
};

/** No sign of it: the list, its page, the figures as without it, and nothing written. */
async function unseen(name: string, options: { developer?: boolean; devMode?: boolean }) {
  const [visit, without] = await Promise.all([open(options), open({ ...options, withVideo: false })]);
  const [seen, plain] = await Promise.all([records(visit.page), records(without.page)]);
  assert.deepEqual(seen, plain, `${name}: the list is as without it`);
  assert.deepEqual([seen.rows, seen.marks], [real.length, 0], name);
  const [a, b] = await Promise.all([figures(visit.page), figures(without.page)]);
  assert.deepEqual(a, b, `${name}: the figures are as without it`);
  await visit.page.goto(detail(VIDEO_ID));
  await visit.page.waitForTimeout(1500);
  assert.equal(await visit.page.locator('[data-ui="ResultHead"]').count(), 0, `${name}: it has no page`);
  assert.deepEqual(touched(visit.writes), [], `${name}: nothing writes it`);
  assert.deepEqual(visit.solves.find((s) => s.id === VIDEO_ID), video, `${name}: it is as it was`);
  await Promise.all([visit.close(), without.close()]);
  console.log(`ok: ${name}: not shown, not counted, not written`);
}

async function reset() {
  const { page, solves, writes, close } = await open();
  await page.goto(`${BASE}/console`);
  await page.locator('[data-ui="DevModeSettings.reset"]').click();
  await page.locator('[data-ui="DevModeSettings.resetConfirm"]').click();
  await page.waitForTimeout(2500);
  assert.ok(touched(writes).some((w) => w.path.endsWith('/delete_solves')), 'the reset deletes it');
  assert.deepEqual(solves, [], 'the reset leaves no solve');
  await close();
  console.log('ok: "Reset everything" deletes it like the rest');
}

/** Read from a file, the camera or what a later version may have: each marked, and still that after a star. */
async function marks() {
  const kinds = [undefined, 'camera', 'glasses'];
  const { page, solves, close } = await open({ withVideo: false });
  const read = kinds.map((readFrom, i) => ({ ...video, id: VIDEO_ID.replace(/.$/, String(i)), recordedAt: new Date(middle.getTime() - i).toISOString(), ...(readFrom && { readFrom }) }));
  solves.push(...read);
  await page.goto(`${BASE}/solve/cfop/records`);
  await page.waitForSelector(ROW);
  await page.waitForTimeout(1200);
  const rows = (await page.locator(ROW).allTextContents()).map((row) => row.match(/動画|カメラ/)?.[0]).filter(Boolean);
  assert.deepEqual(rows, [MARK, CAMERA_MARK, MARK], 'marked by what it was read from');
  await shot(page, 'records-marks');
  for (const record of read) {
    await page.goto(detail(record.id));
    await page.locator('[data-ui="RecordLead"] button').click();
    await page.waitForTimeout(800);
    const kept = solves.find((s) => s.id === record.id)!;
    assert.notDeepEqual(kept, record, 'the star is kept');
    const { favorite, ...rest } = kept as Row & { favorite?: boolean };
    assert.ok(favorite, 'starred');
    assert.deepEqual(rest, JSON.parse(JSON.stringify(record)), `${record.readFrom ?? 'a file'}: the rest is as it was`);
  }
  await close();
  console.log('ok: marked 動画 or カメラ by what it was read from, also after a star; an unknown one stays, as 動画');
}

async function shown() {
  const [visit, without] = await Promise.all([open(), open({ withVideo: false })]);
  const { page, writes, solves } = visit;
  const [seen, plain] = await Promise.all([records(page), records(without.page)]);
  assert.deepEqual([seen.rows, seen.marks], [real.length + 1, 1], 'it is listed, marked');
  assert.ok(seen.text[2].includes(MARK), 'in its place by date');
  assert.deepEqual(seen.text.filter((row) => !row.includes(MARK)), plain.text, 'the other rows are as without it');
  await shot(page, 'records');
  const [a, b] = await Promise.all([figures(page), figures(without.page)]);
  assert.deepEqual(a, b, 'the figures are as without it');
  assert.deepEqual(touched(writes), [], 'looking writes nothing');
  await page.goto(detail(VIDEO_ID));
  await page.waitForSelector('[data-ui="ResultHead"]');
  await shot(page, 'record');
  await page.locator('[data-ui="RecordLead"] button').click();
  await page.waitForTimeout(800);
  const kept = solves.find((s) => s.id === VIDEO_ID) as Row & { videoFit?: number };
  assert.deepEqual([kept.event, kept.videoFit, kept.recordedAt], ['cfop-video', -0.4, video.recordedAt], 'starred, it keeps its kind, fit and date');
  assert.notDeepEqual(kept, video, 'the star is kept');
  await page.locator('[data-ui="SolveRecordPage.delete"]').click();
  await page.locator('[data-ui="SolveRecordPage.deleteConfirm"]').click();
  await page.waitForTimeout(1200);
  assert.equal(solves.length, real.length, 'deleted, only it is gone');
  await Promise.all([visit.close(), without.close()]);
  console.log('ok: developer mode: listed by its date with its mark, counted nowhere, starred and deleted as its own kind');
}

// --- Keeping one, in the app (--app)

/**
 * The app's native side, in the page: its plugins answer with nothing but
 * what the video's screen needs, the session's storage is localStorage, and
 * the reader's worker answers with a solve of three turns.
 */
function standIn({ simulator }: { simulator: boolean }) {
  const w = window as unknown as Record<string, unknown>;
  const replies: Record<string, (options: { key: string; value: string; name: string }) => unknown> = {
    'VideoFrames.test': () => ({ simulator, file: null }),
    'VideoFrames.pick': () => ({ path: 'video', bytes: 1, loadMs: 0, copyMs: 0 }),
    'VideoFrames.open': () => ({ duration: 10, expected: 1, width: 2, height: 2, filmed: null }),
    'VideoFrames.peakMemory': () => ({ appBytes: 0, deviceDropBytes: 0 }),
    'CameraFrames.test': () => ({ simulator, scramble: 'R U F', file: null }),
    'CameraFrames.device': () => ({ battery: 0.5, thermal: 'nominal' }),
    'CameraFrames.kept': () => ({ solves: 1, bytes: 1, names: [w.keptName ?? '2026-01-02T03-04-05-678Z'] }),
    'CameraFrames.read': ({ name }) => ({
      data: name === 'solve.json' ? btoa(JSON.stringify({ scramble: 'R U F' }))
        : name === 'times.json' ? btoa(JSON.stringify([0, 1, 2].map((i) => ({ file: `${i}.jpg`, time: i / 15 }))))
          : document.createElement('canvas').toDataURL('image/jpeg').split(',')[1],
    }),
    'NativeBridge.get': ({ key }) => ({ value: localStorage.getItem(key) }),
    'NativeBridge.set': ({ key, value }) => localStorage.setItem(key, value),
    'NativeBridge.remove': ({ key }) => localStorage.removeItem(key),
    'NativeBridge.sideStrip': () => ({ strip: null }),
    'Preferences.get': () => ({ value: null }),
    'Preferences.keys': () => ({ keys: [] }),
    'Network.getStatus': () => ({ connected: navigator.onLine, connectionType: 'wifi' }),
  };
  const plugin = (name: string, methods: string[]) => ({ name, methods: [...methods.map((method) => ({ name: method, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] });
  w.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
  w.Capacitor = {
    PluginHeaders: [
      plugin('VideoFrames', ['test', 'pick', 'open', 'close', 'discard', 'startMemory', 'peakMemory']),
      plugin('CameraFrames', ['test', 'open', 'close', 'note', 'device', 'keep', 'kept', 'read', 'forget']),
      plugin('NativeBridge', ['get', 'set', 'remove', 'keepAwake', 'setAppearance', 'ready', 'sideStrip', 'debugLog', 'appInfo']),
      plugin('Preferences', ['get', 'set', 'remove', 'keys']),
      plugin('Network', ['getStatus']),
    ],
    nativePromise: async (name: string, method: string, options: { key: string; value: string; name: string }) => replies[`${name}.${method}`]?.(options) ?? {},
    nativeCallback: () => '0',
  };
  const fetched = window.fetch.bind(window);
  let frames = 0;
  window.fetch = async (input, init) => {
    if (String(input) === 'cfop-frames://next') return new Response(null, { status: 204 });
    if (String(input) !== 'cfop-camera://next') return fetched(input, init);
    await new Promise((resolve) => setTimeout(resolve, 66));
    return new Response(new Uint8Array(2 * 2 * 4), { headers: { 'X-Time': String(frames++ / 15), 'X-Width': '2', 'X-Height': '2' } });
  };
  const RealWorker = window.Worker;
  w.Worker = class extends EventTarget {
    real: Worker | null = null;
    kept = false;
    timed = '';
    url: URL;
    options?: WorkerOptions;
    constructor(url: URL, options?: WorkerOptions) { super(); this.url = url; this.options = options; }
    postMessage(message: { type?: string; files?: unknown }, transfer: Transferable[] = []) {
      const answer = (data: unknown) => queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data })));
      if (!this.real && message.type === 'open' && message.files) return answer({ type: 'open', ms: 1 });
      // The camera's reader: the scramble there from the 5th frame on, and timed from begin to stop; never where a kept solve is read.
      if (!this.real && message.type === 'solve') [this.kept, this.timed] = ['kept' in message, ''];
      if (!this.real && (message.type === 'begin' || message.type === 'stop')) this.timed = message.type === 'begin' ? 'running' : 'stopped';
      if (!this.real && ['solve', 'aim', 'expect', 'begin', 'stop'].includes(message.type ?? '')) return;
      if (!this.real && message.type === 'look') {
        const { solve, index } = message as unknown as { solve: number; index: number };
        const phase = this.timed || (index < 5 || w.keptName ? 'waiting' : 'ready');
        const ms = { faces: 1, poses: 1, colours: 1, track: 1 };
        return answer({ type: 'look', solve, look: { index, phase, faces: 2, first: 0, mirrored: false, size: null, box: null, trouble: null, cube: { phase: 'unsolved', facelets: null, turns: [], found: false, sure: false }, ms } });
      }
      if (!this.real && message.type === 'finish') {
        const turns = [['F', 3], ['U', 3], ['R', 3]].map(([face, amount], i) => ({ face, amount, t: 1000 + i * 400 }));
        const ms = { faces: 1, poses: 1, colours: 1, search: 1, moves: 1, scramble: 1 };
        const { solve } = message as unknown as { solve?: number };
        // Read again, it joins the scramble to the solved cube: 1.5 s, well ahead of any other reading unless the check says else.
        const joined = this.kept && { clock: { from: 800, to: 2300, byHand: false }, lead: w.keptLead ?? 30 };
        const read = { scramble: 'R U F', turns, holds: [{ t: 0, holding: { top: 'white', front: 'green' } }], notation: "F' U' R'", fit: -0.4, frames: 1, seen: 1, start: [], ms, ...joined };
        return answer(solve === undefined ? { type: 'solve', solve: read } : { type: 'solved', solve, read });
      }
      if (!this.real) {
        this.real = new RealWorker(this.url, this.options);
        for (const type of ['message', 'error']) this.real.addEventListener(type, (event) => this.dispatchEvent(type === 'message' ? new MessageEvent('message', { data: (event as MessageEvent).data }) : new Event('error')));
      }
      this.real.postMessage(message, transfer);
    }
    terminate() { this.real?.terminate(); }
  };
}

const KEPT = '記録に追加しました';
const NOT_KEPT = '記録に追加できませんでした';
async function openApp({ signedIn = true, simulator = false, kept = {} as { name?: string; lead?: number }, ...look }: { signedIn?: boolean; simulator?: boolean; kept?: { name?: string; lead?: number }; scheme?: 'light' | 'dark'; width?: number } = {}) {
  const app = await open({ ...look, withVideo: false, signedIn });
  app.context.setDefaultTimeout(8000);
  await app.context.addInitScript((kept) => Object.assign(window, { keptName: kept.name, keptLead: kept.lead }), kept);
  await app.context.addInitScript(standIn, { simulator });
  const videos = () => app.solves.filter((s) => s.event === 'cfop-video');
  /** Closed and opened again: another page of the same device. */
  const reopen = async (path = '/') => {
    await app.page.close();
    app.page = await app.context.newPage();
    await app.page.goto(`${BASE}${path}`);
  };
  /** Straight to the video's screen, a solve read, and the answer that it was read right. */
  const keep = async (before = async () => {}) => {
    await app.page.goto(`${BASE}/video-solve/`);
    await app.page.getByRole('button', { name: '動画を選ぶ' }).click();
    const right = app.page.getByRole('button', { name: '合っている' });
    await right.waitFor();
    await before();
    await right.click();
  };
  /** The same from the camera's, timed by hand: a tap for the inspection, a press held and let go, and one to stop. */
  const keepLive = async (before = async () => {}) => {
    await app.page.goto(`${BASE}/camera-solve/`);
    await app.page.getByText('スクランブルを確かめました。').waitFor();
    const { x, y, width, height } = (await app.page.locator('[data-ui="CameraSolve.cube"]').boundingBox())!;
    // The page as it comes in is a picture for a moment (page-motion.ts), which takes no press.
    await app.page.waitForFunction(([x, y]) => document.elementFromPoint(x, y) !== document.documentElement, [x + width / 2, y + height / 2]);
    await app.page.mouse.click(x + width / 2, y + height / 2);
    await app.page.locator('[data-ui="ScrambleHead"]').waitFor({ state: 'detached' });
    await app.page.mouse.down();
    await app.page.waitForTimeout(400);
    await app.page.mouse.up();
    await app.page.waitForTimeout(1500);
    await app.page.mouse.down();
    await app.page.mouse.up();
    const right = app.page.getByRole('button', { name: '合っている' });
    await right.waitFor();
    await before();
    await right.click();
  };
  /** A solve kept on the phone read again, and the button pressed. */
  const readKept = async (button: string, before = async () => {}, press: { clickCount?: number } = {}) => {
    await app.page.goto(`${BASE}/camera-solve/`);
    await app.page.locator('[data-ui="KeptSolves.read"]').click();
    const right = app.page.getByRole('button', { name: button });
    await right.waitFor();
    await before();
    await right.click(press);
  };
  const says = (words: string, timeout = 2000) => app.page.getByText(words, { exact: true }).waitFor({ timeout });
  return { ...app, get page() { return app.page; }, videos, reopen, keep, keepLive, readKept, says };
}
type App = Awaited<ReturnType<typeof openApp>>;

/** The solves on the device, or one put there. */
const onDevice = (page: Page, record?: object) => page.evaluate((record) => new Promise<{ id: string; event: string }[]>((resolve, reject) => {
  const request = indexedDB.open('cfop-solves', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const tx = request.result.transaction('solves', record ? 'readwrite' : 'readonly');
    if (record) tx.objectStore('solves').put(record);
    const all = tx.objectStore('solves').getAll();
    tx.oncomplete = () => { request.result.close(); resolve(all.result); };
  };
}), record);

async function until(name: string, test: () => boolean | Promise<boolean>, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) if (await test()) return;
  assert.fail(name);
}
const listed = async (name: string, app: App, count: number, mark = MARK) => {
  await app.reopen('/solve/cfop/records/');
  await app.page.waitForSelector(ROW);
  await app.page.waitForTimeout(1200);
  assert.equal(await app.page.locator(ROW).getByText(mark, { exact: true }).count(), count, `${name}: in the records`);
};

const ADDED = '記録に追加しました', ADD = '記録に追加する', UNCOUNTED = '数えずに残す', KEPT_UNCOUNTED = 'カメラのソルブとして残しました';
/** Kept a moment after the third newest solve was made: its folder's name, and the time that says. */
const KEPT_AT = new Date(Date.parse(real[2].recordedAt) + 1000).toISOString();
const KEPT_NAME = KEPT_AT.replace(/[:.]/g, '-');
const counted = (app: App) => app.solves.filter((s) => s.event === 'cfop' && (s as Row & { readFrom?: string }).readFrom === 'camera') as (Row & { ms: number; videoFit?: number; turns: { t: number }[] })[];
/** The averages shown over the records: of the last 5 and 12. */
const averages = async (page: Page) => (await page.locator('[data-ui="SolveRecords"]').textContent())!;

const keeping: Record<string, () => Promise<void>> = {
  async 'read again and counted'() {
    const app = await openApp({ kept: { name: KEPT_NAME } });
    await app.reopen('/solve/cfop/records/');
    await app.page.waitForSelector(ROW);
    await app.page.waitForTimeout(800);
    const before = await averages(app.page);
    await app.readKept(ADD, async () => {
      await app.page.getByText('追加すると、Full Solve の記録と平均に数えます。').waitFor();
      if (SHOTS) await app.page.screenshot({ path: join(SHOTS, 'kept-found.png'), fullPage: true });
    }, { clickCount: 2 });
    await app.says(ADDED);
    await until('it reaches the account at once', () => counted(app).length === 1);
    await app.page.waitForTimeout(500);
    const [solve] = counted(app);
    assert.equal(app.solves.length, real.length + 1, 'pressed twice, it is there once');
    assert.deepEqual([solve.event, solve.recordedAt, solve.ms, solve.turns.at(-1)!.t, solve.videoFit], ['cfop', KEPT_AT, 1500, 1500, undefined], 'a Full Solve, when it was solved, from at rest to solved');
    // Again, from the start: the same record, and it says so.
    await app.page.goto(`${BASE}/camera-solve/`);
    await app.page.locator('[data-ui="KeptSolves.read"]').click();
    await app.says('このソルブは記録に追加してあります。', 8000);
    assert.ok(await app.page.getByRole('button', { name: ADD }).isDisabled(), 'nothing left to add');
    await app.reopen('/solve/cfop/records/');
    await app.page.waitForSelector(ROW);
    await app.page.waitForTimeout(1200);
    const rows = await app.page.locator(ROW).allTextContents();
    assert.deepEqual(rows.flatMap((row, i) => (row.includes(CAMERA_MARK) ? [i] : [])), [2], 'marked, in its place by date');
    if (SHOTS) await app.page.screenshot({ path: join(SHOTS, 'kept-records.png'), fullPage: true });
    // The averages by hand: the middle three of five, the middle ten of twelve.
    const times = [...real, solve].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).map((s) => { const { ms, penalty } = s as unknown as { ms: number; penalty?: string }; return penalty === 'dnf' ? Infinity : ms + (penalty === 'plus2' ? 2000 : 0); });
    const after = await averages(app.page);
    assert.notEqual(after, before, 'the averages are worked out again');
    for (const n of [5, 12]) {
      const middle = times.slice(0, n).sort((a, b) => a - b).slice(1, -1), mean = middle.reduce((sum, ms) => sum + ms, 0) / middle.length;
      const words = Number.isFinite(mean) ? [Math.floor(mean / 10), Math.round(mean / 10)].map((c) => (c >= 6000 ? `${Math.floor(c / 6000)}:${((c % 6000) / 100).toFixed(2).padStart(5, '0')}` : (c / 100).toFixed(2))) : ['DNF'];
      assert.ok(words.some((word) => after.includes(word)), `ao${n} ${words.join(' or ')} with it`);
    }
    assert.ok(after.includes('1.50'), 'and it is Best');
    await app.close();
  },
  ...(SHOTS && {
    async 'read again, as it looks'() {
      await Promise.all(([['dark', 390], ['light', 1024]] as const).map(async ([scheme, width]) => {
        const app = await openApp({ kept: { name: KEPT_NAME }, scheme, width });
        await app.readKept(ADD, async () => { await app.page.screenshot({ path: join(SHOTS!, `kept-found-${scheme}-${width}.png`), fullPage: true }); });
        await app.says(ADDED);
        await app.page.screenshot({ path: join(SHOTS!, `kept-added-${scheme}-${width}.png`) });
        await app.close();
      }));
    },
  }),
  async 'read again, the account coming in meanwhile'() {
    // The session known only after the press: the whole page is made anew, and the reading goes on all the same.
    const app = await openApp({ signedIn: false, simulator: true, kept: { name: KEPT_NAME } });
    await app.page.goto(`${BASE}/camera-solve/`);
    await app.page.locator('[data-ui="KeptSolves.read"]').click();
    await app.page.locator('[data-ui="KeptSolves.reading"], [data-ui="KeptSolves.found"]').first().waitFor();
    const mark = () => app.page.evaluate(() => { document.querySelector('[data-ui^="KeptSolves."]')!.setAttribute('data-before', ''); });
    await mark();
    await app.page.evaluate((session) => {
      localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
      new BroadcastChannel('sb-127-auth-token').postMessage({ event: 'SIGNED_IN', session });
    }, session);
    await app.page.locator('[data-before]').waitFor({ state: 'detached' });
    await app.page.getByRole('button', { name: ADD }).click();
    await app.says(ADDED);
    await until('it reaches the account', () => counted(app).length === 1);
    // Left for another page, it is not begun again on the way back.
    await app.page.locator('header a[href="/"]').first().click();
    await app.page.waitForURL((url) => url.pathname === '/');
    await app.page.waitForTimeout(1000);
    await app.page.goBack();
    await app.page.locator('[data-ui="KeptSolves.read"]').waitFor();
    await app.close();
  },
  async 'read again and counted, closed right after the press'() {
    const app = await openApp({ kept: { name: KEPT_NAME } });
    // Nothing gets out before the page is gone.
    await app.readKept(ADD, () => app.context.setOffline(true));
    await app.page.close();
    assert.equal(counted(app).length, 0, 'not there yet');
    await app.context.setOffline(false);
    await app.reopen();
    await until('opened again, it reaches the account from the top page', () => counted(app).length === 1);
    await app.close();
  },
  async 'read again and counted, offline, then back online'() {
    const app = await openApp({ kept: { name: KEPT_NAME } });
    await app.readKept(ADD, () => app.context.setOffline(true));
    await app.says(ADDED);
    await app.page.waitForTimeout(500);
    assert.equal(counted(app).length, 0, 'offline, nothing is sent');
    await app.context.setOffline(false);
    await until('back online, it reaches the account', () => counted(app).length === 1);
    assert.equal(app.solves.length, real.length + 1, 'once');
    await app.close();
  },
  async 'read again, first not counted, then counted'() {
    const app = await openApp({ kept: { name: KEPT_NAME } });
    await app.readKept(UNCOUNTED);
    await app.says(KEPT_UNCOUNTED);
    await until('it reaches the account as the camera\'s', () => app.videos().length === 1);
    assert.equal((app.videos()[0] as Row & { readFrom?: string }).readFrom, 'camera');
    await app.readKept(ADD);
    await app.says(ADDED);
    await until('then it is a Full Solve, and no longer the other', () => counted(app).length === 1 && app.videos().length === 0);
    await app.close();
  },
  async 'read again, not clear'() {
    const app = await openApp({ kept: { name: KEPT_NAME, lead: 14 } });
    await app.readKept(UNCOUNTED, async () => assert.equal(await app.page.getByRole('button', { name: ADD }).count(), 0, 'it may not be counted'));
    await until('kept as the camera\'s', () => app.videos().length === 1);
    assert.equal(counted(app).length, 0);
    await app.close();
  },
  async 'signed in'() {
    const app = await openApp();
    await app.keep();
    await app.says(KEPT);
    await until('it reaches the account at once', () => app.videos().length === 1);
    assert.deepEqual((await onDevice(app.page)).map((s) => s.event), [], 'the account has it, the device need not');
    await listed('opened again', app, 1);
    assert.equal(app.videos().length, 1, 'once');
    await app.close();
  },
  async 'offline, then back online'() {
    const app = await openApp();
    await app.keep(() => app.context.setOffline(true));
    await app.says(KEPT);
    await app.page.waitForTimeout(500);
    assert.equal(app.videos().length, 0, 'offline, nothing is sent');
    await app.context.setOffline(false);
    await until('back online, it reaches the account', () => app.videos().length === 1);
    await app.close();
  },
  async 'offline, then closed'() {
    const app = await openApp();
    await app.keep(() => app.context.setOffline(true));
    await app.says(KEPT);
    await app.page.close();
    await app.context.setOffline(false);
    await app.reopen();
    await until('opened again, it reaches the account from the top page', () => app.videos().length === 1);
    await listed('opened again', app, 1);
    await app.close();
  },
  async 'from the camera, offline, then closed'() {
    const app = await openApp();
    await app.keepLive(() => app.context.setOffline(true));
    await app.says(KEPT);
    await app.page.close();
    await app.context.setOffline(false);
    await app.reopen();
    await until('opened again, it reaches the account from the top page', () => app.videos().length === 1);
    assert.equal((app.videos()[0] as Row & { readFrom?: string }).readFrom, 'camera', 'it says what it was read from');
    await listed('opened again', app, 1, CAMERA_MARK);
    await app.close();
  },
  async 'on the device from before'() {
    const app = await openApp();
    await app.page.goto(`${BASE}/icon.svg`);
    await app.page.evaluate((id) => {
      for (const kind of ['solve', 'practice-solve', 'video-solve']) localStorage.setItem(`cfop:${kind}-import:v1`, JSON.stringify({ [id]: 'imported' }));
    }, USER_ID);
    const other = { ...real[0], id: '00000000-0000-4000-8000-00000000c0de' };
    await onDevice(app.page, video);
    await onDevice(app.page, other);
    await app.reopen();
    await until('it reaches the account from the top page', () => app.videos().length === 1);
    assert.deepEqual(app.videos()[0], JSON.parse(JSON.stringify(video)), 'as it was');
    await until('the device lets go of it, and keeps the other kinds', async () => (await onDevice(app.page)).map((s) => s.id).join() === other.id);
    assert.ok(!app.solves.some((s) => s.id === other.id), 'another kind is not brought in');
    await app.reopen(`/solve/cfop/records/detail/?id=${VIDEO_ID}`);
    await app.page.locator('[data-ui="SolveRecordPage.delete"]').click();
    await app.page.locator('[data-ui="SolveRecordPage.deleteConfirm"]').click();
    await until('deleted', () => app.videos().length === 0);
    await listed('deleted, it does not come back', app, 0);
    assert.equal(app.videos().length, 0, 'deleted, it does not come back');
    await app.close();
  },
  async 'signed out, then in'() {
    const app = await openApp({ signedIn: false, simulator: true });
    await app.keep();
    await app.says(KEPT);
    assert.deepEqual((await onDevice(app.page)).map((s) => s.event), ['cfop-video'], 'the device has it');
    assert.deepEqual(app.writes, [], 'nothing is sent');
    await app.page.evaluate((session) => localStorage.setItem('sb-127-auth-token', JSON.stringify(session)), session);
    await app.reopen();
    await until('signed in, it reaches the account', () => app.videos().length === 1);
    await app.close();
  },
  async 'no room'() {
    // Neither the outbox nor the database can be written: signed out it is kept nowhere, and it says so.
    const app = await openApp({ signedIn: false, simulator: true });
    await app.keep(() => app.page.evaluate(() => { indexedDB.open = () => new EventTarget() as IDBOpenDBRequest; }));
    await app.page.waitForTimeout(1000);
    assert.equal(await app.page.getByText(KEPT, { exact: true }).count(), 0, 'not said before it is kept');
    await app.says(NOT_KEPT, 12_000);
    await app.close();
    // Signed in, with no room for the outbox: the database keeps it until the account has it.
    const full = await openApp();
    await full.keep(async () => {
      await full.context.setOffline(true);
      await full.page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key.includes('outbox')) throw new DOMException('full', 'QuotaExceededError');
          set.call(this, key, value);
        };
      });
    });
    await full.says(KEPT);
    assert.deepEqual((await onDevice(full.page)).map((s) => s.event), ['cfop-video'], 'the device has it');
    await full.page.close();
    await full.context.setOffline(false);
    await full.reopen();
    await until('opened again, it reaches the account', () => full.videos().length === 1);
    await full.close();
  },
};

if (APP) {
  // Every case is run, so a failure says which of them fail.
  const results = await Promise.allSettled(Object.values(keeping).map((run) => run()));
  results.forEach((result, i) => console.log(result.status === 'fulfilled' ? `ok: kept ${Object.keys(keeping)[i]}` : `FAILED: ${Object.keys(keeping)[i]}: ${(result.reason as Error).message.split('\n').slice(0, 14).join(' | ')}`));
  await browser.close();
  assert.ok(results.every((result) => result.status === 'fulfilled'), 'keeping a solve');
  console.log('video records, kept in the app: ok');
  process.exit(0);
}

await Promise.all([
  before ? unseen('developer mode on, a build from before', {}) : shown(),
  unseen('developer mode off', { devMode: false }),
  unseen('not a developer', { developer: false }),
  reset(),
  ...(before ? [] : [marks()]),
]);
await browser.close();
console.log('video records: ok');
