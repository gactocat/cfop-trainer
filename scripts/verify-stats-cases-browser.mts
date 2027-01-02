// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-stats-cases-browser.mts [base URL] [--only chromium|webkit] [--part cases|stages|bars]
//
// Stats' F2L, OLL and PLL cases, in Chromium and WebKit, for a guest whose
// cube solves (scripts/evaluation-solves.mjs) are put in this browser's
// IndexedDB; nothing is sent. Checked: five rows at most, with the way to
// every case only where there are more; each row's picture (flat, no canvas),
// count and bar, on one scale with every case's page; Time as Recog plus
// Exec; the latest 100 and 12 carried on; a row opens as many solves as its
// count, and one of them its solve; the Cross, OLL and PLL cards' figures those
// of the table's rows in each range, F2L's its four rows added up, and the last
// three's in line side by side; the Cross card's chart: its means the card's
// Moves and Time in each range, all of it in the card, nothing in it to press,
// and a line in its place under five crosses; the stages over time: a bar for each
// day, week or month with a solve, one without an empty place, its four parts as
// long as the figures over it, which add up, the means of the table, each
// period's figures as it is pressed, a day far slower cut, Roux's stages for
// Roux, all in the table's names and colours; back, by the header and by the browser,
// to each page as it was left (range and place), after a reload too; no
// solve timed by a cube, and no page for an unknown case.
// The bars of stages, read from their pixels in both themes: in a solve's row
// (on Stats and in the whole list), over the table, in the stages over time and
// in the cases' rows, each stage begins with its recognition in the faint shade
// of its colour and goes on in the full one, each as long as it took; no faint
// part where there is no recognition or under a pixel of it, no gap inside a
// stage and one between two; the cases' marks in their bar's two shades; and
// what a screen reader hears has each Recog.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import type { SolveStage } from '@/lib/solve/cfop-split';
import { modeRecordStages } from '@/lib/solve/mode-record';
import { dayKey, periodStart, type Period } from '@/lib/solve/solve-analysis';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatStageTime } from '@/lib/solve/solve-stats';
import { expectWorkingBrowser } from './browser-state.mts';
import { copySolve, evaluationFixtures, pllSkipSolve } from './evaluation-solves.mjs';
import { rouxSolves } from './roux-solves.mts';
import { apart, drawnPage, stageShades, type Theme } from './stage-pixels.mts';

const args = process.argv.slice(2);
const given = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const [only, part] = [given('--only'), given('--part')];
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');

const base = (evaluationFixtures().cfop as SolveRecord[]).filter((s) => s.timer === 'cube');
/** The same solves again, older, so there are more than 100. */
const many: SolveRecord[] = [0, 1].flatMap((n) => base.map((s, i) => ({
  ...s, id: `00000000-0000-4000-800${n}-${String(i).padStart(12, '0')}`, recordedAt: new Date(Date.now() - (n * base.length + i + 1) * 3_600_000).toISOString(),
})));
const byHand: SolveRecord[] = [{ id: '00000000-0000-4000-8009-000000000000', version: 1, event: 'cfop', recordedAt: new Date().toISOString(), scramble: "R U R' U'", ms: 20_000, timer: 'hand' }];

async function seed(page: Page, records: readonly SolveRecord[]) {
  await page.goto(`${BASE}/robots.txt`);
  await page.evaluate(async (records) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cfop-solves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('solves', 'readwrite');
    for (const record of records) tx.objectStore('solves').put(record);
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, records as SolveRecord[]);
}

interface Row { id: string; count: number; time: number; recognition: number; execution: number; bar: number; pictures: number; canvases: number }
/** The rows as drawn: figures in ms as written, the bar's share of its place. */
const rowsIn = (page: Page, within: string): Promise<Row[]> => page.evaluate((within) => [...document.querySelectorAll<HTMLElement>(`${within} [data-ui="CaseRows.case"]`)].map((row) => {
  const seconds = [...row.innerText.matchAll(/(\d+)\.(\d{3})s/g)].map((m) => Number(m[1]) * 1000 + Number(m[2]));
  const bar = row.querySelector('[data-ui="SplitBar"]')!;
  return {
    id: row.dataset.case!, count: Number(/Count\s*(\d+)/.exec(row.innerText.replace(/\n/g, ' '))?.[1]), time: seconds[0], recognition: seconds[1], execution: seconds[2],
    bar: bar.getBoundingClientRect().width / bar.parentElement!.getBoundingClientRect().width,
    pictures: row.querySelectorAll('[data-ui="CasePicture"] svg').length, canvases: row.querySelectorAll('canvas').length,
  };
}), within);

const READY = '[data-ui="StatsStages.cases"]';
const at = (page: Page) => { const url = new URL(page.url()); return `${url.pathname.replace(/\/$/, '')}${url.search}`; };
/**
 * The move to this page is drawn. A step through history as a link's move
 * starts (within some 20 ms, sooner than anybody steps) drops that move,
 * which React reports as an error on any page (lib/page-motion.ts).
 */
const arrived = (page: Page) => page.waitForTimeout(500);
const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a}, not ${b}`);
const range = (page: Page) => page.locator('[data-ui="Panel"]', { has: page.locator('[data-ui="StatsStages"]') }).last().getByRole('radiogroup').first();
const fits = async (page: Page, where: string) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways`);

function checkRows(rows: Row[], where: string) {
  assert.ok(rows.length > 0, where);
  for (const [i, row] of rows.entries()) {
    assert.equal(row.pictures, 1, `${where} ${row.id}: a picture`);
    assert.equal(row.canvases, 0, `${where} ${row.id}: drawn flat`);
    assert.equal(row.recognition + row.execution, row.time, `${where} ${row.id}: Recog and Exec make Time`);
    assert.ok(row.count > 0, `${where} ${row.id}: its count`);
    assert.ok(i === 0 || rows[i - 1].time >= row.time, `${where}: slowest first`);
    assert.ok(Math.abs(row.bar - row.time / rows[0].time) < 0.02, `${where} ${row.id}: its bar ${row.bar.toFixed(3)} on the slowest's scale`);
  }
}

/**
 * A card's figures: the table's in its order, then the cross's own, the times to the
 * thousandth and adding up. The Cross, OLL and PLL cards' are their rows; the
 * F2L card's the four pairs' rows added up, in a range with no pair skipped.
 */
