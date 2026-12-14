// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   npx playwright install chromium   # once
//   node --import ./scripts/register-src-alias.mjs scripts/verify-shown-time-browser.mts [base URL] [--shots <dir>]
//
// Developer mode's scaled times (lib/shown-time.ts) on the screens, Recog
// and Exec each at its own percent. A developer account is played by the
// browser: its session, its document (a PLL algorithm with practice
// times), its solves (seed-review-solves.mts) and the database's yes to
// is_developer are answered here, so nothing reaches a real Supabase.
//
// With both at 80 % and at 120 %, every time read off a screen is that
// share of what it is at 100 % (to the rounding of what is shown), every
// TPS the inverse, and the inspection, the moves and the dates are as at
// 100 %. The one percent kept before reads as both. Then Recog alone
// (60 / 100), Exec alone (100 / 90) and both apart (60 / 90): a Recog
// column or figure moves with Recog, an Exec column, a practice's time and
// a hand-timed solve with Exec, TPS with Exec; each stage's Time is its
// Recog and Exec added, the solve's time the stages', and the records' rows
// are the solves as shown. With developer mode off, the percents chosen
// are ignored. A shared link's page shows the link as it is, whatever the
// viewer's setting; a link made at 60 / 90 (a solve's from Share, a
// practice attempt's) shows what the screen showed, and the post's time is
// the link's. A solve's share image's payload and the replays' length are
// checked too. `--shots` saves the admin console's Times shown at row, a solve's result,
// the records, Stats and a practice's result at 100 / 100 and 60 / 90 at
// 390 px in light and dark.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import { encodePracticeLink, linkSolution, type SharedAttempt } from '@/lib/practice-link';
import { exampleCubeSolve, practiceReplay } from '@/lib/practice-replay';
import { setShownScales, shownMs } from '@/lib/shown-time';
import { shownSolve } from '@/lib/solve/shown-solve';
import { linkedAttempt, linkedSolve } from '@/lib/solve/shown-link';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatShareTime, formatTimerTime } from '@/lib/solve/solve-stats';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';

// --- The developer account's data

const tmp = mkdtempSync(join(tmpdir(), 'shown-time-'));
execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(tmp, 'solves.json')], { stdio: 'ignore' });
const solves = JSON.parse(readFileSync(join(tmp, 'solves.json'), 'utf8')) as SolveRecord[];
rmSync(tmp, { recursive: true, force: true });
const cubeSolve = solves.find((s) => s.timer === 'cube' && !s.penalty && s.inspectionMs !== undefined) ?? solves.find((s) => s.timer === 'cube')!;

const T_PERM = PRESET_ALGORITHMS.T[0];
const now = Date.now();
const day = (d: number) => new Date(now - d * 86_400_000).toISOString();
const times = [1.234, 1.567, 1.891, 2.012, 1.432, 1.678].map((seconds, i) => ({ id: `time-${i}`, seconds, recordedAt: day(i + 1), scope: 'case' }));
const algorithms = [{
  id: 'alg-t', pllId: 'T', auf: 'U0', algorithm: T_PERM, times, isStarred: true, createdAt: day(30), updatedAt: day(1),
}];
const accountDocument = { 'pll-app:algorithms:v1': JSON.stringify(algorithms) };

// A shared practice attempt with a smart cube: its page has the timeline.
const cube = exampleCubeSolve({
  holding: 'yellow-blue', setup: invertAlg(rotationNeutral(T_PERM)), solution: T_PERM, recognitionMs: 820,
  pace: { move: 140, pauses: { 4: 380, 9: 260 } },
})!;
const replay = practiceReplay({ holding: 'yellow-blue', solution: T_PERM, seconds: cube.executionMs / 1000, recognitionMs: cube.recognitionMs, cube })!;
const practiceAttempt: SharedAttempt = {
  practice: 'pll', caseId: 'T', solution: linkSolution(T_PERM), ms: cube.executionMs, recognitionMs: cube.recognitionMs,
  moveCount: replay.moves.length, cube,
};
const practiceData = encodePracticeLink(practiceAttempt)!;
/** The attempt's link as Share makes it at `percents`. */
const practiceDataAt = ({ recog, exec }: Percents) => encodePracticeLink(linkedAttempt(practiceAttempt, { recog: recog / 100, exec: exec / 100 }))!;

