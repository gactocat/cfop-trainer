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
// `--app <folder>` (`--only <words>` for the cases named so) checks the other half, a solve being kept, on the app's
// own web files, made with the reader and the same two variables:
//   CFOP_VIDEO_MODELS=<folder> NEXT_PUBLIC_SUPABASE_URL=... npm run build:ios:web
//   node --import ./scripts/register-src-alias.mjs scripts/verify-video-records.mts --app out
// Each case opens the app afresh and goes straight to the video's screen, so
// no list of solves was read before one is kept: it reaches the account at
// once, or when back online, or the next time the app is opened. The native
// side and the reader's worker are stood in for; no video is read. A video's
// solves are looked at, put right and linked, and nothing of them is kept. A solve
// in front of the camera (docs/camera-solve.md) is never lost: it is a Full
// Solve in the records from the stop on, whether it is then read, closed, left,
// offline, or its reader fails; the turns come to the same record, its time as
// it was; deleted, it does not come back. A
// solve kept on the phone is read again there and added as a Full Solve that
// counts: once, in its place by date, with the averages worked out again.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { chromium, type Page } from 'playwright';
import type { PhoneCamera } from '@/lib/camera/camera-view';
import { decodeSolveLink } from '@/lib/solve/solve-link';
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

async function open({ developer = true, devMode = true, withVideo = true, history = real, scheme = 'light' as 'light' | 'dark', width = 390, signedIn = true, locale = 'ja-JP' } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, locale, serviceWorkers: 'block',
  });
  const solves = withVideo ? [...history, video] : [...history];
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
  /** The camera's openings, what frames were asked for with, and what was noted for the report. */
  const camera = { opens: [] as Record<string, unknown>[], closed: [] as number[], asked: [] as string[], notes: [] as Record<string, unknown>[], moved: () => {} };
  w.camera = camera;
  w.keptFiles = [];
  const phone = () => (w.phone ?? []) as PhoneCamera[];
  const replies: Record<string, (options: Record<'key' | 'value' | 'name' | 'solve' | 'data', string>) => unknown> = {
    'CameraFrames.cameras': () => ({ cameras: phone() }),
    'CameraFrames.open': async (options) => {
      const opening = camera.opens.push(options), asked = options as unknown as { camera?: string; format?: number; shape?: string };
      await new Promise((resolve) => setTimeout(resolve, 60));
      const chosen = phone().find(({ id }) => id === asked.camera), format = chosen?.formats.find(({ index }) => index === asked.format);
      if (!chosen || !format) return { opening };
      const { id, name, lens } = chosen, { width, height, shapes, fov } = format;
      return { opening, id, name, lens, width, height, shape: asked.shape, format: format.index, turned: true, straightened: 'yes', fov: shapes.find(({ shape }) => shape === asked.shape)?.fov ?? fov };
    },
    'CameraFrames.close': (options) => { camera.closed.push((options as unknown as { opening: number }).opening); },
    'CameraFrames.note': (options) => { camera.notes.push(options); },
    'VideoFrames.test': () => ({ simulator, file: null }),
    'VideoFrames.pick': () => ({ path: 'video', bytes: 1, loadMs: 0, copyMs: 0 }),
    'VideoFrames.open': () => ({ duration: w.found ? 244 : 20, expected: 1, width: 2, height: 2, filmed: null }),
    'VideoFrames.peakMemory': () => ({ appBytes: 0, deviceDropBytes: 0 }),
    'CameraFrames.test': () => ({ simulator, scramble: 'R U F', file: null }),
    'CameraFrames.device': () => ({ battery: 0.5, thermal: 'nominal' }),
    'CameraFrames.kept': () => ({ solves: 1, bytes: 1, names: [w.keptName ?? localStorage.getItem('kept-here') ?? '2026-01-02T03-04-05-678Z'] }),
    'CameraFrames.keep': ({ solve, name, data }) => { localStorage.setItem('kept-here', solve); if (name === 'solve.json') localStorage.setItem('kept-about', data); if (name === 'times.json' && w.phone) localStorage.setItem('kept-times', data); (w.keptFiles as string[]).push(name); },
    'CameraFrames.read': ({ name }) => ({
      data: name === 'solve.json' && localStorage.getItem('kept-about') ? localStorage.getItem('kept-about') : name === 'solve.json' ? btoa(JSON.stringify({ scramble: 'R U F' }))
        : name === 'times.json' ? localStorage.getItem('kept-times') ?? btoa(JSON.stringify([0, 1, 2].map((i) => ({ file: `${i}.jpg`, time: i / 15 }))))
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
      plugin('CameraFrames', ['test', 'cameras', 'open', 'close', 'note', 'device', 'keep', 'kept', 'read', 'forget']),
      plugin('NativeBridge', ['get', 'set', 'remove', 'keepAwake', 'setAppearance', 'ready', 'sideStrip', 'debugLog', 'appInfo']),
      plugin('Preferences', ['get', 'set', 'remove', 'keys']),
      plugin('Network', ['getStatus']),
    ],
    nativePromise: async (name: string, method: string, options: Record<'key' | 'value' | 'name' | 'solve' | 'data', string>) => replies[`${name}.${method}`]?.(options) ?? {},
    nativeCallback: (_plugin: string, _method: string, { eventName }: { eventName?: string } = {}, back = () => {}) => {
      if (eventName === 'moved') camera.moved = back;
      return '0';
    },
  };
  const fetched = window.fetch.bind(window);
  let frames = 0;
  window.fetch = async (input, init) => {
    // One frame of the video, its last: the file says that it is twice as long.
    if (String(input) === 'cfop-frames://next') return frames++ ? new Response(null, { status: 204 }) : new Response(new Uint8Array(2 * 2 * 4), { headers: { 'X-Time': String((w.found ? 122 : 10) - 1 / 30), 'X-Width': '2', 'X-Height': '2' } });
    if (!String(input).startsWith('cfop-camera://next')) return fetched(input, init);
    await new Promise((resolve) => setTimeout(resolve, 66));
    if (phone().length) {
      // A picture of its own colour from each camera, with a part when one is asked for.
      camera.asked.push(String(input));
      const last = camera.opens.length, shape = camera.opens[last - 1]?.shape, [width, height] = shape === '1:1' ? [180, 180] : [108, 192], part = String(input).includes('?x=') ? 32 : 0;
      const bytes = new Uint8Array((width * height + part * part) * 4).map((_, i) => [40 + last * 30, 120, 220 - last * 25, 255][i % 4] - (i % 4 < 3 && i % (width * 4) < width * 2 ? 30 : 0));
      return new Response(bytes, { headers: { 'X-Time': String(frames++ / 15), 'X-Width': String(width), 'X-Height': String(height), 'X-Whole': `${width * 10},${height * 10}`, ...(part && { 'X-Part': `100,100,2,${part},${part}` }) } });
    }
    return new Response(new Uint8Array(2 * 2 * 4), { headers: { 'X-Time': String(frames++ / 15), 'X-Width': '2', 'X-Height': '2' } });
  };
  const RealWorker = window.Worker;
  w.Worker = class extends EventTarget {
    real: Worker | null = null;
    kept = false;
    timed = '';
    /** Started and stopped by hand (s). */
    hand = { from: 0, to: 0 };
    url: URL;
    options?: WorkerOptions;
    constructor(url: URL, options?: WorkerOptions) { super(); this.url = url; this.options = options; }
    postMessage(message: { type?: string; files?: unknown }, transfer: Transferable[] = []) {
      const answer = (data: unknown) => queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data })));
      if (!this.real && message.type === 'open' && message.files) return answer({ type: 'open', ms: 1 });
      // The camera's reader: the scramble there from the 5th frame on, and timed from begin to stop; never where a kept solve is read.
      if (!this.real && message.type === 'solve') [this.kept, this.timed] = ['kept' in message, ''];
      if (!this.real && (message.type === 'begin' || message.type === 'stop')) this.hand[message.type === 'begin' ? 'from' : 'to'] = (message as { time?: number }).time!;
      if (!this.real && (message.type === 'begin' || message.type === 'stop')) this.timed = message.type === 'begin' ? 'running' : 'stopped';
      if (!this.real && ['solve', 'aim', 'expect', 'begin', 'stop'].includes(message.type ?? '')) return;
      if (!this.real && message.type === 'look') {
        const { solve, index, whole, part } = message as unknown as { solve: number; index: number; whole?: object; part?: { x: number; scale: number; data: ArrayBuffer } };
        w.read = { kept: this.kept, whole, part: part && [part.x, part.scale, part.data.byteLength > 0] };
        if (w.breaks === 'look' && this.timed) return answer({ type: 'failed', solve, problem: null, message: 'broken' });
        const phase = this.timed || (index < 5 || w.keptName ? 'waiting' : 'ready');
        const ms = { faces: 1, poses: 1, colours: 1, track: 1 };
        return answer({ type: 'look', solve, look: { index, phase, faces: 2, first: 0, mirrored: false, size: null, box: w.phone ? { x: 400.4, y: 500.6, side: 200 } : null, trouble: null, cube: { phase: 'reading', facelets: null, turns: [], found: false, sure: false, read: null }, ms } });
      }
      // One of a video's again: between other ends, or from its scramble, which it joins where that is the right one. None before 3 s.
      if (!this.real && message.type === 'one') {
        const { one: { range, byHand, scramble } } = message as unknown as { one: { range: { from: number; to: number }; byHand: boolean; scramble?: string } };
        (w.ones ??= [] as object[]);
        (w.ones as object[]).push({ range, byHand, scramble });
        const known = (w.found as { range: { from: number } }[] | undefined)?.find((solve) => solve.range.from === range.from);
        if (known) return answer({ type: 'one', solve: { ...known, range, ...(scramble && { lead: 30 }) } });
        if (byHand && range.to < 3) return answer({ type: 'failed', problem: 'not-solved', message: '' });
        const turns = [['F', 3], ['U', 3], ['R', 3]].map(([face, amount], i) => ({ face, amount, t: range.from * 1000 + 100 + i * 100 }));
        const lead = scramble === 'R U F' ? { lead: w.keptLead ?? 30 } : {};
        answer({ type: 'search', part: 0.5 });
        return answer({ type: 'one', solve: { scramble: 'R U F', turns, holds: [{ t: 0, holding: { top: 'white', front: 'green' } }], notation: "F' U' R'", fit: -0.4, pace: 3, side: 180, score: -0.3, frames: 1, seen: 1, start: [], range, ...lead, ...(byHand && { clock: { from: range.from * 1000, to: range.to * 1000, byHand } }) } });
      }
      if (!this.real && message.type === 'frame') return answer({ type: 'frame' });
      // How sure the turns are, asked for after them.
      if (!this.real && message.type === 'lead') return answer({ type: 'lead', solve: (message as unknown as { solve: number }).solve, lead: w.lead ?? 30 });
      if (!this.real && message.type === 'finish') {
        const live = !this.kept && !!this.timed, { from, to } = this.hand;
        const turns = [['F', 3], ['U', 3], ['R', 3]].map(([face, amount], i) => ({ face, amount, t: live ? from * 1000 + 200 + i * 100 : 1000 + i * 400 }));
        const ms = { faces: 1, poses: 1, colours: 1, search: 1, moves: 1, scramble: 1 };
        const { solve } = message as unknown as { solve?: number };
        // Read again, it joins the scramble to the solved cube: 1.5 s, well ahead of any other reading unless the check says else.
        const joined = this.kept ? { clock: { from: 800, to: 2300, byHand: false }, lead: w.keptLead ?? 30 } : live && { clock: { from: from * 1000, to: to * 1000, byHand: true } };
        const read = { scramble: 'R U F', turns, holds: [{ t: 0, holding: { top: 'white', front: 'green' } }], notation: "F' U' R'", fit: -0.4, pace: 3, frames: 1, seen: 1, start: [], ms, ...joined };
        // In front of the camera: once the check lets it, or never.
        if (live && w.breaks === 'finish') return this.dispatchEvent(new ErrorEvent('error', { message: 'broken' }));
        if (live && w.breaks === 'unsolved') return answer({ type: 'failed', solve, problem: 'not-solved', message: '' });
        if (live && w.slow) return w.letRead = () => answer({ type: 'solved', solve, read });
        if (solve !== undefined) return answer({ type: 'solved', solve, read });
        // A video: two solves, the camera opposite the solver.
        return answer({ type: 'solves', ms: { faces: 1, poses: 1, colours: 1, search: 1, frames: 1, seen: 1 }, solves: w.found ?? [1, 5].map((from) => ({ ...read, side: 180, score: -0.3, turns: turns.map((turn) => ({ ...turn, t: turn.t - 1000 + from * 1000 })), range: { from, to: from + 0.8 } })) });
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

const NOT_KEPT = '記録に追加できませんでした。もう一度押してください。';
type Broken = 'look' | 'finish' | 'unsolved';
interface AppOptions { signedIn?: boolean; simulator?: boolean; kept?: { name?: string; lead?: number }; slow?: boolean; lead?: number; breaks?: Broken; keepFrames?: boolean; phone?: PhoneCamera[]; camera?: object; found?: object[]; english?: boolean; scheme?: 'light' | 'dark'; width?: number; history?: Row[] }
async function openApp({ signedIn = true, simulator = false, kept = {}, slow, lead, breaks, keepFrames, phone, camera, found, english, ...look }: AppOptions = {}) {
  const app = await open({ ...look, withVideo: false, signedIn, ...(english && { locale: 'en-US' }) });
  app.context.setDefaultTimeout(8000);
  await app.context.addInitScript((given) => Object.assign(window, given), { keptName: kept.name, keptLead: kept.lead, slow, lead, breaks, phone, found });
  // As this device had it before, once.
  if (keepFrames || camera) await app.context.addInitScript((settings) => { if (!localStorage.getItem('cfop:camera-solve:v1')) localStorage.setItem('cfop:camera-solve:v1', JSON.stringify(settings)); }, { ...(keepFrames && { keepFrames }), ...camera });
  await app.context.addInitScript(standIn, { simulator });
  const videos = () => app.solves.filter((s) => s.event === 'cfop-video');
  /** Closed and opened again: another page of the same device. */
  const reopen = async (path = '/') => {
    await app.page.close();
    app.page = await app.context.newPage();
    await app.page.goto(`${BASE}${path}`);
  };
  /** A solve kept on the phone, read again and kept without counting: as a video's (`cfop-video`). */
  const keep = (before = async () => {}) => readKept(UNCOUNTED, before);
  /** One in front of the camera, timed by hand: a tap for the inspection, a press held and let go, and one to stop. */
  const solveLive = async ({ ready = async () => {}, timing = async () => {} } = {}) => {
    await app.page.goto(`${BASE}/camera-solve/`);
    await app.page.getByText('スクランブルを確かめました。').waitFor();
    await ready();
    const { x, y, width, height } = (await app.page.locator('[data-ui="CameraSolve.cube"]').boundingBox())!;
    // The page as it comes in is a picture for a moment (page-motion.ts), which takes no press.
    await app.page.waitForFunction(([x, y]) => document.elementFromPoint(x, y) !== document.documentElement, [x + width / 2, y + height / 2]);
    await app.page.mouse.click(x + width / 2, y + height / 2);
    await app.page.locator('[data-ui="ScrambleHead"]').waitFor({ state: 'detached' });
    await app.page.mouse.down();
    await app.page.waitForTimeout(600);
    await app.page.mouse.up();
    await app.page.locator('[aria-label="タップしてタイマーを停止"]').first().waitFor();
    await timing();
    await app.page.waitForTimeout(900);
    await app.page.mouse.down();
    await app.page.mouse.up();
    await app.page.locator('[data-ui="CameraSolve.result"]').waitFor();
    // The click of the press that stopped it lands on nothing for a moment (useHoldTimer).
    await app.page.waitForTimeout(750);
  };
  const letRead = () => app.page.evaluate(() => (window as unknown as { letRead(): void }).letRead());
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
  return { ...app, before: app.solves.length, get page() { return app.page; }, videos, reopen, keep, solveLive, letRead, readKept, says };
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

/** An iPhone Duo's cameras, closed, and one more at the back. */
const lens = (id: string, facing: PhoneCamera['facing'], lens: PhoneCamera['lens'], width: number, height: number, fov: number, square = false): PhoneCamera => ({
  id, name: id, facing, lens, joined: facing === 'front', towardsUser: null, turned: true, straightens: false,
  formats: [{ index: 3, width, height, fov, fps: 30, shapes: square ? [{ shape: '1:1', fov }] : [] }],
});
const PHONE = [
  lens('front', 'front', 'wide', 2016, 1512, 67.2), lens('front ultra', 'front', 'ultra-wide', 1920, 1920, 85.3, true),
  lens('back', 'back', 'wide', 3840, 2160, 70.7), lens('back ultra', 'back', 'ultra-wide', 3840, 2160, 105.7), lens('back tele', 'back', 'telephoto', 3840, 2160, 24),
];
/** An iPhone Duo closed and open, an iPhone and an iPad (pt). */
const SCREENS = [['duo-closed', 466, 678], ['duo-open', 947, 669], ['iphone', 402, 874], ['ipad', 820, 1180]] as const;
interface Camera { opens: { camera?: string; format?: number; shape?: string; kind?: string; reach?: number }[]; closed: number[]; asked: string[]; notes: { opening: number; name: string; value: Record<string, unknown> }[]; moved(): void }
const cameraOf = (app: App) => app.page.evaluate(() => { const { opens, closed, asked, notes } = (window as unknown as { camera: Camera }).camera; return { opens, closed, asked, notes }; });
/** The picture is there, with something in it, where it should be: in the dialog, or on the screen. */
const pictured = (app: App, inDialog: boolean) => until(`the picture ${inDialog ? 'in the dialog' : 'on the screen'}`, () => app.page.evaluate((inDialog) => {
  const all = [...document.querySelectorAll<HTMLCanvasElement>('[data-ui="CameraSolve.picture"] canvas, [data-ui="CameraChooser"] canvas')], [canvas] = all;
  if (all.length !== 1 || !!canvas.closest('dialog') !== inDialog || getComputedStyle(canvas.parentElement!).opacity !== '1') return false;
  const { width, height } = canvas.getBoundingClientRect(), [r, g, b] = canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data;
  return width > 20 && height > 20 && r + g + b > 150;
}, inDialog));
const choose = (app: App) => app.page.locator('[data-ui="CameraSolve.choose"]');
const radio = (app: App, name: string) => app.page.getByRole('radio', { name });
const openCamera = async (app: App) => {
  await app.page.goto(`${BASE}/camera-solve/`);
  await app.page.getByText('スクランブルを確かめました。').first().waitFor();
};

const ADDED = '記録に追加しました', ADD = '記録に追加する', UNCOUNTED = '数えずに残す', KEPT_UNCOUNTED = 'カメラのソルブとして残しました';
/** Kept a moment after the third newest solve was made: its folder's name, and the time that says. */
const KEPT_AT = new Date(Date.parse(real[2].recordedAt) + 1000).toISOString();
const KEPT_NAME = KEPT_AT.replace(/[:.]/g, '-');
type Counted = Row & { ms: number; timer: string; scramble: string; penalty?: string; favorite?: true; inspectionMs?: number; videoFit?: number; turns?: { t: number }[]; turnsUnsure?: true };
const counted = (app: App) => app.solves.filter((s) => s.event === 'cfop' && (s as Row & { readFrom?: string }).readFrom === 'camera') as Counted[];
/** ao5 and ao12 of the newest, by hand: the middle three of five, the middle ten of twelve; as either screen may write them. */
function averagesOf(solves: Row[]): string[][] {
  const times = [...solves].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).map((s) => { const { ms, penalty } = s as Counted; return penalty === 'dnf' ? Infinity : ms + (penalty === 'plus2' ? 2000 : 0); });
  return [5, 12].map((n) => {
    const middle = times.slice(0, n).sort((a, b) => a - b).slice(1, -1), mean = middle.reduce((sum, ms) => sum + ms, 0) / middle.length;
    return Number.isFinite(mean) ? [Math.floor(mean / 10), Math.round(mean / 10)].map((c) => (c >= 6000 ? `${Math.floor(c / 6000)}:${((c % 6000) / 100).toFixed(2).padStart(5, '0')}` : (c / 100).toFixed(2))) : ['DNF'];
  });
}
/** The camera's one solve as the account has it, looked at the moment it is there. */
const theOne = async (app: App, what = 'it is a Full Solve at once') => {
  await until(what, () => counted(app).length === 1);
  const [solve] = counted(app);
  assert.deepEqual([solve.event, solve.timer, solve.videoFit, app.solves.length], ['cfop', 'hand', undefined, app.before + 1], 'one Full Solve timed by hand');
  return structuredClone(solve);
};
const TIME_STAYS = /「違う」で外すのは手順だけです。\s*タイムは記録に残ります。/;
/** The averages shown over the records: of the last 5 and 12. */
const averages = async (page: Page) => (await page.locator('[data-ui="SolveRecords"]').textContent())!;

const signIn = (page: Page) => page.evaluate((session) => {
  localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
  new BroadcastChannel('sb-127-auth-token').postMessage({ event: 'SIGNED_IN', session });
}, session);
const button = (app: App, name: string) => app.page.getByRole('button', { name, exact: true });

const keeping: Record<string, () => Promise<void>> = {
  async 'camera: in the records from the stop on, its turns added to it'() {
    const app = await openApp({ slow: true });
    await app.solveLive();
    const at = await theOne(app);
    assert.deepEqual([at.turns, at.penalty, typeof at.inspectionMs, at.scramble], [undefined, undefined, 'number', 'R U F'], 'the time alone');
    assert.ok(at.ms > 850 && at.ms < 2500, `${at.ms} ms`);
    await app.page.getByText('タイムは記録しました。').first().waitFor();
    // Set while it is read, +2 and the star stay.
    await app.page.locator('[data-ui="PenaltyButtons"]').getByText('+2').click();
    await app.page.locator('[data-ui="FavoriteButton"]').click();
    await until('+2 and the star', () => counted(app)[0].penalty === 'plus2' && !!counted(app)[0].favorite);
    if (SHOTS) await app.page.screenshot({ path: join(SHOTS, 'camera-reading.png'), fullPage: true });
    await app.letRead();
    await until('the turns come', () => counted(app)[0].turns?.length === 3);
    const read = await theOne(app);
    assert.deepEqual([read.id, read.recordedAt, read.ms, read.penalty, read.favorite, read.inspectionMs, read.turns!.at(-1)!.t], [at.id, at.recordedAt, at.ms, 'plus2', true, at.inspectionMs, at.ms], 'the same solve, its time to the millisecond');
    await app.page.locator('[data-ui="SolveStages"], [data-ui="StagesArea"]').first().waitFor();
    await app.page.getByText(TIME_STAYS).waitFor();
    if (SHOTS) {
      const usual = app.page.viewportSize()!;
      for (const [name, width, height] of SCREENS) for (const colorScheme of ['light', 'dark'] as const) {
        await app.page.setViewportSize({ width, height });
        await app.page.emulateMedia({ colorScheme });
        await app.page.waitForTimeout(500);
        await app.page.screenshot({ path: join(SHOTS, `result-${name}-${colorScheme}.png`), fullPage: true });
      }
      await app.page.setViewportSize(usual);
    }
    // And after it is read.
    await app.page.locator('[data-ui="PenaltyButtons"]').getByText('DNF').click();
    await until('DNF', () => counted(app)[0].penalty === 'dnf');
    assert.equal(counted(app)[0].turns?.length, 3, 'with its turns');
    await button(app, '違う').click();
    await app.says('タイムは記録に残っています。');
    await until('the turns are off', () => !counted(app)[0].turns);
    const { penalty, favorite, ...rest } = await theOne(app);
    assert.deepEqual([rest, penalty, favorite], [at, 'dnf', true], 'and all the rest as it was at the stop');
    await listed('opened again', app, 1, CAMERA_MARK);
    await app.close();
  },
  async 'camera: right, and no answer'() {
    await Promise.all([true, false].map(async (answered) => {
      const app = await openApp();
      await app.solveLive();
      await button(app, '違う').waitFor();
      if (answered) {
        await button(app, '合っている').click();
        await app.says('手順も記録に残しました。');
      }
      await button(app, '次へ').or(button(app, '次へSpace')).first().click();
      await app.page.locator('[data-ui="ScrambleHead"]').waitFor();
      await app.page.waitForTimeout(500);
      assert.equal((await theOne(app)).turns?.length, 3, 'the turns stay');
      await app.close();
    }));
  },
  async 'camera: its turns not sure'() {
    const sure = await openApp();
    await sure.solveLive();
    await sure.page.getByText('はっきり読めました').waitFor();
    await until('sure, nothing is said of it', () => counted(sure).length === 1 && counted(sure)[0].turns?.length === 3 && !counted(sure)[0].turnsUnsure);
    await sure.close();
    // Not sure, it counts as any other: only its turns carry the mark, until its solver says that they are right.
    const app = await openApp({ lead: 14 });
    await app.solveLive();
    await app.page.getByText('未確認です').waitFor();
    if (SHOTS) await app.page.screenshot({ path: join(SHOTS, 'camera-unsure.png'), fullPage: true });
    const read = await theOne(app);
    assert.deepEqual([read.turnsUnsure, read.turns?.length, read.penalty], [true, 3, undefined]);
    await app.page.locator('[data-ui="ResultTime.averages"]').waitFor();
    const { page } = app, records = await app.context.newPage();
    await records.goto(`${BASE}/solve/cfop/records/`);
    await records.locator(ROW, { hasText: `${CAMERA_MARK}・未確認` }).waitFor();
    const shown = await averages(records);
    for (const words of averagesOf([...real, read])) assert.ok(words.some((word) => shown.includes(word)), `${words.join(' or ')} with it`);
    if (SHOTS) await records.screenshot({ path: join(SHOTS, 'records-unsure.png') });
    await records.close();
    await page.getByRole('button', { name: '合っている', exact: true }).click();
    await until('its solver knows', () => counted(app).length === 1 && !counted(app)[0].turnsUnsure);
    assert.equal(counted(app)[0].turns?.length, 3);
    await app.close();
  },
  async 'camera: closed while it is read'() {
    const app = await openApp({ slow: true });
    await app.solveLive();
    await app.page.close();
    await app.reopen();
    assert.equal((await theOne(app)).turns, undefined);
    await listed('opened again', app, 1, CAMERA_MARK);
    await app.close();
  },
  async 'camera: offline from before the start, closed while it is read'() {
    const app = await openApp({ slow: true });
    await app.solveLive({ ready: () => app.context.setOffline(true) });
    await app.page.close();
    assert.equal(counted(app).length, 0, 'not sent yet');
    await app.context.setOffline(false);
    await app.reopen();
    await theOne(app, 'opened again, it reaches the account from the top page');
    await app.close();
  },
  async 'camera: offline, read, then back online'() {
    const app = await openApp();
    await app.solveLive({ ready: () => app.context.setOffline(true) });
    await button(app, '合っている').click();
    await app.says('手順も記録に残しました。');
    assert.equal(counted(app).length, 0, 'not sent yet');
    await app.context.setOffline(false);
    assert.equal((await theOne(app, 'back online, it reaches the account')).turns?.length, 3);
    await app.close();
  },
  async 'camera: signed out'() {
    const app = await openApp({ signedIn: false, simulator: true, slow: true });
    await app.solveLive();
    const [at] = await onDevice(app.page) as Counted[];
    assert.deepEqual([at.event, at.turns], ['cfop', undefined], 'the device has it at once');
    await app.letRead();
    await until('then its turns', async () => ((await onDevice(app.page)) as Counted[])[0].turns?.length === 3);
    const all = await onDevice(app.page) as Counted[];
    assert.deepEqual([all.length, all[0].id, all[0].ms], [1, at.id, at.ms], 'the same one');
    assert.deepEqual(app.writes, [], 'nothing is sent');
    await app.close();
  },
  async 'camera: the account coming in while it is timed'() {
    const app = await openApp({ signedIn: false, simulator: true });
    await app.solveLive({ timing: () => signIn(app.page) });
    assert.equal((await theOne(app)).penalty, undefined);
    await app.close();
  },
  async 'camera: the reader fails'() {
    const cases: [Broken, string][] = [
      ['look', '途中で問題が起き、手順は読めませんでした。'], ['finish', '途中で問題が起き、手順は読めませんでした。'], ['unsolved', '止めたとき、キューブはそろっていませんでした。'],
    ];
    await Promise.all(cases.map(async ([breaks, words]) => {
      const app = await openApp({ breaks });
      await app.solveLive();
      await app.says(words, 8000);
      const solve = await theOne(app);
      assert.deepEqual([solve.turns, solve.penalty], [undefined, undefined], `${breaks}: the time counts, and is no DNF`);
      if (SHOTS) await app.page.screenshot({ path: join(SHOTS, `camera-unread-${breaks}.png`), fullPage: true });
      await listed(breaks, app, 1, CAMERA_MARK);
      await app.close();
    }));
  },
  async 'camera: deleted while it is read'() {
    const app = await openApp({ slow: true });
    await app.solveLive();
    await theOne(app);
    await app.page.locator('[data-ui="SolveRecordPage.delete"]').click();
    await app.page.locator('[data-ui="SolveRecordPage.deleteConfirm"]').click();
    await app.page.locator('[data-ui="ScrambleHead"]').waitFor();
    await until('deleted', () => counted(app).length === 0);
    await app.letRead();
    await app.page.waitForTimeout(1500);
    assert.equal(app.solves.length, real.length, 'it does not come back');
    await app.close();
  },
  async 'camera: left while it is read'() {
    // In the records meanwhile: the turns come all the same, and to one deleted there they do not.
    await Promise.all([false, true].map(async (deleted) => {
      const app = await openApp({ slow: true });
      await app.solveLive();
      await theOne(app);
      await app.page.locator('header a[href="/"]').first().click();
      await app.page.locator('a[href^="/solve/cfop"]').first().click();
      await app.page.locator('a[href^="/solve/cfop/records"]').first().click();
      await app.page.locator(ROW).filter({ hasText: CAMERA_MARK }).click();
      await app.page.locator('[data-ui="SolveRecordPage.delete"]').waitFor();
      if (deleted) {
        await app.page.locator('[data-ui="SolveRecordPage.delete"]').click();
        await app.page.locator('[data-ui="SolveRecordPage.deleteConfirm"]').click();
        await until('deleted', () => counted(app).length === 0);
      }
      await app.letRead();
      if (deleted) await app.page.waitForTimeout(1500);
      else await until('the turns come', () => counted(app)[0].turns?.length === 3);
      assert.equal(counted(app).length, deleted ? 0 : 1);
      await app.close();
    }));
  },
  async 'camera: the best, and the averages'() {
    const history = (evaluationFixtures().cfop as Row[]).slice(0, 40), app = await openApp({ history });
    await app.solveLive();
    const solve = await theOne(app), seconds = (solve.ms / 1000).toFixed(3);
    await app.page.locator('[data-ui="ResultTime.judged"][data-look="best"]').waitFor();
    const under = (await app.page.locator('[data-ui="ResultTime.averages"]').textContent())!;
    const wanted = averagesOf([...history, solve]);
    for (const words of wanted) assert.ok(words.some((word) => under.includes(word)), `the result: ${words.join(' or ')} in ${under}`);
    if (SHOTS) await app.page.screenshot({ path: join(SHOTS, 'camera-best.png'), fullPage: true });
    await app.reopen('/solve/cfop/records/');
    await app.page.waitForSelector(ROW);
    await app.page.waitForTimeout(1200);
    const list = await averages(app.page);
    for (const word of [...wanted.map((words) => words.find((word) => list.includes(word))), seconds]) assert.ok(word && list.includes(word), `the records: ${wanted.join(' / ')}, Best ${seconds} in ${list.slice(0, 200)}`);
    await app.page.goto(`${BASE}/stats/`);
    await app.page.waitForSelector('[data-ui="StatsPage.grid"]');
    await app.page.waitForTimeout(1500);
    assert.ok((await app.page.locator('[data-ui="StatsPage.grid"]').textContent())!.includes(seconds), 'Best in Stats');
    await app.close();
  },
  async 'camera: wrong, read again from its frames, added to the same solve'() {
    const app = await openApp({ keepFrames: true });
    await app.solveLive();
    await button(app, '違う').click();
    await app.says('映像を端末に残しました', 8000);
    await until('the turns are off', () => counted(app).length === 1 && !counted(app)[0].turns);
    const at = await theOne(app);
    await app.readKept(ADD, async () => { await app.says('タイムは記録にあります。追加すると、手順も加わります。'); }, { clickCount: 2 });
    await app.says(ADDED);
    await until('the turns come back', () => counted(app)[0].turns?.length === 3);
    const read = await theOne(app);
    assert.deepEqual([read.id, read.ms, read.recordedAt, read.turns!.at(-1)!.t], [at.id, at.ms, at.recordedAt, at.ms], 'the same solve, once');
    await app.close();
  },
  async 'camera: chosen by a tap on its picture'() {
    const app = await openApp({ phone: PHONE });
    await openCamera(app);
    await pictured(app, false);
    const place = () => app.page.locator('[data-ui="CameraSolve.picture"]').boundingBox(), before = await place();
    assert.equal(await choose(app).getAttribute('aria-label'), 'カメラを選ぶ。今は前面 広角', 'nothing chosen yet: as before');
    await choose(app).click();
    const dialog = app.page.getByRole('dialog', { name: 'カメラを選ぶ' });
    await dialog.waitFor();
    await pictured(app, true);
    assert.equal(await app.page.locator('[data-ui="ScrambleHead"]').count(), 1, 'the press started nothing');
    assert.deepEqual(await app.page.getByRole('radio').evaluateAll((all) => all.filter((each) => each.closest('dialog')).map((each) => [each.getAttribute('aria-label'), each.getAttribute('aria-checked')])), [
      ['前面 標準、約 1.1 m まで', 'false'], ['前面 広角、約 80 cm まで', 'true'], ['背面 標準、2 m 以上', 'false'], ['背面 広角、約 1.1 m まで', 'false'], ['背面 望遠、2 m 以上', 'false'],
    ]);
    const box = () => dialog.boundingBox(), size = await box();
    await radio(app, '背面 標準').click();
    await until('the camera chosen is opened', async () => (await cameraOf(app)).opens.at(-1)?.camera === 'back');
    await pictured(app, true);
    assert.deepEqual(await box(), size, 'nothing moved');
    assert.equal(await radio(app, '背面 標準').getAttribute('aria-checked'), 'true');
    const usual = app.page.viewportSize()!;
    if (SHOTS) for (const [name, width, height] of [...SCREENS, ['', usual.width, usual.height] as const]) for (const colorScheme of ['light', 'dark'] as const) {
      await app.page.setViewportSize({ width, height });
      await app.page.emulateMedia({ colorScheme });
      await app.page.waitForTimeout(500);
      if (!name) continue;
      await app.page.screenshot({ path: join(SHOTS, `chooser-${name}-${colorScheme}.png`) });
      await app.page.keyboard.press('Escape');
      await app.page.waitForTimeout(300);
      await app.page.screenshot({ path: join(SHOTS, `scramble-${name}-${colorScheme}.png`) });
      await choose(app).click();
    }
    // Quickly one after the other, and the app left and come back to.
    for (const name of ['前面 標準', '背面 望遠', '背面 広角', '前面 広角', '背面 望遠']) await radio(app, name).click();
    await until('the last one is opened', async () => (await cameraOf(app)).opens.at(-1)?.camera === 'back tele');
    await pictured(app, true);
    const seen = (state: string) => app.page.evaluate((state) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    await seen('hidden');
    const only = async (open: number) => { const { opens, closed } = await cameraOf(app); return opens.length - new Set(closed).size === open; };
    await until('let go of', () => only(0));
    await seen('visible');
    await pictured(app, true);
    await until('one camera is open', () => only(1));
    await app.page.keyboard.press('Escape');
    await pictured(app, false);
    assert.deepEqual(await place(), before);
    assert.equal(await choose(app).getAttribute('aria-label'), 'カメラを選ぶ。今は背面 望遠');
    // The guide goes on with it, looking closer where the cube is.
    await app.page.getByText('スクランブルを確かめました。').first().waitFor();
    await until('more pixels of the part round the cube', async () => (await cameraOf(app)).asked.at(-1) === 'cfop-camera://next?x=400&y=501&side=200');
    const { opens, notes } = await cameraOf(app);
    assert.deepEqual([opens.at(-1)!.kind, opens.at(-1)!.reach], ['back-telephoto', 700], 'the report says which');
    assert.ok(Object.keys(notes.findLast(({ name }) => name === 'byCamera')!.value).length > 1, 'and how the cube was seen with each');
    // Remembered.
    await app.reopen('/camera-solve/');
    await until('opened again with the same', async () => (await cameraOf(app)).opens.at(-1)?.camera === 'back tele');
    await app.close();
  },
  async 'camera: its picture is no button while the clock runs'() {
    const app = await openApp({ phone: PHONE });
    await openCamera(app);
    await pictured(app, false);
    const middle = async (of: string) => { const { x, y, width, height } = (await app.page.locator(`[data-ui="${of}"]`).boundingBox())!; return [x + width / 2, y + height / 2] as const; };
    const [cube, picture] = [await middle('CameraSolve.cube'), await middle('CameraSolve.picture')];
    await app.page.mouse.click(...cube);
    await app.page.locator('[data-ui="ScrambleHead"]').waitFor({ state: 'detached' });
    assert.equal(await choose(app).count(), 0, 'the inspection');
    await app.page.mouse.down();
    await app.page.waitForTimeout(600);
    assert.equal(await choose(app).count(), 0, 'a held press');
    await app.page.mouse.up();
    await app.page.locator('[aria-label="タップしてタイマーを停止"]').first().waitFor();
    assert.equal(await choose(app).count(), 0, 'the clock');
    // Another camera looking at the user meanwhile leaves the clock alone.
    await app.page.evaluate(() => (window as unknown as { camera: Camera }).camera.moved());
    await app.page.waitForTimeout(700);
    await app.page.mouse.click(...picture);
    await app.page.locator('[data-ui="CameraSolve.result"]').waitFor();
    assert.equal(await app.page.getByRole('dialog').count(), 0);
    await until('the solve is kept', () => counted(app).length === 1);
    await app.close();
  },
  async 'camera: the one used before there was a choice'() {
    for (const [camera, phone, name, id] of [
      [{ facing: 'back', way: 'native', view: 'standard' }, PHONE, '背面 標準', 'back'], [{ facing: 'back', view: 'wide' }, PHONE, '背面 広角', 'back ultra'],
      [{ facing: 'front', view: '3:4' }, PHONE, '前面 広角', 'front ultra'], [{ camera: 'back-telephoto' }, [PHONE[0], PHONE[2]], '背面 標準', 'back'],
    ] as const) {
      const app = await openApp({ phone: [...phone], camera });
      await openCamera(app);
      assert.equal(await choose(app).getAttribute('aria-label'), `カメラを選ぶ。今は${name}`);
      assert.equal((await cameraOf(app)).opens.at(-1)?.camera, id);
      await app.close();
    }
  },
  async 'camera: its frames kept in two parts, and read again so'() {
    const app = await openApp({ phone: PHONE, keepFrames: true });
    await app.solveLive();
    await app.page.getByRole('button', { name: '違う' }).click();
    await app.says('映像を端末に残しました', 8000);
    const files = await app.page.evaluate(() => (window as unknown as { keptFiles: string[] }).keptFiles);
    for (const name of ['00000.jpg', '00005-near.jpg', 'times.json', 'solve.json']) assert.ok(files.includes(name), `${name} of ${files.length}`);
    await app.readKept(ADD);
    assert.deepEqual(await app.page.evaluate(() => (window as unknown as { read: object }).read), { kept: true, whole: { width: 1800, height: 1800 }, part: [100, 2, true] });
    await app.close();
  },
  async 'camera: no room'() {
    const app = await openApp({ signedIn: false, simulator: true });
    await app.solveLive({ timing: () => app.page.evaluate(() => {
      const open = indexedDB.open.bind(indexedDB), transaction = IDBDatabase.prototype.transaction;
      Object.assign(window, { mend() { indexedDB.open = open; IDBDatabase.prototype.transaction = transaction; } });
      indexedDB.open = () => { throw new Error('full'); };
      IDBDatabase.prototype.transaction = () => { throw new Error('full'); };
    }) });
    await app.says('このソルブをまだ記録に残せていません。', 8000);
    await app.page.evaluate(() => (window as unknown as { mend(): void }).mend());
    await button(app, 'もう一度残す').click();
    await button(app, '違う').waitFor();
    assert.equal(((await onDevice(app.page)) as Counted[])[0].turns?.length, 3, 'kept after all');
    await app.close();
  },
  async 'camera: one kept before they counted'() {
    const app = await openApp(), id = (n: number) => VIDEO_ID.replace(/.$/, String(n));
    // After the others, which are made up as of now: so it has averages.
    const timed = { ...video, id: id(1), readFrom: 'camera', recordedAt: new Date().toISOString(), penalty: 'plus2' };
    app.solves.push(timed, { ...timed, id: id(2), recordedAt: '2026-12-24T12:00:00.000Z' }, { ...timed, id: id(3), readFrom: undefined } as Row);
    const show = async (id: string) => {
      await app.reopen(`/solve/cfop/records/detail/?id=${id}`);
      await app.page.locator('[data-ui="SolveRecordPage.delete"]').waitFor();
      await app.page.waitForTimeout(500);
    };
    for (const n of [2, 3]) {
      await show(id(n));
      assert.equal(await button(app, '記録に数える').count(), 0, n === 2 ? 'the camera decided its time' : 'from a file');
    }
    await show(id(1));
    if (SHOTS) await app.page.screenshot({ path: join(SHOTS, 'camera-count.png'), fullPage: true });
    await button(app, '記録に数える').dblclick();
    await until('it counts, once, and is no longer the other', () => counted(app).length === 1 && !app.solves.some((s) => s.id === id(1)));
    const [solve] = counted(app), { ms, penalty } = timed as unknown as Counted;
    assert.deepEqual([solve.ms, solve.penalty, solve.recordedAt, solve.timer, solve.videoFit], [ms, penalty, timed.recordedAt, 'hand', undefined]);
    await button(app, '記録に数える').waitFor({ state: 'detached' });
    await app.page.locator('[data-ui="ResultTime.averages"]').waitFor();
    await app.page.locator('[data-ui="FavoriteButton"]').click();
    await until('the page goes on with the one that counts', () => !!counted(app)[0].favorite);
    assert.equal(app.videos().length, 2, 'the others stay');
    await app.close();
  },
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
    assert.deepEqual([solve.event, solve.recordedAt, solve.ms, solve.turns!.at(-1)!.t, solve.videoFit], ['cfop', KEPT_AT, 1500, 1500, undefined], 'a Full Solve, when it was solved, from at rest to solved');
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
    const after = await averages(app.page);
    assert.notEqual(after, before, 'the averages are worked out again');
    for (const words of averagesOf([...real, solve])) assert.ok(words.some((word) => after.includes(word)), `${words.join(' or ')} with it`);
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
    // The session known only after the press: the page stays, and the reading goes on.
    const app = await openApp({ signedIn: false, simulator: true, kept: { name: KEPT_NAME } });
    await app.page.goto(`${BASE}/camera-solve/`);
    await app.page.locator('[data-ui="KeptSolves.read"]').click();
    await signIn(app.page);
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
  async 'video: its solves, one opened, put right and linked; nothing is kept'() {
    const app = await openApp(), { page } = app;
    await app.context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(`${BASE}/video-solve/`);
    await page.getByRole('button', { name: '動画を選ぶ' }).click();
    const rows = page.locator('[data-ui="VideoSolve.solve"]');
    await rows.first().waitFor();
    assert.deepEqual((await rows.allTextContents()).map((text) => text.replace(/\s/g, '')), ['1回目未確認1.0〜1.8秒0.800', '2回目未確認5.0〜5.8秒0.800']);
    await rows.nth(1).click();
    const one = page.locator('[data-ui="VideoSolveOne"]'), copy = page.locator('[data-ui="VideoSolveOne.copy"]');
    const linked = async () => { await copy.click(); await app.says('コピーしました'); return decodeSolveLink(new URL(await page.evaluate(() => navigator.clipboard.readText())).searchParams.get('d')!)!; };
    await one.getByText('5.0〜5.8 秒').first().waitFor();
    // A side is taken until one is chosen.
    const sides = one.getByRole('radio'), first = await linked();
    assert.deepEqual([await sides.allTextContents(), first.turns!.length, first.ms, first.timer], [['F', 'R', 'B', 'L'], 3, 800, 'hand']);
    await one.getByRole('radio', { name: 'B', exact: true }).click();
    const opposite = await linked();
    assert.deepEqual(opposite.holds!.map(({ holding }) => holding), [{ top: 'white', front: 'green' }], 'the camera opposite the solver: as it was read');
    await one.getByRole('radio', { name: 'F', exact: true }).click();
    const turned = await linked();
    assert.deepEqual([turned.holds!.map(({ holding }) => holding), turned.turns], [[{ top: 'white', front: 'blue' }], opposite.turns], 'on the solver\'s side: the hold turns, the turns stay');
    // Its scramble: one it does not lead from, one that is none, and its own.
    const type = page.getByRole('textbox'), press = one.getByRole('button', { name: '読む', exact: true });
    await type.fill('R U F2');
    await press.click();
    await app.says('このスクランブルからはつながりませんでした。');
    assert.equal(await one.getByText('未確認').count(), 1);
    await type.fill('R U Q');
    await app.says('この書き方は読めません。');
    assert.ok(await press.isDisabled());
    await type.fill('R  U F');
    await press.click();
    await app.says('スクランブルからつながりました。');
    assert.deepEqual([await one.getByText('未確認').count(), (await linked()).scramble], [0, 'R U F']);
    // Between other ends: one in which nothing is solved, then one from an earlier start.
    await one.getByRole('button', { name: '直す' }).click();
    const step = (by: string) => one.getByRole('button', { name: by, exact: true }).click(), set = (end: string) => one.getByRole('button', { name: new RegExp(`^ここを${end}に`) }).click();
    const readIt = one.getByRole('button', { name: 'この間を読む' });
    assert.equal(await one.getByRole('slider', { name: '動画の位置' }).getAttribute('aria-valuemax'), '10', 'as long as its frames, not as its file says');
    for (let i = 0; i < 4; i++) await step('−1');
    await set('始まり');
    await step('+1');
    await step('−0.1');
    await set('終わり');
    assert.ok(await readIt.isDisabled(), 'less than a second');
    await one.getByRole('slider', { name: '動画の位置' }).focus();
    await page.keyboard.press('ArrowRight');
    await set('終わり');
    await readIt.click();
    await app.says('この間では、そろうまでを読めませんでした。');
    await step('+1');
    await set('終わり');
    await readIt.click();
    await one.getByText('1.0〜3.0 秒').first().waitFor();
    const between = await linked();
    assert.deepEqual([between.ms, between.scramble], [2000, 'R U F'], 'its time is from the one to the other');
    await one.getByRole('button', { name: '一覧' }).click();
    assert.equal(await rows.count(), 2);
    assert.equal(await rows.getByText('未確認').count(), 1);
    // One more by hand, left before it is read: not kept in the list.
    await page.getByRole('button', { name: 'ソルブを足す' }).click();
    await one.getByRole('button', { name: 'この間を読む' }).waitFor();
    await one.getByRole('button', { name: '一覧' }).click();
    assert.equal(await rows.count(), 2);
    assert.deepEqual([app.writes.map(({ path }) => path).filter((path) => !path.endsWith('/is_developer')), app.solves.length, (await onDevice(page)).length], [[], app.before, 0], 'nothing is added to the records');
    await app.close();
  },
  // How it looks: an average of five made-up solves, at every size, light and dark. With --shots only.
  async 'video: pictures'() {
    if (!SHOTS) return;
    const solves = evaluationFixtures().cfop.slice(0, 5).map((solve, i) => {
      const from = [16.3, 38.1, 59.8, 81.1, 102.5][i], off = from * 1000 - solve.turns![0].t, last = solve.turns!.at(-1)!.t + off;
      return {
        scramble: solve.scramble, turns: solve.turns!.map((turn) => ({ ...turn, t: turn.t + off })), holds: [{ t: 0, holding: { top: 'white', front: 'green' } }], notation: '',
        fit: -0.4, pace: 3, side: 180, score: -0.2, frames: 300, seen: 300, start: [], range: { from, to: last / 1000 },
      };
    });
    const clip = join(SHOTS, 'clip.webm');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=5:duration=122', '-c:v', 'libvpx', '-b:v', '200k', clip]);
    for (const english of [false, true]) {
      const app = await openApp({ found: solves, english }), { page } = app, tongue = english ? 'en' : 'ja';
      const views = async (name: string) => {
        for (const [screen, width, height] of SCREENS) for (const colorScheme of ['light', 'dark'] as const) {
          if (english && (screen === 'duo-open' || colorScheme === 'dark')) continue;
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme });
          await page.waitForTimeout(400);
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          assert.ok(wide <= 0, `${name}, ${screen}: ${wide} px too wide`);
          await page.screenshot({ path: join(SHOTS, `${name}-${tongue}-${screen}-${colorScheme}.png`), fullPage: true });
        }
      };
      await page.route('**/video-solve/video', (route) => route.fulfill({ path: clip, contentType: 'video/webm' }));
      await page.goto(`${BASE}/video-solve/`);
      const pick = page.locator('[data-ui="VideoSolve"] button');
      await pick.waitFor();
      await views('1-start');
      await pick.click();
      const rows = page.locator('[data-ui="VideoSolve.solve"]');
      await rows.first().waitFor();
      await rows.nth(1).click();
      await page.getByRole('textbox').fill(solves[1].scramble);
      await page.getByRole('button', { name: english ? 'Read' : '読む', exact: true }).click();
      await app.says(english ? 'The moves lead from the scramble.' : 'スクランブルからつながりました。');
      await page.getByRole('button', { name: english ? 'All solves' : '一覧' }).click();
      await rows.first().waitFor();
      await views('2-list');
      await rows.first().click();
      await page.locator('[data-ui="VideoSolveOne.copy"]').waitFor();
      await page.waitForTimeout(1500);
      await views('3-solve');
      await page.getByRole('button', { name: english ? 'Change' : '直す' }).click();
      await page.waitForTimeout(800);
      await views('4-range');
      await app.close();
    }
    rmSync(clip);
  },
  async 'video: no solve in it, in English'() {
    const app = await openApp({ found: [], english: true }), { page } = app;
    await page.goto(`${BASE}/video-solve/`);
    await page.getByRole('button', { name: 'Choose a video' }).click();
    await page.getByText('No solve found').waitFor();
    await page.getByRole('button', { name: 'Add a solve' }).click();
    await page.getByRole('button', { name: 'Read this part' }).click();
    await page.getByText('Unconfirmed').first().waitFor();
    await page.getByRole('button', { name: 'All solves' }).click();
    await page.getByText('1 solve', { exact: true }).waitFor();
    assert.equal(await page.locator('header').getByText('Read a video').count(), 1);
    await app.close();
  },
  async 'signed in'() {
    const app = await openApp();
    await app.keep();
    await app.says(KEPT_UNCOUNTED);
    await until('it reaches the account at once', () => app.videos().length === 1);
    assert.deepEqual((await onDevice(app.page)).map((s) => s.event), [], 'the account has it, the device need not');
    await listed('opened again', app, 1, CAMERA_MARK);
    assert.equal(app.videos().length, 1, 'once');
    await app.close();
  },
  async 'offline, then back online'() {
    const app = await openApp();
    await app.keep(() => app.context.setOffline(true));
    await app.says(KEPT_UNCOUNTED);
    await app.page.waitForTimeout(500);
    assert.equal(app.videos().length, 0, 'offline, nothing is sent');
    await app.context.setOffline(false);
    await until('back online, it reaches the account', () => app.videos().length === 1);
    await app.close();
  },
  async 'offline, then closed'() {
    const app = await openApp();
    await app.keep(() => app.context.setOffline(true));
    await app.says(KEPT_UNCOUNTED);
    await app.page.close();
    await app.context.setOffline(false);
    await app.reopen();
    await until('opened again, it reaches the account from the top page', () => app.videos().length === 1);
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
    await app.says(KEPT_UNCOUNTED);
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
    await app.keep(() => app.page.evaluate(() => {
      indexedDB.open = () => new EventTarget() as IDBOpenDBRequest;
      IDBDatabase.prototype.transaction = () => { throw new DOMException('full', 'QuotaExceededError'); };
    }));
    await app.page.waitForTimeout(1000);
    assert.equal(await app.page.getByText(KEPT_UNCOUNTED, { exact: true }).count(), 0, 'not said before it is kept');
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
    await full.says(KEPT_UNCOUNTED);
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
  const onlyAt = args.indexOf('--only'), only = onlyAt >= 0 ? args[onlyAt + 1] : '';
  const cases = Object.entries(keeping).filter(([name]) => name.includes(only)), results: PromiseSettledResult<void>[] = [];
  // Four at a time: each has a camera's page with its 3D cube.
  await Promise.all([0, 1, 2, 3].map(async (lane) => {
    for (let i = lane; i < cases.length; i += 4) [results[i]] = await Promise.allSettled([cases[i][1]()]);
  }));
  results.forEach((result, i) => console.log(result.status === 'fulfilled' ? `ok: kept ${cases[i][0]}` : `FAILED: ${cases[i][0]}: ${(result.reason as Error).message.split('\n').slice(0, 14).join(' | ')}`));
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