async function checkCard(page: Page, kind: 'cross' | 'f2l' | 'oll' | 'pll', where: string): Promise<boolean> {
  where = `${where} ${kind}`;
  const table = await page.locator('[data-ui="StatsStages.table"] [role="rowgroup"] [role="row"]').evaluateAll((all) => all.map((row) => ({
    name: row.querySelector('[role="rowheader"] span')!.textContent!, cells: [...row.querySelectorAll<HTMLElement>('[role="cell"]')].map((cell) => cell.innerText),
  })));
  const rows = table.filter(({ name }) => (kind === 'f2l' ? /^F2L ?\d$/ : new RegExp(`^${kind}$`, 'i')).test(name.trim()));
  assert.equal(rows.length, kind === 'f2l' ? 4 : 1, `${where}: its rows among ${table.map((row) => row.name)}`);
  const figures = await page.locator(`[data-ui="StatsStages.${kind}"] [data-ui="Figure"]`).evaluateAll((all) => all.map((f) => [f.querySelector('dt')!.innerText, f.querySelector('dd')!.innerText]));
  const own = kind === 'cross' ? ['vs Fewest', '≤ 8 Moves'] : [];
  assert.deepEqual(figures.map(([label]) => label), ['Time', 'Moves', 'TPS', 'Recog', 'Exec', ...own], `${where}: the table's figures, in its order, then the cross's own`);
  const [time, moves, tps, recognition, execution] = figures.map(([, value]) => value);
  const ms = (value: string) => { assert.match(value, /^\d+\.\d{3}$/, where); return Math.round(Number(value) * 1000); };
  assert.equal(ms(recognition) + ms(execution), ms(time), `${where}: Recog and Exec make Time`);
  if (rows.some(({ cells }) => kind === 'f2l' && /Skip/.test(cells.at(-1)!))) return false;
  const sum = (column: number) => rows.reduce((total, { cells }) => total + Number(cells[column].replace('s', '')), 0);
  if (kind === 'f2l') near(Number(moves) * 10, sum(1) * 10, `${where}: Moves the four rows'`);
  else assert.deepEqual([moves, tps], [rows[0].cells[1], rows[0].cells[2]], `${where}: Moves and TPS as the table's`);
  // The table's are cut to the tenth, these rounded to the thousandth.
  for (const [value, column] of [[time, 0], [recognition, 3], [execution, 4]] as const) {
    const over = ms(value) - Math.round(sum(column) * 1000);
    assert.ok(over > -1.5 && over < 100 * rows.length + 1.5, `${where}: ${value} is the table's ${sum(column).toFixed(1)}`);
  }
  return true;
}

/** The Cross card's chart: the means it is drawn and read out with are the card's own; whole, within the card, its words apart, nothing to press. */
async function checkCrossChart(page: Page, where: string): Promise<string> {
  // Drawn anew for a new width by a ResizeObserver, after the resize itself: read before that, it is still the earlier window's.
  await page.waitForFunction(() => {
    const svg = document.querySelector('[data-ui="StatsStages.cross"] [data-ui="CrossChart"] svg');
    return svg && svg.getBoundingClientRect().width === Math.floor(svg.parentElement!.getBoundingClientRect().width);
  }, undefined, { timeout: 10_000 }).catch(() => assert.fail(`${where}: the chart never took the width of its place`));
  const chart = await page.locator('[data-ui="StatsStages.cross"]').evaluate((card) => {
    const svg = card.querySelector('[data-ui="CrossChart"] svg')!;
    const [box, inside] = [svg.getBoundingClientRect(), card.getBoundingClientRect()];
    const paths = [...svg.querySelectorAll('path')];
    const words = [...svg.querySelectorAll('text')].map((el) => el.getBoundingClientRect());
    return {
      label: svg.getAttribute('aria-label')!, role: svg.getAttribute('role'),
      figures: [...card.querySelectorAll<HTMLElement>('[data-ui="Figure"] dd')].slice(0, 2).map((el) => el.innerText),
      key: card.querySelector<HTMLElement>('[data-ui="CrossChart"] > div:last-child')!.innerText,
      paths: paths.length, dots: paths.reduce((sum, path) => sum + path.getAttribute('d')!.split('M').length - 1, 0),
      out: [...svg.querySelectorAll('text, path, line')].filter((el) => {
        const at = el.getBoundingClientRect();
        return at.width + at.height > 0 && (at.left < box.left - 1 || at.right > box.right + 1 || at.top < box.top - 1 || at.bottom > box.bottom + 1);
      }).map((el) => el.outerHTML.slice(0, 120)),
      within: box.left >= inside.left && box.right <= inside.right && box.bottom <= inside.bottom,
      overlaps: words.filter((a, i) => words.some((b, k) => k > i && a.left < b.right && b.left < a.right && a.top + 2 < b.bottom && b.top + 2 < a.bottom)).length,
      pressed: svg.querySelectorAll('a, button, [tabindex]').length,
    };
  });
  const said = /^The cross of (\d+) solves, .* Mean: ([\d.]+) moves, ([\d.]+) s\.$/.exec(chart.label);
  assert.ok(said && chart.role === 'img', `${where}: what the chart says it is: ${chart.label}`);
  assert.deepEqual([said[3], said[2]], chart.figures, `${where}: the chart's means are the card's Time and Moves`);
  assert.equal(chart.paths, 2, `${where}: its dots are two paths, however many`);
  if (/^Solve$/m.test(chart.key)) assert.equal(chart.dots, Number(said[1]), `${where}: a dot for each cross`);
  else {
    assert.match(chart.key, /One dot, up to \d+ solves/, `${where}: its key`);
    assert.ok(chart.dots < Number(said[1]), `${where}: fewer dots than crosses`);
  }
  assert.deepEqual({ out: chart.out, within: chart.within, overlaps: chart.overlaps, pressed: chart.pressed }, { out: [], within: true, overlaps: 0, pressed: 0 }, `${where}: the chart whole in its card`);
  return chart.label;
}