// --- A stand-in Supabase

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = {
  id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test',
  app_metadata: { provider: 'email' }, user_metadata: {}, created_at: day(100),
};
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = {
  access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400,
  refresh_token: 'refresh', user,
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

async function standIn(context: BrowserContext) {
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const path = url.pathname;
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(true);
    if (path === '/rest/v1/rpc/save_account_data') return json(2);
    if (path.startsWith('/rest/v1/rpc/')) return json(null);
    if (path === '/rest/v1/account_data') {
      const row = { data: accountDocument, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    if (path === '/rest/v1/solves') {
      const event = url.searchParams.get('event')?.replace(/^eq\./, '');
      const rows = solves.filter((s) => s.event === event).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
      return json(url.searchParams.get('select') === 'id' ? rows.map((r) => ({ id: r.id })) : rows.map((record) => ({ record })));
    }
    return json([]);
  });
}

interface Percents { recog: number; exec: number }
const both = (percent: number): Percents => ({ recog: percent, exec: percent });
const named = ({ recog, exec }: Percents) => `Recog ${recog} / Exec ${exec}`;

/** A browser context signed in as the developer, with `stored` kept as the percents (the shape before: `{ percent }`). */
async function open(scheme: 'light' | 'dark', percents: Percents | { percent: number }, devMode: boolean, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale: 'en-US' });
  await standIn(context);
  await context.addInitScript(({ session, percents, devMode }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: devMode }));
    localStorage.setItem('cfop:dev-time-scale:v1', JSON.stringify(percents));
  }, { session, percents, devMode });
  return context;
}

// --- Reading a screen

/** Every figure (its label and value), the big times and the tables' cells by their column, as text. */
async function readScreen(page: Page): Promise<Map<string, string>> {
  const entries = await page.evaluate(() => {
    const out: [string, string][] = [];
    const seen = new Map<string, number>();
    const add = (key: string, value: string) => {
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      out.push([`${key}#${n}`, value.replace(/\s+/g, ' ').trim()]);
    };
    const visible = (el: Element) => (el as HTMLElement).offsetParent !== null && !el.closest('[aria-hidden="true"], .invisible');
    for (const figure of document.querySelectorAll('[data-ui="Figure"]')) {
      if (!visible(figure)) continue;
      add(`figure:${figure.querySelector('dt')?.textContent?.trim()}`, figure.querySelector('dd')?.textContent ?? '');
    }
    for (const digits of document.querySelectorAll('[data-ui="TimerDigits"]')) if (visible(digits)) add('digits', digits.textContent ?? '');
    for (const table of document.querySelectorAll('[role="table"], table')) {
      if (!visible(table)) continue;
      // A cell's column: the header over it (the one it overlaps most across).
      const heads = [...table.querySelectorAll('[role="columnheader"], thead th')].map((h) => ({ text: h.textContent?.trim() ?? '', box: h.getBoundingClientRect() }));
      const headOf = (cell: Element) => {
        const box = cell.getBoundingClientRect();
        let best = { text: '?', overlap: 0 };
        for (const h of heads) {
          const overlap = Math.min(box.right, h.box.right) - Math.max(box.left, h.box.left);
          if (overlap > best.overlap) best = { text: h.text, overlap };
        }
        return best.text;
      };
      for (const row of table.querySelectorAll('[role="row"], tbody tr')) {
        const name = (row.querySelector('[role="rowheader"], th') ?? row.querySelector('[role="cell"], td'))?.textContent?.trim() ?? '';
        // The row's name without its figures (a stage's share beside it moves with the percents).
        const plain = name.replace(/\d+(\.\d+)?%/g, '').slice(0, 12);
        for (const cell of row.querySelectorAll('[role="cell"], td')) add(`cell:${headOf(cell)}:${plain}`, cell.textContent ?? '');
      }
    }
    for (const row of document.querySelectorAll('[data-ui="SolveRow"], [data-ui="TimeRow"]')) if (visible(row)) add('row', row.textContent ?? '');
    for (const span of document.querySelectorAll('[data-ui="PracticeResult.timeline"] [title]')) add('move', span.getAttribute('title') ?? '');
    return out;
  });
  return new Map(entries);
}