/** The three kinds' cards side by side: of one height to their cases, each row of figures at one place, and no figure cut. */
async function checkRowOfCards(page: Page, where: string) {
  const cards = await page.evaluate(() => ['f2l', 'oll', 'pll'].map((kind) => {
    const card = document.querySelector<HTMLElement>(`[data-ui="StatsStages.${kind}"]`)!;
    const y = (el: Element) => Math.round(el.getBoundingClientRect().top);
    return {
      at: [card, ...card.querySelectorAll('[data-ui="Figure"], [data-ui="StatsStages.cases"]')].map(y),
      cut: [...card.querySelectorAll<HTMLElement>('[data-ui="Figure"] dt, [data-ui="Figure"] dd')].filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.innerText),
    };
  }));
  for (const { at, cut } of cards) {
    assert.deepEqual(at, cards[0].at, `${where}: the cards' rows in line`);
    assert.deepEqual(cut, [], `${where}: every figure whole`);
  }
}

// --- The stages over time

const TREND = '[data-ui="StageTrend"]';
/** `solves` on the days so many back from today (one of them as often as it has solves), newest first. */
const today = new Date();
const onDays = (solves: readonly SolveRecord[], ago: readonly number[]): SolveRecord[] => ago.map((days, i) => ({
  ...solves[i % solves.length], id: `00000000-0000-4000-8005-${String(i).padStart(12, '0')}`,
  recordedAt: new Date(today.getFullYear(), today.getMonth(), today.getDate() - days, 0, 59 - i).toISOString(),
}));
/** The start of each period with a solve, oldest first, and how many it has. */
function periodsOf(solves: readonly SolveRecord[], period: Period): [string, number][] {
  const counts = new Map<string, number>();
  for (const { recordedAt } of solves.toReversed()) {
    const key = dayKey(periodStart(new Date(recordedAt), period));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts];
}
/** Each period's mean recognition by stage in ms, a skip as none, the pairs as one: read from the records themselves. */
function recognitionOf(solves: readonly SolveRecord[], period: Period): Map<string, Record<string, number>> {
  const means = new Map<string, Record<string, number>>();
  const counts = new Map(periodsOf(solves, period));
  for (const record of solves) {
    const key = dayKey(periodStart(new Date(record.recordedAt), period));
    const own = means.get(key) ?? means.set(key, { cross: 0, f2l: 0, oll: 0, pll: 0, fb: 0, sb: 0, cmll: 0, lse: 0 }).get(key)!;
    for (const { stage, recognitionMs } of modeRecordStages(record)!) own[stage.replace(/^f2l\d$/, 'f2l')] += recognitionMs / counts.get(key)!;
  }
  return means;
}
const seconds = (text: string) => text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

/** The chart as drawn: the figures over it and where they stand, each bar's parts from the foot up, and the scale. */
async function trend(page: Page) {
  await page.waitForFunction((within) => {
    const svg = document.querySelector(`${within} svg[data-picked]`);
    return svg && svg.getBoundingClientRect().width === Math.floor(svg.parentElement!.getBoundingClientRect().width);
  }, TREND, { timeout: 10_000 });
  return page.locator(TREND).evaluate((card) => {
    const svg = card.querySelector<SVGElement>('svg[data-picked]')!;
    const [first, second] = card.querySelectorAll<HTMLElement>('[data-ui="StageTrendChart.reading"] > p');
    const box = second.getBoundingClientRect();
    const lines = [...svg.querySelectorAll('g:has(> line)')].map((g) => ({ at: Number(g.querySelector('text')!.textContent), y: g.querySelector('line')!.getBoundingClientRect().top }));
    return {
      picked: svg.dataset.picked!, period: (first.children[0] as HTMLElement).innerText, count: parseInt((first.children[1] as HTMLElement).innerText, 10),
      figures: [...second.children].map((cell) => {
        const [name, value] = [...cell.children] as HTMLElement[];
        const mark = name.querySelector('[aria-hidden]');
        const at = cell.getBoundingClientRect();
        return {
          name: name.innerText.trim(), value: value.innerText, colour: mark && getComputedStyle(mark).backgroundColor,
          tops: [name, value].map((el) => { const range = document.createRange(); range.selectNodeContents(el.lastChild!); return range.getBoundingClientRect().top; }),
          left: at.left - box.left, right: at.right - box.left, room: box.width,
        };
      }),
      bars: [...svg.querySelectorAll<SVGGElement>('[data-bar]')].map((bar) => ({
        key: bar.dataset.bar!, x: bar.getBoundingClientRect().left + bar.getBoundingClientRect().width / 2 - svg.getBoundingClientRect().left,
        parts: [...bar.querySelectorAll('[data-part]')].map((part) => ({ colour: getComputedStyle(part).fill, top: part.getBoundingClientRect().top, bottom: part.getBoundingClientRect().bottom,
          recog: (() => { const at = part.querySelector('[data-recog]')?.getBoundingClientRect(); return at ? { top: at.top, bottom: at.bottom } : null; })() })),
      })),
      cut: [...svg.querySelectorAll<SVGGElement>('[data-cut]')].map((cut) => [cut.dataset.cut!, cut.textContent!]),
      foot: lines[0].y, second: (lines[0].y - lines[1].y) / (lines[1].at - lines[0].at), from: lines[0].at,
    };
  });
}

/** Every bar, pressed one after another: where it stands, its parts and the figures over the chart. The mean of all of them, in seconds. */
async function checkTrend(page: Page, solves: readonly SolveRecord[], period: Period, where: string): Promise<number> {
  where = `${where}, by ${period}`;
  const periods = periodsOf(solves, period);
  const { bars, cut, picked } = await trend(page);
  assert.deepEqual(bars.map((bar) => bar.key), periods.map(([key]) => key), `${where}: a bar for each with a solve`);
  assert.equal(picked, periods.at(-1)![0], `${where}: the latest until one is pressed`);
  // Each at its place in time, so one without a solve between two is an empty place.
  const places = periods.map(([key]) => { const [y, m, d] = key.split('-').map(Number); return period === 'month' ? y * 12 + m : Math.round(Date.UTC(y, m - 1, d) / 86_400_000); });
  const each = (bars.at(-1)!.x - bars[0].x) / (places.at(-1)! - places[0]);
  if (bars.length > 1) bars.forEach((bar, i) => near(bar.x, bars[0].x + (places[i] - places[0]) * each, `${where}: ${bar.key}'s place`));

  const svg = page.locator(`${TREND} svg[data-picked]`);
  const recognition = recognitionOf(solves, period);
  let sum = 0;
  for (const [i, [key, count]] of periods.entries()) {
    await svg.tap({ position: { x: bars[i].x, y: 120 } });
    await page.locator(`${TREND} svg[data-picked="${key}"]`).waitFor();
    const now = await trend(page);
    assert.equal(now.count, count, `${where}: ${key}'s solves`);
    const [mean, ...stages] = now.figures.map(({ value }) => seconds(value));
    assert.equal(stages.length, 4);
    assert.ok(Math.abs(stages.reduce((a, b) => a + b, 0) - mean) < 1e-6, `${where}: ${key}: ${stages} make ${mean}`);
    sum += mean * count;
    const parts = now.bars[i].parts;
    if (cut.some(([name]) => name === key)) continue;
    // A stage of no time (a skip) has no part.
    const drawn = now.figures.slice(1).filter(({ value }) => seconds(value) > 0.1);
    assert.deepEqual(parts.map(({ colour }) => colour), drawn.map(({ colour }) => colour), `${where}: ${key}: the parts in the colours of their names, from the foot up`);
    near(parts[0].bottom, now.foot, `${where}: ${key} stands on 0`);
    drawn.forEach(({ value, name }, part) => near(parts[part].bottom - (parts[part + 1]?.bottom ?? parts[part].top), seconds(value) * now.second, `${where}: ${key}: ${name} as long as it took`));
    drawn.forEach(({ name }, part) => {
      // Its recognition at its foot: as long as it took, and none under a pixel.
      const [{ recog, bottom }, long] = [parts[part], recognition.get(key)![name === 'F2L' ? 'f2l' : name.toLowerCase()] / 1000 * now.second];
      if (long < 0.9) return assert.equal(recog, null, `${where}: ${key}: ${name} has no faint part for ${long.toFixed(2)} px`);
      if (long < 1.1) return;
      assert.ok(recog, `${where}: ${key}: ${name}'s recognition is told from its execution`);
      near(recog.bottom, bottom, `${where}: ${key}: ${name} begins with its recognition`);
      assert.ok(Math.abs(recog.bottom - recog.top - long) < 1, `${where}: ${key}: ${name}'s recognition ${(recog.bottom - recog.top).toFixed(1)} px, not ${long.toFixed(1)}`);
    });
  }
  return sum / solves.length;
}

/** The five figures side by side, none on another, and each kind on one line. */
async function checkReading(page: Page, where: string) {
  const { figures } = await trend(page);
  for (const [i, { name, tops, left, right, room }] of figures.entries()) {
    assert.ok(left >= (figures[i - 1]?.right ?? 0) && right <= room + 0.5, `${where}: ${name} has its place`);
    for (const k of [0, 1]) assert.ok(Math.abs(tops[k] - figures[0].tops[k]) < 0.1, `${where}: ${name} ${k ? 'time' : 'name'} on ${figures[0].name}'s line: ${tops[k]}, ${figures[0].tops[k]}`);
  }
}

const trendPeriod = (page: Page, name: 'Day' | 'Week' | 'Month') => page.locator(TREND).getByRole('radio', { name, exact: true }).tap();
/** The table's rows: their names and marks' colours. */
const tableStages = (page: Page) => page.locator('[data-ui="StatsStages.table"] [role="rowgroup"] [role="row"]').evaluateAll((all) => all.map((row) => ({
  name: row.querySelector('[role="rowheader"] span')!.textContent!.trim(), colour: getComputedStyle(row.querySelector('[aria-hidden]')!).backgroundColor,
})));
const namesOf = async (page: Page) => (await trend(page)).figures.slice(1).map(({ name, colour }) => ({ name, colour: colour! }));

async function checkStageTrend(name: string, browser: Browser) {
  const show = async (records: readonly SolveRecord[], width = 390) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    await seed(page, records);
    await page.goto(`${BASE}/stats`);
    await page.locator('[data-ui="StatsSummary"]').waitFor();
    return page;
  };
  const close = (page: Page) => page.context().close();

  // Days with and without solves, one of a solve far slower, and some of before the last 30 days.
  const ago = [0, 0, 1, 4, 5, 5, 5, 9, 12, 20, 41, 45];
  const cfop = onDays(base, ago);
  const slow = ago.indexOf(9);
  cfop[slow] = { ...copySolve(cfop[slow], cfop[slow].id, new Date(cfop[slow].recordedAt), 74_000), penalty: undefined };
  const page = await show(cfop);
  await checkTrend(page, cfop.filter((_, i) => ago[i] < 30), 'day', `${name}: the days first`);
  assert.deepEqual((await trend(page)).cut, [[dayKey(new Date(cfop[slow].recordedAt)), '74']], `${name}: the slow day alone is cut, its time over it`);
  await checkReading(page, `${name} 390`);
  const table = seconds(await page.locator('[data-ui="StatsStages"] [data-ui="Figure"]', { hasText: 'Mean Time' }).locator('dd').innerText());
  for (const [label, period, called] of [['Week', 'week', /^Week of \w+ \d+$/], ['Month', 'month', /^\w+ \d{4}$/]] as const) {
    await trendPeriod(page, label);
    await page.waitForFunction(([within, called]) => new RegExp(called).test(document.querySelector<HTMLElement>(`${within} [data-ui="StageTrendChart.reading"] p > span`)!.innerText), [TREND, called.source] as const);
    const mean = await checkTrend(page, cfop, period, name);
    assert.ok(Math.abs(mean - table) < 0.011, `${name}: the periods' mean ${mean} is the table's Mean Time ${table}`);
  }
  // In the table's names and colours, its four pairs as F2L.
  const rows = (await tableStages(page)).filter(({ name }) => !/^F2L ?[2-4]$/.test(name)).map((row) => ({ ...row, name: row.name.replace(/^F2L ?1$/, 'F2L') }));
  assert.deepEqual(await namesOf(page), rows, `${name}: the table's stages`);
  await page.setViewportSize({ width: 1280, height: 844 });
  await checkReading(page, `${name} 1280`);
  await close(page);

  // Roux's stages in the table's names and colours, alone and where they are the more; else CFOP's.
  const roux = rouxSolves(5);
  for (const [what, records, count, names] of [
    ['Roux alone', onDays(roux, [0, 1, 1, 3, 8]), 5, ['FB', 'SB', 'CMLL', 'LSE']],
    ['more Roux', onDays([...roux, ...base.slice(0, 2)], [0, 1, 1, 3, 8, 8, 9]), 5, ['FB', 'SB', 'CMLL', 'LSE']],
    ['more CFOP', onDays([...base.slice(0, 3), ...roux.slice(0, 2)], [0, 1, 1, 3, 8]), 3, ['Cross', 'F2L', 'OLL', 'PLL']],
  ] as const) {
    const mixed = await show(records);
    await checkTrend(mixed, records.slice(0, count), 'day', `${name}: ${what}`);
    const [chart, rows] = [await namesOf(mixed), await tableStages(mixed)];
    assert.deepEqual(chart.map((stage) => stage.name), names, `${name}: ${what}`);
    for (const stage of chart) assert.ok(rows.some((row) => row.name.replace(/^(F2L) ?1$/, '$1') === stage.name && row.colour === stage.colour), `${name}: ${what}: ${stage.name} as in the table`);
    await close(mixed);
  }

  // One solve: one bar. None in the last 30 days: weeks first, and by Day a line that says so, with the way back.
  const one = onDays(base, [2]);
  const single = await show(one);
  await checkTrend(single, one, 'day', `${name}: one solve`);
  await close(single);
  const before = onDays(base, [40, 47]);
  const away = await show(before);
  await checkTrend(away, before, 'week', `${name}: none of late`);
  const tall = () => away.locator(TREND).evaluate((card) => card.getBoundingClientRect().height);
  const withChart = await tall();
  await trendPeriod(away, 'Day');
  await away.locator(TREND).getByText('Nothing in this period yet.').waitFor();
  near(await tall(), withChart, `${name}: the card as tall without a chart`);
  await trendPeriod(away, 'Month');
  await checkTrend(away, before, 'month', `${name}: none of late`);
  await close(away);

  // Solves over a minute on the narrowest phone.
  const long = onDays(base, [0, 3]).map((s) => copySolve(s, s.id, new Date(s.recordedAt), 155_000) as SolveRecord);
  const narrow = await show(long, 320);
  await checkTrend(narrow, long, 'day', `${name}: over a minute`);
  await checkReading(narrow, `${name} 320`);
  await fits(narrow, 'solves over a minute at 320 px');
  await close(narrow);
}