/** The numbers in a text, each with what it is: a time, a TPS, or something kept (moves, inspection, dates, counts). */
function numbers(key: string, text: string): { kind: 'time' | 'tps' | 'kept'; value: number; raw: string }[] {
  const out: { kind: 'time' | 'tps' | 'kept'; value: number; raw: string }[] = [];
  const label = key.toLowerCase();
  // Dates and clock times in a row, and the inspection, as written.
  const stripped = text
    .replace(/\b[A-Z][a-z]{2} \d{1,2}(, \d{4})?\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}( [AP]M)?(?!\.)/g, ' ')
    .replace(/Inspection ?\d+s/g, ' ');
  const re = /(\d+:)?\d+(\.\d+)?( ?TPS|s|%)?/g;
  for (const m of stripped.matchAll(re)) {
    const raw = m[0];
    const [, minutes] = m;
    const tail = m[3]?.trim();
    const number = Number(raw.replace(/ ?TPS|s|%/g, '').replace(/^\d+:/, '')) + (minutes ? Number(minutes.slice(0, -1)) * 60 : 0);
    if (tail === '%') out.push({ kind: 'kept', value: number, raw });
    else if (tail === 'TPS' || /tps/.test(label)) out.push({ kind: raw.includes('.') ? 'tps' : 'kept', value: number, raw });
    else if (/inspection|moves|solves|count|fewest|≤/.test(label)) out.push({ kind: 'kept', value: number, raw });
    else if (raw.includes('.') || minutes || tail === 's') out.push({ kind: 'time', value: number, raw });
    else out.push({ kind: 'kept', value: number, raw });
  }
  return out;
}

/** Each figure read at `percent` against 100 %: times scaled, TPS inverse, the rest the same. */
function compare(where: string, at100: Map<string, string>, scaled: Map<string, string>, percent: number) {
  const scale = percent / 100;
  let times = 0;
  let tps = 0;
  for (const [key, text] of at100) {
    const other = scaled.get(key);
    assert.ok(other !== undefined, `${where}: ${key} missing at ${percent} %`);
    const a = numbers(key, text);
    const b = numbers(key, other);
    if (key.includes('Moves') && /TPS/.test(text)) { /* a row's "54 moves · 4.38 TPS": numbers() reads both */ }
    assert.equal(b.length, a.length, `${where}: ${key} "${text}" / "${other}"`);
    a.forEach((n, i) => {
      const m = b[i];
      // What is shown is cut or rounded: a step of its last digit either way, and a second for the formula's rounding.
      const decimals = (n.raw.split('.')[1] ?? '').replace(/\D/g, '').length;
      const step = 10 ** -decimals * 2.01;
      if (n.kind === 'time') {
        times++;
        // A duration in whole seconds ("12m 05s"): its minutes and seconds are numbers of their own, checked by the time they make.
        assert.ok(Math.abs(m.value - n.value * scale) <= Math.max(step, n.value * scale * 0.002) || key.includes('Total'),
          `${where}: ${key} time ${n.raw} → ${m.raw} at ${percent} % (expected ~${(n.value * scale).toFixed(3)})`);
      } else if (n.kind === 'tps') {
        tps++;
        assert.ok(Math.abs(m.value - n.value / scale) <= step + 0.011, `${where}: ${key} TPS ${n.raw} → ${m.raw} at ${percent} % (expected ~${(n.value / scale).toFixed(2)})`);
      } else if (!key.includes('Total')) {
        assert.equal(m.raw, n.raw, `${where}: ${key} kept ${n.raw} → ${m.raw} at ${percent} %`);
      }
    });
  }
  return { times, tps };
}