// --- The bars of stages, as drawn

interface Piece { stage: SolveStage; ms: number; recognitionMs: number }
const SCALE = 2;

/**
 * A bar's pieces along its middle, each from its recognition to its
 * execution. `gap`: the pixel between two pieces, which the bar's width is
 * shared out after.
 */
function checkBar(page: { at(x: number, y: number): readonly number[] }, box: { left: number; width: number; y: number }, pieces: readonly Piece[], theme: Theme, where: string, whole = 0) {
  const total = Math.max(whole, pieces.reduce((sum, { ms }) => sum + ms, 0));
  const room = box.width - (pieces.length - 1);
  let [faint, left] = [0, box.left];
  for (const [i, { stage, ms, recognitionMs }] of pieces.entries()) {
    const [from, width, here] = [left, (ms / total) * room, `${where}: ${stage}`];
    left += width + 1;
    const cut = (recognitionMs / ms) * width;
    const shades = stageShades(stage, theme);
    // Clear of an edge that falls inside a pixel, and of the bar's round ends.
    const [start, end] = [from + (i === 0 ? 2 : 0.75), from + width - (i === pieces.length - 1 ? 2 : 0.75)];
    const all = (a: number, b: number, shade: 'recog' | 'exec') => {
      for (let x = a; x < b; x += 1 / SCALE) {
        const drawn = page.at(x, box.y);
        assert.ok(apart(drawn, shades[shade]) <= 14, `${here}: ${drawn} at ${(x - from).toFixed(1)} of ${width.toFixed(1)} px, not ${shade}'s ${shades[shade].map(Math.round)} (recognition to ${cut.toFixed(1)})`);
      }
    };
    if (cut > 0.95 && cut < 1.05) continue;
    if (cut < 1) all(start, end, 'exec');
    else {
      all(start, from + cut - 0.75, 'recog');
      all(from + cut + 0.75, end, 'exec');
      faint++;
    }
    // Something else than either piece between two: never lost, and only there.
    if (i < pieces.length - 1 && width > 3) {
      const between = [0, 0.5, 1].map((d) => page.at(from + width + d, box.y));
      assert.ok(between.some((drawn) => Math.min(...[shades, stageShades(pieces[i + 1].stage, theme)].flatMap(({ recog, exec }) => [apart(drawn, recog), apart(drawn, exec)])) > 14), `${here}: nothing between it and the next`);
    }
  }
  return faint;
}

/** The boxes of what `selector` finds, from the page's top left. */
const boxesOf = (page: Page, selector: string) => page.locator(selector).evaluateAll((all) => all.map((el) => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left: left + scrollX, width, y: top + scrollY + height / 2, label: el.getAttribute('aria-label') ?? '', within: el.parentElement!.getBoundingClientRect().width };
}));
/** The pieces of a solve's bar: its stages but those skipped. */
const piecesOf = (record: SolveRecord) => modeRecordStages(record)!.filter((stage) => !stage.skipped && stage.ms > 0);

/** What a screen reader hears of a bar: each stage with its time, and its Recog where it has any. */
function checkLabel(label: string, pieces: readonly Piece[], where: string) {
  const said = label.split(', ');
  assert.equal(said.length, pieces.length, `${where}: ${label}`);
  pieces.forEach(({ ms, recognitionMs }, i) => {
    const recog = formatStageTime(recognitionMs);
    assert.ok(said[i].endsWith(recog === formatStageTime(0) ? ` ${formatStageTime(ms)}` : ` ${formatStageTime(ms)} (Recog ${recog})`), `${where}: "${said[i]}" for ${ms} ms, ${recognitionMs} of them recognition`);
  });
}

async function checkBars(name: string, browser: Browser) {
  const at = (i: number) => new Date(Date.now() - (i + 1) * 3_600_000);
  const uuid = (i: number) => `00000000-0000-4000-8006-${String(i).padStart(12, '0')}`;
  const slow = [1, 4, 4, 4, 4, 4, 4];
  // With much recognition; with so little that some of it is under a pixel; a PLL skipped; Roux's; a DNF on the way.
  const made = [
    copySolve(base[0], '', at(0), 30_000, { recog: slow }), copySolve(base[1], '', at(1), 11_000, { recog: [1, 0.03, 0.03, 0.2, 0.03, 0.03, 1] }),
    pllSkipSolve(base[6], ''), rouxSolves(1)[0], { ...copySolve(base[2], '', at(4), 20_000), penalty: 'dnf' },
  ] as SolveRecord[];
  const records = [...made, ...base.slice(7, 15)].map((record, i) => ({ ...record, id: uuid(i), recordedAt: at(i).toISOString(), ...(i === 4 ? {} : { penalty: undefined }) })) as SolveRecord[];
  for (const [width, colorScheme] of [[320, 'light'], [390, 'dark'], [1280, 'light']] as const) {
    const where = `${name} ${width} ${colorScheme}`;
    const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: SCALE, colorScheme, locale: 'en-US', serviceWorkers: 'block', reducedMotion: 'reduce' });
    const page = await context.newPage();
    await seed(page, records);

    await page.goto(`${BASE}/stats`);
    await page.waitForSelector(READY);
    await page.locator(`${TREND} svg[data-picked]`).waitFor();
    let drawn = await drawnPage(page, SCALE);
    let faint = 0;
    const newest = await boxesOf(page, '[data-ui="StatsSolves"] [data-ui="StageBar"]');
    assert.equal(newest.length, 5, `${where}: the card's five solves, each with its bar`);
    newest.forEach((box, i) => {
      faint += checkBar(drawn, box, piecesOf(records[i]), colorScheme, `${where}, solve ${i + 1}`);
      checkLabel(box.label, piecesOf(records[i]), `${where}, solve ${i + 1}`);
    });
    assert.ok(faint >= 12, `${where}: recognition is seen in the card's bars (${faint})`);

    // Over the table: each method's mean solve.
    const counted = records.filter(({ penalty }) => penalty !== 'dnf').map((record) => modeRecordStages(record)!);
    const bars = await boxesOf(page, '[data-ui="StatsStages"] [data-ui="StageBar"]');
    assert.equal(bars.length, 2, `${where}: CFOP's bar and Roux's`);
    for (const [i, roux] of [false, true].entries()) {
      const own = counted.filter((stages) => stages.some(({ stage }) => stage === 'fb') === roux);
      const pieces = own[0].map(({ stage }) => {
        const same = own.flatMap((stages) => stages.filter((s) => s.stage === stage));
        return { stage, ms: same.reduce((sum, s) => sum + s.ms, 0) / own.length, recognitionMs: same.reduce((sum, s) => sum + s.recognitionMs, 0) / own.length };
      });
      assert.ok(checkBar(drawn, bars[i], pieces, colorScheme, `${where}, ${roux ? 'Roux' : 'CFOP'}'s mean solve`) >= 3, `${where}: recognition is seen in the mean solve`);
      checkLabel(bars[i].label, pieces, `${where}, the mean solve`);
    }

    // The stages over time: its parts' two shades, and the key in greys.
    const parts = await page.locator(`${TREND} [data-part]`).evaluateAll((all) => all.map((part) => {
      const [whole, recog] = [part.getBoundingClientRect(), part.querySelector('[data-recog]')?.getBoundingClientRect()];
      return { stage: (part as SVGElement).dataset.part!, x: whole.left + scrollX + whole.width / 2, top: whole.top + scrollY, bottom: whole.bottom + scrollY, cut: recog ? recog.top + scrollY : null };
    }));
    const split = parts.filter(({ cut }) => cut !== null);
    assert.ok(split.length >= 3 && split.every(({ stage }) => stage !== 'cross'), `${where}: F2L, OLL and PLL in two, the cross whole`);
    for (const { stage, x, top, bottom, cut } of parts) {
      const shades = stageShades(stage as SolveStage, colorScheme);
      if ((cut ?? bottom) - top > 4) assert.ok(apart(drawn.at(x, ((cut ?? bottom) + top) / 2), shades.exec) <= 14, `${where}: ${stage}'s execution over time`);
      if (cut !== null && bottom - cut > 3) assert.ok(apart(drawn.at(x, (cut + bottom) / 2), shades.recog) <= 14, `${where}: ${stage}'s recognition over time`);
    }
    const key = page.locator('[data-ui="StageTrendChart.key"]');
    assert.equal((await key.innerText()).replace(/\s+/g, ' ').trim(), 'Recog Exec', `${where}: what the shades mean`);
    const greys = (await boxesOf(page, '[data-ui="StageTrendChart.key"] [data-ui="PartMark"]')).map((mark) => drawn.at(mark.left + mark.width / 2, mark.y));
    assert.equal(greys.length, 2);
    for (const grey of greys) assert.ok(Math.max(...grey) - Math.min(...grey) <= 16, `${where}: a grey, as it is of every stage: ${grey}`);
    const ground = stageShades('cross', colorScheme).surface;
    assert.ok(apart(greys[0], ground) + 30 < apart(greys[1], ground), `${where}: recognition's the fainter: ${greys}`);
    const apartFromIt = await page.locator(TREND).evaluate((card) => {
      const key = card.querySelector('[data-ui="StageTrendChart.key"]')!.getBoundingClientRect();
      return [...card.querySelectorAll('svg[data-picked] text')].filter((el) => { const a = el.getBoundingClientRect(); return a.left < key.right && key.left < a.right + 4 && a.top < key.bottom && key.top < a.bottom; }).map((el) => el.textContent);
    });
    assert.deepEqual(apartFromIt, [], `${where}: the key on no other words`);
    assert.match(await page.locator('[data-ui="StageTrendChart.reading"] p').nth(1).innerText(), /\(Recog [\d.]+\)/, `${where}: each stage's Recog is heard`);

    // The cases, here and every one of them on their own page.
    const checkCases = async (within: string, stage: SolveStage, shown: Awaited<ReturnType<typeof drawnPage>>) => {
      const rows = await rowsIn(page, within);
      const boxes = await boxesOf(page, `${within} [data-ui="SplitBar"]`);
      assert.equal(boxes.length, rows.length, `${where} ${within}`);
      assert.ok(rows.length > 0, `${where} ${within}: its cases`);
      rows.forEach((row, i) => checkBar(shown, boxes[i], [{ stage, ms: row.time, recognitionMs: row.recognition }], colorScheme, `${where} ${row.id}`));
      // Not those before a name that is for screen readers alone, where the row has a head.
      const marks = (await boxesOf(page, `${within} [data-ui="PartMark"]`)).filter((mark) => mark.width > 0 && mark.within > mark.width);
      assert.ok(marks.length >= 2 && marks.length % 2 === 0, `${where} ${within}: a mark before each name`);
      marks.forEach((mark, i) => assert.ok(apart(shown.at(mark.left + mark.width / 2, mark.y), stageShades(stage, colorScheme)[i % 2 ? 'exec' : 'recog']) <= 14, `${where} ${within}: a mark in its part's shade`));
    };
    for (const [kind, stage] of [['f2l', 'f2l1'], ['oll', 'oll'], ['pll', 'pll']] as const) await checkCases(`[data-ui="StatsStages.${kind}"]`, stage, drawn);
    await page.goto(`${BASE}/stats/f2l`);
    await page.waitForSelector('[data-ui="StatsCases"] [data-ui="CaseRows.case"]');
    await checkCases('[data-ui="StatsCases"]', 'f2l1', await drawnPage(page, SCALE));

    // The whole list: the same part, with no more elements for its two shades.
    await page.goto(`${BASE}/solve/cfop/records`);
    await page.waitForSelector('[data-ui="SolveRow"]');
    drawn = await drawnPage(page, SCALE);
    const listed = await boxesOf(page, '[data-ui="SolveRecords"] [data-ui="StageBar"]');
    assert.equal(listed.length, records.length, `${where}: every solve's bar`);
    listed.forEach((box, i) => checkBar(drawn, box, piecesOf(records[i]), colorScheme, `${where}, listed ${i + 1}`));
    assert.equal(await page.locator('[data-ui="StageBar"] > *').count(), records.reduce((sum, record) => sum + piecesOf(record).length, 0), `${where}: one element a stage`);
    await context.close();
  }
  console.log(`${name}: recognition and execution in the bars of stages`);
}