/** Screens of practice: every time there is execution, but a Recog figure. */
const PRACTICE_SCREENS = new Set(['case times', 'case time', 'shared practice']);

/**
 * Each figure read at Recog `r` and Exec `e` (percents apart) against 100 %:
 * a Recog column or figure at r, an Exec column and a practice's times at
 * e, TPS at 1 / e. What is made of both (a stage's Time, a solve's time and
 * TPS, the ring's %, Stats' means) is checked by `sums` and `rows`.
 */
function compareSplit(screen: string, at100: Map<string, string>, scaled: Map<string, string>, { recog, exec }: Percents) {
  const where = `${screen} at ${named({ recog, exec })}`;
  let times = 0;
  let tps = 0;
  for (const [key, text] of at100) {
    const other = scaled.get(key);
    // Stats' slowest cases are ordered by their time, which is made of both: one can drop out of the list.
    // (The stages' rows are there: `sums` reads them.)
    if (other === undefined && screen === 'stats') continue;
    assert.ok(other !== undefined, `${where}: ${key} missing`);
    const part = /cell:Recog|figure:Recog/.test(key) ? recog / 100
      : /cell:Exec/.test(key) || PRACTICE_SCREENS.has(screen) ? exec / 100
      : null;
    const tpsOnly = /cell:TPS/.test(key);
    if (part === null && !tpsOnly) continue;
    const a = numbers(key, text);
    const b = numbers(key, other);
    assert.equal(b.length, a.length, `${where}: ${key} "${text}" / "${other}"`);
    a.forEach((n, i) => {
      const m = b[i];
      const decimals = (n.raw.split('.')[1] ?? '').replace(/\D/g, '').length;
      const step = 10 ** -decimals * 2.01;
      if (n.kind === 'time' && part !== null) {
        times++;
        assert.ok(Math.abs(m.value - n.value * part) <= Math.max(step, n.value * part * 0.002),
          `${where}: ${key} time ${n.raw} → ${m.raw} (expected ~${(n.value * part).toFixed(3)})`);
      } else if (n.kind === 'tps') {
        tps++;
        assert.ok(Math.abs(m.value - n.value / (exec / 100)) <= step + 0.011, `${where}: ${key} TPS ${n.raw} → ${m.raw} (expected ~${(n.value / (exec / 100)).toFixed(2)})`);
      } else if (n.kind === 'kept') {
        assert.equal(m.raw, n.raw, `${where}: ${key} kept ${n.raw} → ${m.raw}`);
      }
    });
  }
  return { times, tps };
}

/** A stages table's rows: each stage's Time is its Recog and Exec added; with `total`, the big time is the stages' sum. */
function sums(where: string, read: Map<string, string>, total: boolean) {
  const value = (key: string) => {
    const text = read.get(key);
    return text === undefined || !/\d/.test(text) ? null : Number(/\d+(\.\d+)?/.exec(text)![0]);
  };
  let stages = 0;
  let sum = 0;
  for (const key of read.keys()) {
    const m = /^cell:Time:(.*)#(\d+)$/.exec(key);
    if (!m) continue;
    const [time, recog, exec] = ['Time', 'Recog', 'Exec'].map((column) => value(`cell:${column}:${m[1]}#${m[2]}`));
    if (time === null || recog === null || exec === null) continue;
    // Each cut to the tenth.
    assert.ok(Math.abs(time - (recog + exec)) <= 0.21, `${where}: ${m[1]} Time ${time} is not Recog ${recog} + Exec ${exec}`);
    stages++;
    sum += time;
  }
  assert.ok(stages > 0, `${where}: no stage read`);
  if (total) {
    const digits = read.get('digits#1')!;
    const [, minutes, seconds] = /(?:(\d+):)?(\d+\.\d+)/.exec(digits)!;
    const big = Number(minutes ?? 0) * 60 + Number(seconds);
    assert.ok(Math.abs(big - sum) <= 0.1 * stages + 0.01, `${where}: the time ${digits} is not the stages' ${sum.toFixed(1)}`);
  }
  return stages;
}