async function verify(name: string, browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors: string[] = [];
  // WebKit reports a page fetched ahead that a load cut short as an error.
  page.on('pageerror', (error) => { if (!/[?&]_rsc=\S+ due to access control checks/.test(error.message)) errors.push(error.message); });
  await seed(page, many);
  await page.goto(`${BASE}/stats`);
  await page.waitForSelector(READY);

  // Each kind's rows here and on its page, in each range.
  let added = 0;
  const charts = new Set<string>();
  for (const asked of ['all', '12', '100'] as const) {
    if (asked !== 'all') await range(page).getByText(`Latest ${asked}`, { exact: true }).click();
    const query = asked === 'all' ? '' : `?range=${asked}`;
    await page.waitForFunction((search) => location.search === search, query);
    for (const kind of ['cross', 'oll', 'pll'] as const) await checkCard(page, kind, `${name} ${asked}`);
    charts.add(await checkCrossChart(page, `${name} ${asked}`));
    if (await checkCard(page, 'f2l', `${name} ${asked}`)) added++;
    for (const kind of ['f2l', 'oll', 'pll']) {
      const card = `[data-ui="StatsStages.${kind}"]`;
      const rows = await rowsIn(page, card);
      checkRows(rows, `${name} ${kind} ${asked}`);
      assert.ok(rows.length <= 5);
      const all = page.locator(`${card} [data-ui="StatsStages.allCases"]`);
      if (await all.count() === 0) continue;
      assert.equal(rows.length, 5, 'the way to every case only with more than five');
      if (asked === '12') continue;
      const total = Number(/\d+/.exec(await all.innerText())![0]);
      assert.ok(total > 5);
      await all.click();
      await page.waitForURL((url) => url.pathname.startsWith(`/stats/${kind}`));
      const every = await page.waitForSelector('[data-ui="StatsCases"] [data-ui="CaseRows.case"]').then(() => rowsIn(page, '[data-ui="StatsCases"]'));
      assert.equal(at(page), `/stats/${kind}${query}`);
      assert.equal(every.length, total, `${kind}: every case`);
      checkRows(every, `${name} every ${kind} ${asked}`);
      assert.deepEqual(every.slice(0, 5).map((row) => ({ ...row, bar: 0 })), rows.map((row) => ({ ...row, bar: 0 })), `${kind}: the same figures`);
      await fits(page, `/stats/${kind}`);
      await arrived(page);
      await page.goBack();
      await page.waitForSelector(READY);
      assert.equal(at(page), `/stats${query}`);
    }
  }

  assert.equal(charts.size, 3, `${name}: a chart of its own in each range`);
  assert.ok(added > 0, `${name}: F2L was held against its rows in some range`);
  // On a wide screen the three cards stand side by side.
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await checkRowOfCards(page, `${name} ${width}`);
    await checkCrossChart(page, `${name} ${width}`);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await checkCrossChart(page, `${name} 320`);
  await fits(page, '/stats at 320 px');
  await page.setViewportSize({ width: 390, height: 844 });

  // A case twice in one solve, or the most met: as many rows as its count.
  await page.goto(`${BASE}/stats/f2l?range=100`);
  await page.waitForSelector('[data-ui="CaseRows.case"]');
  await page.reload();
  await page.waitForSelector('[data-ui="CaseRows.case"]');
  for (const { id, count } of (await rowsIn(page, '[data-ui="StatsCases"]')).sort((a, b) => b.count - a.count).slice(0, 2)) {
    await page.goto(`${BASE}/stats/f2l/solves?case=${id}&range=100`);
    await page.waitForSelector('[data-ui="SolveRow"]');
    assert.match(await page.locator('[data-ui="StatsCases.range"]').innerText(), /Latest 100/);
    const more = page.locator('[data-ui="StatsCaseSolves"] button', { hasText: /more/i });
    while (await more.count()) await more.click();
    assert.equal(await page.locator('[data-ui="SolveRow"]').count(), count, `${id}: a row for each time it came`);
    assert.equal(await page.locator('[data-ui="StatsCaseSolves.part"]').count(), count);
  }

  // Stats, a case's solves, a solve, and back twice: by the header, then by the browser.
  for (const by of ['header', 'browser'] as const) {
    const back = () => (by === 'header' ? page.locator('[data-ui="AppHeader"] a[data-nav="back"]').first().click() : page.goBack());
    await page.goto(`${BASE}/stats`);
    await page.waitForSelector(READY);
    await range(page).getByText('Latest 100', { exact: true }).click();
    const row = page.locator('[data-ui="StatsStages.pll"] [data-ui="CaseRows.case"] a').nth(2);
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const stats = { at: at(page), y: await scrolled(page) };
    assert.ok(stats.y > 200, 'down the page');
    await row.click();
    await page.waitForSelector('[data-ui="StatsCaseSolves"] [data-ui="SolveRow"]');
    const list = { at: at(page), y: 0 };
    assert.match(list.at, /^\/stats\/pll\/solves\?case=\w+&range=100$/);
    const solve = page.locator('[data-ui="SolveRow"] a').nth(3);
    await solve.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    list.y = await scrolled(page);
    await solve.click();
    await page.waitForSelector('[data-ui="ResultTime"]');
    assert.match(at(page), /^\/solve\/cfop\/records\/detail\?id=/);
    await arrived(page);
    await back();
    await page.waitForSelector('[data-ui="StatsCaseSolves"] [data-ui="SolveRow"]');
    await arrived(page);
    assert.equal(at(page), list.at, `${name} ${by}: back to the case's solves`);
    near(await scrolled(page), list.y, `${name} ${by}: the list where it was left`);
    await back();
    await page.waitForSelector(READY);
    await arrived(page);
    assert.equal(at(page), stats.at, `${name} ${by}: back to Stats, its range kept`);
    near(await scrolled(page), stats.y, `${name} ${by}: Stats where it was left`);
  }

  // From every case's page, the header's back one page at a time; and after loads, by the paths alone.
  await page.locator('[data-ui="StatsStages.oll"] [data-ui="StatsStages.allCases"]').click();
  await page.waitForSelector('[data-ui="StatsCases"] [data-ui="CaseRows.case"]');
  await page.locator('[data-ui="CaseRows.case"] a').last().click();
  await page.waitForSelector('[data-ui="StatsCaseSolves"] [data-ui="SolveRow"]');
  await page.locator('[data-ui="SolveRow"] a').first().click();
  await page.waitForSelector('[data-ui="ResultTime"]');
  const headerBack = page.locator('[data-ui="AppHeader"] a[data-nav="back"]').first();
  for (const reload of [false, true]) {
    if (reload) {
      for (const next of ['StatsCases', 'StatsCaseSolves', 'ResultTime']) {
        await arrived(page);
        await page.goForward();
        await page.waitForSelector(`[data-ui="${next}"]`);
      }
    }
    for (const [selector, path] of [['[data-ui="StatsCaseSolves"] [data-ui="SolveRow"]', /^\/stats\/oll\/solves\?case=OLL-\d+&range=100&from=cases$/], ['[data-ui="StatsCases"] [data-ui="CaseRows.case"]', /^\/stats\/oll\?range=100$/], [READY, /^\/stats\?range=100$/]] as const) {
      if (reload) {
        await page.reload();
        // Where back leads to is in the page's query, which its HTML does not know: React puts it there.
        await page.locator('[data-ui="AppHeader"] a[data-nav="back"][href*="range=100"]').first().waitFor();
      }
      await arrived(page);
      await headerBack.click();
      await page.waitForSelector(selector);
      assert.match(at(page), path);
    }
  }

  // The pictures only read the lists' algorithms: listing a new visitor's presets, which an account would save, is the lists' own.
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('algorithms'))), [], `${name}: nothing is written by looking`);

  // No such case; none timed by a cube.
  await page.goto(`${BASE}/stats/oll/solves?case=OLL-99`);
  await page.getByText('No solves to show.').waitFor();
  assert.equal((await page.goto(`${BASE}/stats/cmll`))?.status(), 404);
  assert.deepEqual(errors, [], `${name}: errors`);
  await context.close();

  for (const records of [[], byHand]) {
    const other = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: 'en-US', serviceWorkers: 'block' });
    const empty = await other.newPage();
    await seed(empty, records);
    await empty.goto(`${BASE}/stats/pll`);
    await empty.getByText('No solves to show.').waitFor();
    await fits(empty, 'an empty list');
    await empty.goto(`${BASE}/stats`);
    await empty.locator(records.length ? '[data-ui="StatsSummary"]' : '[data-ui="StatsEmpty"]').waitFor();
    assert.equal(await empty.locator('[data-ui="StatsStages.cross"], [data-ui^="CrossChart"], [data-ui="StageTrend"]').count(), 0, 'no stages, no chart');
    await other.close();
  }
  // Four crosses have a line that says when the chart comes; the fifth brings it.
  const few = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: 'en-US', serviceWorkers: 'block' });
  const counted = await few.newPage();
  await seed(counted, base.slice(0, 4));
  await counted.goto(`${BASE}/stats`);
  assert.equal(await counted.locator('[data-ui="CrossChart.few"]').innerText(), 'The chart of moves and times comes with 5 crosses (4 so far).');
  assert.equal(await counted.locator('[data-ui="CrossChart"]').count(), 0);
  await seed(counted, base.slice(4, 5));
  await counted.goto(`${BASE}/stats`);
  await counted.locator('[data-ui="CrossChart"] svg').waitFor();
  assert.match(await checkCrossChart(counted, `${name}, five`), /of 5 solves/);
  await few.close();
  console.log(`${name}: Stats' cases, their solves and the way back`);
}

for (const [name, type] of [['chromium', chromium], ['webkit', webkit]] as const) {
  if (only && only !== name) continue;
  const browser = await type.launch();
  try {
    await expectWorkingBrowser(browser);
    if (!part || part === 'cases') await verify(name, browser);
    if (!part || part === 'stages') {
      await checkStageTrend(name, browser);
      console.log(`${name}: the stages over time`);
    }
    if (!part || part === 'bars') await checkBars(name, browser);
  } finally { await browser.close(); }
}