/** The records' rows as the solves shown at `percents`: each row starts with its time as the records list writes it. */
function rows(where: string, read: Map<string, string>, percents: Percents) {
  setShownScales({ recog: percents.recog / 100, exec: percents.exec / 100 });
  const listed = solves.filter((s) => s.event === 'cfop').sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  let n = 0;
  for (const [key, text] of read) {
    const m = /^row#(\d+)$/.exec(key);
    if (!m) continue;
    const record = listed[Number(m[1]) - 1];
    // To the thousandth, as the records list writes it.
    const shown = shownSolve(record);
    const want = shown.penalty === 'dnf' ? 'DNF' : shown.penalty === 'plus2' ? `${formatTimerTime(shown.ms + 2000)}+` : formatTimerTime(shown.ms);
    assert.ok(text.startsWith(want), `${where}: row ${m[1]} (${record.timer}) "${text.slice(0, 24)}" is not ${want}`);
    n++;
  }
  setShownScales({ recog: 1, exec: 1 });
  assert.ok(n > 0, `${where}: no row read`);
  return n;
}

// --- The screens

const SCREENS: { name: string; path: string; ready: string; prepare?: (page: Page) => Promise<void> }[] = [
  { name: 'records', path: '/solve/cfop/records', ready: '[data-ui="SolveRow"]' },
  { name: 'solve', path: `/solve/cfop/records/detail?id=${encodeURIComponent(cubeSolve.id)}`, ready: '[data-ui="SolveStages"]' },
  { name: 'stats', path: '/stats', ready: '[data-ui="StatsStages.table"]' },
  { name: 'case times', path: '/pll/T/times', ready: '[data-ui="TimeRow"]' },
  { name: 'case time', path: '/pll/T/times/detail?id=time-0', ready: '[data-ui="CaseTimePage.recorded"]' },
];
const SHARED_PRACTICE = { name: 'shared practice', path: `/s?d=${practiceData}`, ready: '[data-ui="PracticeResult.timeline"] [title]' };

async function waitForDevMode(page: Page) {
  // The settings' admin console row shows once the database has said yes.
  await page.goto(`${BASE}/`);
  await page.locator('[data-ui="HomeSettings.console"]').waitFor({ timeout: 20_000 });
}

async function read(context: BrowserContext, screen: (typeof SCREENS)[number]) {
  const page = await context.newPage();
  await waitForDevMode(page);
  await page.goto(`${BASE}${screen.path}`);
  await page.locator(screen.ready).first().waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1200);
  const screenRead = await readScreen(page);
  await page.close();
  return screenRead;
}

const browser = await chromium.launch();
try {
  const totals = new Map<string, { times: number; tps: number }>();
  for (const screen of SCREENS) {
    const at = async (percents: Percents | { percent: number }, devMode = true) => {
      const context = await open('light', percents, devMode);
      try { return await read(context, screen); } finally { await context.close(); }
    };
    const at100 = await at(both(100));
    assert.ok(at100.size > 0, `${screen.name}: nothing read`);
    for (const percent of [80, 120]) {
      const scaled = await at(both(percent));
      const counted = compare(screen.name, at100, scaled, percent);
      totals.set(`${screen.name} ${percent}`, counted);
      assert.ok(counted.times > 0, `${screen.name}: no time read at ${percent} %`);
      if (percent === 80) assert.deepEqual([...(await at({ percent }))], [...scaled], `${screen.name}: the one percent kept before is both`);
    }
    for (const percents of [{ recog: 60, exec: 100 }, { recog: 100, exec: 90 }, { recog: 60, exec: 90 }]) {
      const scaled = await at(percents);
      const where = `${screen.name} at ${named(percents)}`;
      const counted = compareSplit(screen.name, at100, scaled, percents);
      if (screen.name === 'solve' || screen.name === 'stats') sums(where, scaled, screen.name === 'solve');
      if (screen.name === 'records') counted.times += rows(where, scaled, percents);
      totals.set(`${screen.name} ${percents.recog}/${percents.exec}`, counted);
      assert.ok(counted.times > 0, `${where}: no time read`);
    }
    // Developer mode off: the percents chosen are ignored.
    assert.deepEqual([...(await at({ recog: 60, exec: 90 }, false))], [...at100], `${screen.name}: developer mode off shows the times measured`);
  }
  for (const [name, { times, tps }] of totals) console.log(`${name.padEnd(26)} ${String(times).padStart(3)} times, ${String(tps).padStart(3)} TPS`);
  assert.ok([...totals.values()].some((t) => t.tps > 0), 'no TPS read anywhere');

  // A shared link's page shows the link as it is: a developer at 60 / 90, or with developer mode off, reads what 100 / 100 does.
  const atViewer = async (path: string, percents: Percents, devMode = true) => {
    const context = await open('light', percents, devMode);
    try { return await read(context, { ...SHARED_PRACTICE, path }); } finally { await context.close(); }
  };
  const sharedAt100 = await atViewer(SHARED_PRACTICE.path, both(100));
  assert.deepEqual([...(await atViewer(SHARED_PRACTICE.path, { recog: 60, exec: 90 }))], [...sharedAt100], 'a shared link is shown as it is, whatever the viewer\'s setting');
  // A practice attempt's link made at 60 / 90 shows its time and timeline at Exec's, its recognition at Recog's, TPS at Exec's.
  for (const percents of [{ recog: 60, exec: 90 }, both(80)]) {
    const linkRead = await atViewer(`/s?d=${practiceDataAt(percents)}`, both(100), false);
    const counted = compareSplit('shared practice', sharedAt100, linkRead, percents);
    assert.ok(counted.times > 0 && counted.tps > 0, `the practice link made at ${named(percents)}: nothing read`);
    console.log(`practice link made at ${named(percents)}: ${counted.times} times, ${counted.tps} TPS as shown`);
  }

  // A solve's Share at Recog 60 / Exec 90: the image, the post's text and the link as shown; the link's page reads as the result.
  {
    const context = await open('light', { recog: 60, exec: 90 }, true, 1280);
    const page = await context.newPage();
    await waitForDevMode(page);
    await page.goto(`${BASE}${SCREENS[1].path}`);
    await page.locator(SCREENS[1].ready).waitFor({ timeout: 20_000 });
    await page.waitForTimeout(1200);
    const result = await readScreen(page);
    let posted: { ms: number; penalty: string | null; stages: { ms: number }[] } | null = null;
    page.on('request', (request) => {
      if (request.url().endsWith('/api/share-image') && request.method() === 'POST') posted = request.postDataJSON();
    });
    await page.locator('[data-ui="SolveShare.button"]').first().click();
    const post = decodeURIComponent((await page.locator('[data-ui="SolveShare.x"]').getAttribute('href'))!.split('text=')[1]);
    const [postTime, link] = post.split('\n');
    const expected = linkedSolve(cubeSolve, { recog: 0.6, exec: 0.9 });
    assert.equal(postTime, formatShareTime(expected), 'the post gives the time shown');
    const data = new URL(link).searchParams.get('d');
    assert.equal(data, encodeSolveLink(expected), 'the link carries the solve as shown');
    assert.equal(postTime, formatShareTime(decodeSolveLink(data)!), 'the post\'s time is the link\'s');
    assert.ok(result.get('digits#1')?.replace(/\s/g, '').startsWith(postTime), `the post's time ${postTime} is the result's ${result.get('digits#1')}`);
    console.log(`post and link: ${postTime} as shown (measured ${formatShareTime(cubeSolve)})`);
    await page.locator('[data-ui="SolveShare.image"]').click();
    await page.waitForResponse((response) => response.url().endsWith('/api/share-image'), { timeout: 20_000 });
    assert.ok(posted, 'the share image was asked for');
    const drawn = posted as { ms: number; penalty: string | null; stages: { ms: number }[] };
    setShownScales({ recog: 0.6, exec: 0.9 });
    const shown = shownMs(shownSolve(cubeSolve).ms);
    setShownScales({ recog: 1, exec: 1 });
    assert.ok(cubeSolve.penalty !== 'plus2' && Math.abs(drawn.ms - shown) < 1, `the share image is drawn with the time shown (${drawn.ms} / ${shown})`);
    console.log(`share image: ${cubeSolve.ms} ms drawn as ${drawn.ms} ms`);
    // The link's page, opened by this developer (60 / 90 ignored there), reads as the result: its time, stages, ring and TPS.
    await page.goto(`${BASE}/s?d=${data}`);
    await page.locator('[data-ui="SolveStages"]').waitFor({ timeout: 20_000 });
    await page.waitForTimeout(1200);
    const opened = await readScreen(page);
    let same = 0;
    for (const [key, text] of result) {
      const other = opened.get(key);
      if (other === undefined) continue;
      const a = numbers(key, text);
      const b = numbers(key, other);
      assert.equal(b.length, a.length, `the link's page: ${key} "${text}" / "${other}"`);
      a.forEach((n, i) => {
        // Turn times go in the link to 10 ms: a tenth may tip, a ring's % by one.
        const decimals = (n.raw.split('.')[1] ?? '').replace(/\D/g, '').length;
        const within = n.raw.endsWith('%') ? 1 : 10 ** -decimals * 1.01 + (n.kind === 'tps' ? 0.02 : 0);
        assert.ok(Math.abs(b[i].value - n.value) <= within, `the link's page: ${key} ${n.raw} on the result, ${b[i].raw} on the link`);
        same++;
      });
    }
    assert.ok(same > 10 && opened.get('digits#1') === result.get('digits#1'), `the link's page reads as the result (${same} figures)`);
    console.log(`solve link's page: ${same} figures as the result at 60 / 90`);
    await context.close();
  }

  // A link's replay takes the time it carries: the practice attempt's link made at 100 / 100 and at Recog 60 / Exec 80 (its moves are execution).
  {
    const played: number[] = [];
    for (const percents of [both(100), { recog: 60, exec: 80 }]) {
      const context = await open('light', both(100), true);
      const page = await context.newPage();
      await waitForDevMode(page);
      await page.goto(`${BASE}/s?d=${practiceDataAt(percents)}`);
      const play = page.locator('[data-ui="PracticeResult.play"]').first();
      await play.waitFor({ timeout: 20_000 });
      await page.waitForTimeout(800);
      const started = Date.now();
      await play.click();
      await page.locator('[data-ui="PracticeResult.play"][aria-label="Pause"]').first().waitFor({ timeout: 5_000 });
      await page.locator('[data-ui="PracticeResult.play"][aria-label="Play"]').first().waitFor({ timeout: 30_000 });
      played.push(Date.now() - started);
      await context.close();
    }
    const [full, scaled] = played;
    console.log(`replay: ${full} ms at 100 %, ${scaled} ms at 80 % (attempt ${cube.executionMs} ms)`);
    // The lead before the first move is the same at any scale; the rest is 80 %.
    assert.ok(Math.abs(scaled - full * 0.8) < cube.executionMs * 0.1 + 400, 'the replay plays in the time shown');
  }

  // A solve's replay at 5×: each stage's pause before its first turn at Recog's percent, its turns at Exec's.
  // Timed from the press to its last step, which comes at the lead and the time shown over the pace.
  {
    const played: number[] = [];
    for (const percents of [both(100), { recog: 60, exec: 90 }]) {
      const context = await open('light', percents, true);
      const page = await context.newPage();
      await waitForDevMode(page);
      await page.evaluate(() => localStorage.setItem('cfop:replay-speed:v1', '5'));
      await page.goto(`${BASE}${SCREENS[1].path}`);
      const play = page.locator('[data-ui="ReplayControls.play"]').first();
      await play.waitFor({ timeout: 20_000 });
      await page.waitForTimeout(1000);
      await page.evaluate(() => {
        const w = window as unknown as { lastStep: number };
        const position = document.querySelector('[data-ui="ReplayControls.position"]')!;
        new MutationObserver(() => {
          const [step, last] = (position.textContent ?? '').split(/[/ ]/).map(Number);
          if (step > 0 && step === last) w.lastStep ??= performance.now();
        }).observe(position, { childList: true, subtree: true, characterData: true });
      });
      const pressed = await page.evaluate(() => performance.now());
      await play.click();
      await page.waitForFunction(() => (window as unknown as { lastStep?: number }).lastStep !== undefined, null, { timeout: 60_000 });
      played.push(await page.evaluate((from) => (window as unknown as { lastStep: number }).lastStep - from, pressed));
      // At its end the clock is the result's time, the stages' sum.
      await page.waitForTimeout(500);
      sums(`replay's end at ${named(percents)}`, await readScreen(page), true);
      await context.close();
    }
    setShownScales({ recog: 0.6, exec: 0.9 });
    const shown = shownMs(shownSolve(cubeSolve).ms);
    setShownScales({ recog: 1, exec: 1 });
    const LEAD = 500;
    const [full, scaled] = played;
    const want = LEAD + (full - LEAD) * (shown / cubeSolve.ms);
    console.log(`solve replay: last step at ${Math.round(full)} ms at 100 / 100, ${Math.round(scaled)} ms at 60 / 90 (expected about ${Math.round(want)})`);
    assert.ok(Math.abs(scaled - want) < 200, 'the solve\'s replay plays in the time shown');
  }

  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    for (const scheme of ['light', 'dark'] as const) {
      for (const percents of [both(100), { recog: 60, exec: 90 }]) {
        const tag = `${percents.recog}-${percents.exec}`;
        const context = await open(scheme, percents, true);
        const page = await context.newPage();
        await waitForDevMode(page);
        await page.goto(`${BASE}/console`);
        const row = page.locator('[data-ui="DevModeSettings.timeScale"]').locator('xpath=ancestor::*[@data-ui="SettingRow"][1]');
        await row.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        await row.screenshot({ path: join(SHOTS, `settings-${scheme}-${tag}.png`) });
        for (const [name, path, ready] of [
          ['result', SCREENS[1].path, SCREENS[1].ready],
          ['records', SCREENS[0].path, SCREENS[0].ready],
          ['stats', SCREENS[2].path, SCREENS[2].ready],
          ['practice', SHARED_PRACTICE.path, SHARED_PRACTICE.ready],
        ] as const) {
          await page.goto(`${BASE}${path}`);
          await page.locator(ready).first().waitFor({ timeout: 20_000 });
          await page.waitForTimeout(1500);
          await page.screenshot({ path: join(SHOTS, `${name}-${scheme}-${tag}.png`), fullPage: true });
        }
        await context.close();
      }
    }
    console.log(`screenshots in ${SHOTS}`);
  }
} finally {
  await browser.close();
}
console.log('shown times in the browser ok');
