// Run with Node 24, on a Mac with Xcode and axe (it opens iPhone Duo):
// node --import ./scripts/register-src-alias.mjs scripts/store-screenshots.mts [options]
//
// Takes every App Store screenshot again (docs/app-store/screenshots), after
// the look changed or for a new version: the app built as for the store, in a
// simulator made for each device and deleted after, one at a time, with the same
// invented records (below: nobody's) and a clean status bar. The simulator is
// started and the app installed once; between two languages only the language
// and the records change.
//
// The app is not changed for it. A copy of the built App.app gets, in its web
// files, a page that writes the records where the app keeps a guest's, and a
// script that opens each screen and scrolls or presses by the parts' names
// (`data-ui`), so a changed spacing moves nothing out of place; its analytics
// key is taken out, so nothing is sent.
//
// Options:
//   --app <App.app>   a Release build for the simulator made before; else one is built (npm run ios:sync, xcodebuild)
//   --locale <l,...>  some of LOCALES, or all (the default: those kept in the repository, en-US and ja)
//   --device <d>      one folder of DEVICES
//   --theme <t>       dark (the default) or light, by the app's own setting
//   --only <text,...> the shots whose name has one of these   --out <folder>   instead of docs/app-store/screenshots
//   --sheets <folder> a contact sheet per device and language there
//   --web <folder>    only this: put the records and the script that opens each shot in this copy of the app's web files,
//                     and what to open in store-shots/shots.json (Google Play's pictures are taken in Chromium, play-pictures.mts)
//   --wait <command>  run before each heavy step (the build, each simulator), to wait for a free machine
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { listPresets } from '@/lib/algorithm-presets';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { modeHandSolve, modeRecordStages } from '@/lib/solve/mode-record';
import { generateScramble } from '@/lib/solve/scramble';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { averageOf, countedMs, formatSolveTime } from '@/lib/solve/solve-stats';
import { PLL_IDS, type AlgorithmRecord, type PllId } from '@/types/pll';
import { seeded, solveMaker } from './invented-solves.mts';
import { readLook } from './store-promo-layout.mts';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const APP_ID = 'com.gactocat.cfoptrainer';
const OUT = resolve(option('--out') ?? 'docs/app-store/screenshots');
const SHEETS = option('--sheets');
const THEME = readLook(option).theme;
const BUILT = 'ios/DerivedData/store-screenshots';

// --- The devices App Store Connect has a place for, and the languages with images of their own

interface Device { folder: string; type: string; width: number; height: number; /** The display to take, where there are two. */ display?: string; open?: true; /** How far down the Dynamic Island's middle is, px. */ island?: number; /** Where the bar's time is: width, height, left, top. */ clock: string }
const DEVICES: Device[] = [
  { folder: 'iphone-63', type: 'iPhone 18 Pro', width: 1206, height: 2622, island: 95, clock: '110:50:190:72' },
  { folder: 'iphone-duo-inner', type: 'iPhone Duo', width: 2007, height: 2853, display: '3', open: true, clock: '110:50:1652:118' },
  { folder: 'ipad-13', type: 'iPad Pro 13-inch (M5)', width: 2064, height: 2752, clock: '60:30:48:18' },
];
/** The listing's languages (docs/app-store/metadata): the app's own, and the system's language and region. */
const LOCALES: Record<string, { app: string; language: string; region: string }> = {
  'en-US': { app: 'en', language: 'en-US', region: 'en_US' },
  ja: { app: 'ja', language: 'ja-JP', region: 'ja_JP' },
  'de-DE': { app: 'de', language: 'de-DE', region: 'de_DE' },
  'es-MX': { app: 'es', language: 'es-MX', region: 'es_MX' },
  'fr-FR': { app: 'fr', language: 'fr-FR', region: 'fr_FR' },
  vi: { app: 'vi', language: 'vi-VN', region: 'vi_VN' },
  th: { app: 'th', language: 'th-TH', region: 'th_TH' },
  'zh-Hans': { app: 'zh-Hans', language: 'zh-Hans-CN', region: 'zh_CN' },
  'zh-Hant': { app: 'zh-Hant', language: 'zh-Hant-TW', region: 'zh_TW' },
};
const asked = (option('--locale') ?? 'en-US,ja').split(',');
const locales = asked[0] === 'all' ? Object.keys(LOCALES) : asked;
for (const locale of locales) assert.ok(LOCALES[locale], `--locale ${locale}: not one of ${Object.keys(LOCALES)}`);

// --- The shots, in the order the store shows them

/** What a shot's `act` is given: it runs in the app's page. */
interface Hands {
  device: string;
  sleep: (ms: number) => Promise<void>;
  /** The first element shown of a selector, waited for. */
  see: (selector: string) => Promise<HTMLElement>;
  press: (selector: string) => Promise<void>;
  /** Scrolls down until the element's end stands `gap` px over the window's, if it is not in the window yet. */
  end: (selector: string, gap: number) => Promise<void>;
  /** Space pressed or let go, now or (`at`) at another moment of the page's clock, which it gives back. */
  space: (type: 'keydown' | 'keyup', at?: number) => number;
  /** Where each line of words on the page stands in the window. */
  lines: () => { top: number; bottom: number }[];
  /** Waits until the cube's step buttons (to the start, back, play, forward, to the end) can be pressed, or not, as said of some of them by their place; else the shot fails. */
  steps: (can: Record<number, boolean>) => Promise<void>;
  /** From now on a new record is dated as the newest invented solve, not after the bar's 9:41. */
  date: () => void;
}
/**
 * The records a shot is taken with: all, whose newest solve a smart cube timed
 * (`cube`, where a shot says nothing); or all before it
 * (`before`), for a shot that times one itself.
 */
type Records = 'cube' | 'before';
interface Shot { name: string; path: string; /** On an iPad another page. */ iPadPath?: string; records?: Records; act?: (hands: Hands) => Promise<void>;
  /** In Google Play's windows (play-pictures.mts: `phone`, `seven` and `ten`) in place of `act`, where they need another way; gives how much further the page may be scrolled, so that its end cuts nothing. */
  play?: (hands: Hands) => Promise<number | void> }
const SHOTS: Shot[] = [
  {
    name: '01-result', path: '/solve/cfop/records',
    act: async ({ press, see, sleep }) => {
      await press('[data-ui="SolveRow"] a');
      await see('[data-ui="SolveStages"]');
      await sleep(2500);
      // To the replay's end, stage by stage: the cube solved, the timeline full, and the clock at the time.
      for (let i = 0; i < 7; i++) { await press('[data-ui="ReplayControls"] [data-ui="StepButtons"] button:last-of-type'); await sleep(400); }
    },
  },
  {
    // On an iPad a solve's page ends two thirds down, so there the stages of all the solves: Stats, from their panel on.
    name: '02-stages', path: '/solve/cfop/records', iPadPath: '/stats',
    act: async ({ device, press, see, sleep, end, lines }) => {
      if (device === 'ipad-13') {
        const stages = (await see('[data-ui="StatsStages"]')).closest('[data-ui="Panel"]')!;
        // The fewest moves of every cross and the cases are worked out first, and what comes changes the height.
        for (let i = 0; i < 200 && (i < 10 || stages.querySelector('[data-ui="Loader"]')); i++) await sleep(100);
        if (stages.querySelector('[data-ui="Loader"]')) throw new Error('the stages still load');
        // Under the header, or its edge just behind it: where the promotional image's bottom edge (2601 of 2752 px, store-promo-layout.mts) cuts no words.
        const under = stages.getBoundingClientRect().top - (await see('[data-ui="AppHeader"]')).getBoundingClientRect().bottom;
        const foot = window.innerHeight * 2601 / 2752;
        const words = lines();
        const gap = [16, -2, -4, -6, 8, 4].find((room) => !words.some((line) => line.top - under + room < foot && line.bottom - under + room > foot - 2));
        if (gap === undefined) throw new Error('the bottom edge cuts words wherever the stages stand');
        window.scrollBy({ top: under - gap, behavior: 'instant' });
        return;
      }
      await press('[data-ui="SolveRow"] a');
      await see('[data-ui="SolveStages"]');
      await sleep(2500);
      // The cube where OLL begins, and the whole table under it.
      await press('[data-ui="SolveStages"] [role="rowgroup"] > :nth-child(6) [data-press-up]');
      await end('[data-ui="SolveStages"]', 30);
      // The stages' panel begins right under the replay, which stays in view: no row of figures between them without its names.
      const panel = (await see('[data-ui="SolveStages"]')).closest('[data-ui="Panel"]')!;
      window.scrollBy({ top: panel.getBoundingClientRect().top - (await see('[data-ui="ReplayControls"]')).getBoundingClientRect().bottom - 12, behavior: 'instant' });
      // Where the page ends before that, the row is half under the replay: all of it then, names and all.
      const row = async () => {
        const replay = (await see('[data-ui="ReplayControls"]')).getBoundingClientRect().bottom;
        const figures = (await see('[data-ui="Figures"]')).getBoundingClientRect();
        return figures.bottom > replay ? replay + 8 - figures.top : 0;
      };
      // A scroll right after another is undone as iOS answers the first.
      await sleep(500);
      const hidden = await row();
      if (hidden > 0) window.scrollBy({ top: -hidden, behavior: 'instant' });
      await sleep(1000);
      if (await row() > 1) throw new Error('the row of figures is half under the replay');
    },
    // The time whole and the solve's own, so the replay at its end, and as much of the stages as there is room for.
    play: async ({ device, press, see, sleep, steps }) => {
      await press('[data-ui="SolveRow"] a');
      await see('[data-ui="SolveStages"]');
      await steps({ 1: false, 5: true });
      for (let i = 0; i < 7; i++) { await press('[data-ui="ReplayControls"] [data-ui="StepButtons"] button:last-of-type'); await sleep(400); }
      await steps({ 1: true, 5: false });
      const box = async (selector: string) => (await see(selector)).getBoundingClientRect();
      const header = (await box('[data-ui="AppHeader"]')).bottom;
      // Two columns: the whole table. One: until the scramble is gone, and then on as far as the cube and the buttons, which stay in view, leave the time whole.
      if (device === 'ten') window.scrollBy({ top: (await see('[data-ui="SolveStages"]')).closest('[data-ui="Panel"]')!.getBoundingClientRect().bottom + 8 - window.innerHeight, behavior: 'instant' });
      else window.scrollBy({ top: (await box('[data-ui="ScrambleHead"]')).bottom - header, behavior: 'instant' });
      await sleep(500);
      const time = await box('[data-ui="ResultTime.digits"]');
      const over = device === 'ten' ? header : Math.max(...await Promise.all(['ResultCube', 'ReplayButtons'].map(async (name) => { const part = await box(`[data-ui="${name}"]`); return part.top < time.top ? part.bottom : 0; })));
      if (time.top < over || time.bottom > window.innerHeight) throw new Error(`the time at ${time.top} to ${time.bottom} is not whole under ${over}`);
      // The cube goes up to the header first, then the time under what stays: until its Best would.
      const cube = (await box('[data-ui="ResultCube"]')).top - header;
      return device === 'ten' ? 0 : cube + (await box('[data-ui="BestTag"]')).top - over;
    },
  },
  { name: '03-stats', path: '/stats' },
  {
    name: '04-case', path: '/pll/T',
    act: async ({ press, see, sleep }) => {
      await press('[data-ui="AlgorithmRow.play"]');
      await see('[data-ui="CaseDetail.player"]');
      await sleep(3000);
      // Stopped, and stepped from the start to the same move each time.
      await press('[data-ui="StepButtons.play"]');
      await press('[data-ui="StepButtons"] button:nth-of-type(1)');
      for (let i = 0; i < 7; i++) { await sleep(500); await press('[data-ui="StepButtons"] button:nth-of-type(4)'); }
    },
    // The phone's in the middle of the algorithm, as its words say; the tablets' have none, and show the case itself.
    play: async ({ device, press, see, sleep, steps }) => {
      await press('[data-ui="AlgorithmRow.play"]');
      await see('[data-ui="CaseDetail.player"]');
      await steps({ 1: true });
      await press('[data-ui="StepButtons.play"]');
      await press('[data-ui="StepButtons"] button:nth-of-type(1)');
      await steps({ 1: false, 5: true });
      if (device === 'phone') for (let i = 0; i < 7; i++) { await sleep(500); await press('[data-ui="StepButtons"] button:nth-of-type(4)'); }
      // Long enough for a playback that was not stopped to show.
      await sleep(1500);
      await steps({ 1: device === 'phone', 5: true });
    },
  },
  { name: '05-list', path: '/pll' },
  { name: '06-practice', path: '/pll/random' },
  {
    name: '07-home', path: '/',
    // The settings' second row is clear of the promotional image's bottom edge, which would cut its words.
    act: async ({ device }) => { if (device === 'iphone-63') window.scrollTo({ top: 18, behavior: 'instant' }); },
  },
  {
    name: '08-timing', path: '/solve/cfop', records: 'before',
    act: async ({ space, sleep, date }) => {
      space('keydown'); space('keyup');
      await sleep(6000);
      space('keydown'); await sleep(600);
      const from = space('keyup');
      await sleep(9900);
      date();
      space('keydown', from + 9_856); space('keyup');
      await sleep(4000);
    },
  },
];

// --- The records: a cuber's half year, from about 17 s to about 12

const DAY = 86_400_000;
/** The pace of every solve, moves a second. */
const TPS: [number, number] = [2.4, 6.4];
const random = seeded(20270101);
const between = (lo: number, hi: number) => lo + (hi - lo) * random();
/** A moment `daysAgo` days before today, at an evening hour of this Mac's clock. */
function evening(daysAgo: number, minutes: number): Date {
  const day = new Date(Date.now() - daysAgo * DAY);
  day.setHours(20, minutes, Math.floor(random() * 60), Math.floor(random() * 1000));
  return day;
}

/**
 * The solve the first shots show: the newest, and the best so far. Its seed
 * is one looked for: no stage over in a flash or far too long,
 * and no 1 in its time, which the timer's digits set apart. Should the
 * generator change, look at the stages printed and choose another.
 */
const NEWEST_SEED = 200155;
const newestSolve = (at: Date) => solveMaker(seeded(NEWEST_SEED), { speed: 1.68, tps: TPS })('white', [9_739, 10_339], at).record;
/** A solve that passes solveMaker's checks: among hundreds, one now and then does not (a PLL that is only a turn of the top). */
function checked(make: () => SolveRecord): SolveRecord {
  for (;;) {
    try { return make(); } catch (error) { if (!(error instanceof assert.AssertionError)) throw error; }
  }
}

function inventSolves(): SolveRecord[] {
  const solves: SolveRecord[] = [];
  const DAYS = 182;
  for (let ago = DAYS; ago >= 1; ago--) {
    // Most days a few solves, some none; the last two weeks every day but one.
    const some = ago === 1 ? 9 : ago <= 14 ? (ago === 6 ? 0 : 2 + Math.floor(random() * 5)) : random() < 0.42 ? 1 + Math.floor(random() * 4) : 0;
    const level = 11_900 + 5_200 * (ago / DAYS) ** 1.3;
    const cubeSolve = solveMaker(random, { speed: 20_000 / level, tps: TPS });
    for (let i = 0; i < some; i++) {
      const at = evening(ago, i * 2 + 1);
      const ms = level * between(0.89, 1.13);
      if (ago === 1 && i === some - 1) solves.push(newestSolve(at));
      else if (random() < 0.06) solves.push(modeHandSolve('cfop', generateScramble(random), ms, { inspectionMs: 9_000 }, at));
      else solves.push(checked(() => cubeSolve(random() < 0.85 ? 'white' : 'yellow', [ms * 0.97, ms * 1.03], at).record));
    }
  }
  return solves;
}

const LEARNED: PllId[] = ['Aa', 'Ab', 'F', 'Ga', 'H', 'Ja', 'Jb', 'Ra', 'Rb', 'T', 'Ua', 'Ub', 'Y'];
const LEARNING: PllId[] = ['Gb', 'Gc', 'Z'];

/** Every case's presets, with practice times on the starred ones of the cases learned. */
function inventAlgorithms(): AlgorithmRecord[] {
  const at = new Date(Date.now() - 170 * DAY).toISOString();
  const records = listPresets<AlgorithmRecord, PllId>(null, {
    ids: PLL_IDS, caseOf: (r) => r.pllId, presets: (id) => PRESET_ALGORITHMS[id].map((alg) => splitAuf(alg)),
    create: (pllId, preset) => ({ pllId, auf: preset.auf, algorithm: preset.rest, times: [], isStarred: false, createdAt: at, updatedAt: at }),
  })!;
  const seen = new Set<string>();
  return records.map((record) => {
    if (seen.has(record.pllId)) return record;
    seen.add(record.pllId);
    const learned = LEARNED.includes(record.pllId);
    if (!learned && !LEARNING.includes(record.pllId)) return { ...record, isStarred: true };
    const level = learned ? between(1.5, 2.2) : between(3, 3.8);
    const count = learned ? 12 + Math.floor(random() * 14) : 6;
    const times = Array.from({ length: count }, (_, i) => ({
      id: `time-${record.pllId}-${i}`, seconds: Number((level * between(0.88, 1.2) * (1 + 0.35 * (1 - i / count))).toFixed(3)),
      recordedAt: evening(Math.max(1, Math.round((count - i) * between(1, 4))), 30 + i).toISOString(), scope: 'case' as const,
    }));
    return { ...record, isStarred: true, times, updatedAt: times[times.length - 1].recordedAt };
  });
}

const solves = inventSolves();
const newest = solves[solves.length - 1];
const algorithms = inventAlgorithms();
/** A guest's document as the app keeps it (guest-storage.ts), in one language. */
const guest = (locale: string) => ({
  'pll-app:locale:v1': JSON.stringify(locale),
  'pll-app:practice-settings:v1': JSON.stringify({ colorTheme: THEME }),
  'pll-app:algorithms:v1': JSON.stringify(algorithms),
  'pll-app:pll-selection-presets:v1': JSON.stringify([
    { id: 'learned', name: 'Learned', ids: LEARNED, createdAt: newest.recordedAt },
    { id: 'learning', name: 'Learning', ids: LEARNING, createdAt: newest.recordedAt },
  ]),
});
{
  const times = solves.map(countedMs).reverse();
  console.log(`${solves.length} invented solves; the newest ${formatSolveTime(times[0])}, the best ${formatSolveTime(Math.min(...times))}, ao5 ${formatSolveTime(averageOf(times, 5), { average: true })}, ao12 ${formatSolveTime(averageOf(times, 12), { average: true })}, ao100 ${formatSolveTime(averageOf(times, 100), { average: true })}`);
  assert.equal(Math.min(...times), times[0], 'the newest solve is the best');
  console.log(modeRecordStages(newest)!.map((s) => `${s.stage} ${(s.ms / 1000).toFixed(1)} s, ${s.moves}`).join('; '));
}

// --- In the copy of the app: the page that writes the records, and the script that opens a screen
//
// Both talk with this script through the app's Preferences: which shot to
// show comes as a launch argument (UserDefaults reads those first), and
// store-shots-ready says it is on the screen.

const NATIVE = `const call = (plugin, method, data) => window.Capacitor.nativePromise(plugin, method, data);
const get = async (key) => (await call('Preferences', 'get', { key })).value;
const set = (key, value) => call('Preferences', 'set', { key, value });
const failed = (error) => set('store-shots-ready', 'failed: ' + (error && error.message || error));`;

const SEED_PAGE = `<!doctype html><meta charset="utf-8"><title>Records</title><script type="module">
${NATIVE}
try {
  const seed = await (await fetch('/store-shots/seed.json')).json();
  const shot = await get('store-shots');
  const records = shot.split('/')[2];
  const solves = records === 'cube' ? seed.solves : seed.solves.slice(0, -1);
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('cfop-solves', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction('solves', 'readwrite');
    tx.objectStore('solves').clear();
    for (const solve of solves) tx.objectStore('solves').put(solve);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  await set('cfop:guest:v1', JSON.stringify(seed.guest[shot.split('/')[0]]));
  await set('store-shots-ready', shot);
} catch (error) { failed(error); }
</script>`;

const DRIVER = `(async () => {
${NATIVE}
const SHOTS = {${SHOTS.map((s) => `${JSON.stringify(s.name)}: { act: ${s.act?.toString() ?? 'null'}, play: ${s.play?.toString() ?? 'null'} }`).join(',\n')}};
try {
  const [locale, device, name] = (await get('store-shots') ?? '').split('/');
  const shot = SHOTS[name];
  if (!shot) return;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const see = async (selector) => {
    for (let i = 0; i < 150; i++) {
      const found = [...document.querySelectorAll(selector)].find((element) => element.getBoundingClientRect().height > 0);
      if (found) return found;
      await sleep(100);
    }
    throw new Error('not on the page: ' + selector);
  };
  const press = async (selector) => { (await see(selector)).click(); };
  const end = async (selector, gap) => {
    const below = (await see(selector)).getBoundingClientRect().bottom + gap - window.innerHeight;
    if (below > 0) window.scrollBy({ top: below, behavior: 'instant' });
  };
  const space = (type, at = performance.now()) => {
    const event = new KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: at });
    document.body.dispatchEvent(event);
    return at;
  };
  const steps = async (can) => {
    const as = () => { const all = [...document.querySelectorAll('[data-ui="StepButtons"] button')]; return Object.entries(can).every(([at, pressed]) => all[at - 1]?.disabled === !pressed); };
    for (let i = 0; i < 150; i++) { if (as()) return; await sleep(100); }
    throw new Error('the step buttons are not as they should be: ' + JSON.stringify(can));
  };
  const date = () => {
    const Clock = Date;
    window.Date = class extends Clock { constructor(...given) { super(...(given.length ? given : [${JSON.stringify(newest.recordedAt)}])); } };
  };
  const lines = () => {
    const words = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const found = [];
    while (words.nextNode()) {
      range.selectNodeContents(words.currentNode);
      for (const { top, bottom } of range.getClientRects()) if (bottom - top > 4 && bottom - top < 40) found.push({ top, bottom });
    }
    return found;
  };
  // Where the window's end cuts through a line of words: scrolled a little, within the room free under the header.
  const tidy = () => {
    // The top page has no header, and stays as it opens.
    const header = document.querySelector('[data-ui="AppHeader"]');
    if (window.scrollY > 0 || !header) return;
    const all = lines();
    const free = Math.min(...all.map((line) => line.top)) - header.getBoundingClientRect().bottom - 10;
    const cut = (by) => all.some((line) => line.top - by < window.innerHeight && line.bottom - by > window.innerHeight - 6);
    for (let by = 0; by <= free; by++) if (!cut(by)) { window.scrollTo({ top: by, behavior: 'instant' }); return; }
  };
  // Google Play's: scrolled a little until the picture's end (on a phone over the window's) goes through no words, drawing or
  // button, nor through a row of a table; where none is so, through none of the first two.
  const playing = ['phone', 'seven', 'ten'].includes(device);
  const clear = (more) => {
    const foot = window.shownHeight ?? window.innerHeight;
    const boxes = (selector) => [...document.querySelectorAll('main ' + selector)].map((one) => one.getBoundingClientRect()).filter((box) => box.width > 4 && box.height > 4);
    const drawn = [...lines(), ...['svg', 'img', 'canvas', 'twisty-player'].flatMap(boxes)], pressed = ['a', 'button'].flatMap(boxes);
    const rows = boxes('[role="row"]').map(({ top, bottom }) => ({ top: top + 2, bottom: bottom - 2 }));
    const cuts = (all, by, room = 1) => all.some((box) => box.top - by < foot && box.bottom - by > foot - room);
    const header = document.querySelector('[data-ui="AppHeader"]');
    const free = typeof more === 'number' ? more : header ? Math.min(...lines().map((line) => line.top)) - header.getBoundingClientRect().bottom - 10 : 0;
    for (const [all, room] of [[[...drawn, ...pressed, ...rows], 3], [[...drawn, ...rows], 1], [drawn, 3], [drawn, 1]]) for (let by = 0; by <= free; by++) if (!cuts(all, by, room)) { window.scrollBy({ top: by, behavior: 'instant' }); return; }
    const places = (by) => drawn.filter((box) => cuts([box], by)).map(({ top, bottom }) => Math.round(top) + '-' + Math.round(bottom)).join(' ');
    throw new Error('the end at ' + foot + ' cuts ' + places(0) + '; scrolled by ' + free + ', ' + places(free));
  };
  await see('main');
  await sleep(2500);
  const act = playing && shot.play || shot.act;
  const more = act && await act({ device, sleep, see, press, end, space, date, lines, steps });
  if (playing) clear(more); else tidy();
  // The cubes drawn, what arrives arrived, the scroll bar gone.
  await sleep(3000);
  await set('store-shots-ready', [locale, device, name].join('/'));
} catch (error) { failed(error); }
})();`;

// --- The Mac's side

const run = (command: string, argv: string[]) => execFileSync(command, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }).trim();
const simctl = (...argv: string[]) => run('xcrun', ['simctl', ...argv]);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
function wait() {
  const command = option('--wait');
  if (command) while (spawnSync('sh', ['-c', command], { stdio: 'ignore' }).status !== 0) { /* It waits by itself, for a while. */ }
}
const loud = (command: string, argv: string[]) => {
  const { status } = spawnSync(command, argv, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (status !== 0) throw new Error(`${command} ${argv[0]} failed (${status})`);
};

function buildApp(): string {
  wait();
  console.log('building the web files');
  loud('npm', ['run', 'ios:sync']);
  wait();
  console.log('building the app');
  loud('xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Release', '-sdk', 'iphonesimulator',
    '-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', BUILT, '-scmProvider', 'system', 'ONLY_ACTIVE_ARCH=YES', 'ARCHS=arm64', '-jobs', '4', '-quiet', 'build']);
  return join(BUILT, 'Build/Products/Release-iphonesimulator/App.app');
}

/** The app's web files with the records and the driver, and without the analytics key. */
function prepareWeb(web: string) {
  mkdirSync(join(web, 'store-shots'));
  writeFileSync(join(web, 'store-shots/index.html'), SEED_PAGE);
  writeFileSync(join(web, 'store-shots/driver.js'), DRIVER);
  writeFileSync(join(web, 'store-shots/seed.json'), JSON.stringify({ solves, guest: Object.fromEntries(Object.entries(LOCALES).map(([id, l]) => [id, guest(l.app)])) }));
  const pages = new Set(SHOTS.flatMap((s) => [s.path, s.iPadPath ?? s.path]).map((path) => join(web, path, 'index.html')));
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    assert.ok(html.includes('</body>'), page);
    writeFileSync(page, html.replace('</body>', '<script src="/store-shots/driver.js"></script></body>'));
  }
  for (const name of readdirSync(web, { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.js')) continue;
    const file = join(web, name);
    const code = readFileSync(file, 'utf8');
    if (/["']phc_\w{30,}["']/.test(code)) writeFileSync(file, code.replace(/(["'])phc_\w{30,}\1/g, '$1$1'));
  }
}
if (option('--web')) {
  const web = resolve(option('--web')!);
  prepareWeb(web);
  writeFileSync(join(web, 'store-shots/shots.json'), JSON.stringify(SHOTS.map(({ name, path, records = 'cube' }) => ({ name, path, records }))));
  process.exit(0);
}

/** The app's copy with these web files. */
function prepare(app: string, to: string): string {
  const copy = join(to, 'App.app');
  cpSync(app, copy, { recursive: true });
  prepareWeb(join(copy, 'public'));
  run('codesign', ['--force', '--sign', '-', '--preserve-metadata=entitlements', copy]);
  return copy;
}

interface Sim { id: string; device: Device }
let running: Sim | null = null;

async function boot(device: Device, app: string): Promise<Sim> {
  const { runtimes } = JSON.parse(simctl('list', 'runtimes', '-j')) as { runtimes: { identifier: string; isAvailable: boolean; version: string; supportedDeviceTypes: { name: string; identifier: string }[] }[] };
  const runtime = runtimes.filter((r) => r.isAvailable && r.supportedDeviceTypes.some((t) => t.name.startsWith(device.type)))
    .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0];
  assert.ok(runtime, `no simulator runtime for ${device.type}`);
  const type = runtime.supportedDeviceTypes.find((t) => t.name.startsWith(device.type))!;
  const id = simctl('create', `store-shots ${device.folder}`, type.identifier, runtime.identifier);
  running = { id, device };
  const preferences = join(homedir(), 'Library/Developer/CoreSimulator/Devices', id, 'data/Library/Preferences');
  mkdirSync(preferences, { recursive: true });
  const plist = (name: string, dict: string) => writeFileSync(join(preferences, name), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>${dict}</dict></plist>`);
  // The iPad's Full Screen Apps (Settings, Multitasking & Gestures): no window's corner to pull over the page.
  if (device.type.startsWith('iPad')) plist('com.apple.springboard.plist', '<key>SBChamoisWindowingEnabled</key><false/><key>SBMedusaMultitaskingEnabled</key><false/>');
  simctl('boot', id);
  simctl('bootstatus', id, '-b');
  simctl('ui', id, 'appearance', THEME);
  simctl('status_bar', id, 'override', '--time', '9:41', '--batteryState', 'discharging', '--batteryLevel', '100',
    '--dataNetwork', 'wifi', '--wifiMode', 'active', '--wifiBars', '3', ...(device.type.startsWith('iPad') ? [] : ['--cellularMode', 'active', '--cellularBars', '4', '--operatorName', '']));
  simctl('install', id, app);
  return running;
}

/** The system in the shots' language too: the iPad's bar has the date, which its home screen writes and reads the language for only as it starts. */
async function speak({ id, device }: Sim, locale: string) {
  const { language, region } = LOCALES[locale];
  simctl('spawn', id, 'defaults', 'write', '-g', 'AppleLanguages', '-array', language);
  simctl('spawn', id, 'defaults', 'write', '-g', 'AppleLocale', region);
  if (!device.type.startsWith('iPad')) return;
  simctl('spawn', id, 'launchctl', 'kickstart', '-k', 'user/501/com.apple.SpringBoard');
  await pause(8000);
}

/** Opens iPhone Duo and stands it upright: it opens lying on its side, and does not always turn when first told. */
async function unfold({ id, device }: Sim) {
  const picture = join(temporary, 'upright.png');
  const hinge = (to: string) => run('axe', ['hinge', 'set', to, '--timeout', '15', '--udid', id]);
  for (let tries = 0; ; tries++) {
    try { hinge('open'); break; } catch (error) {
      if (tries === 4) throw error;
      // Its displays' report can be stale or still changing on a busy machine: closed and opened again puts it right.
      await pause(5000);
      try { hinge('closed'); } catch { /* Opened again all the same. */ }
      await pause(3000);
    }
  }
  for (let tries = 0; tries < 5; tries++) {
    await pause(3000);
    simctl('io', id, 'screenshot', '--type=png', `--display=${device.display}`, picture);
    if (readFileSync(picture).readUInt32BE(16) === device.width) return;
    try { run('axe', ['rotate', 'left', '--timeout', '15', '--udid', id]); } catch { /* Looked at again. */ }
  }
  throw new Error(`${device.type} does not stand upright`);
}

/** Launches the app at a page and waits until it says the shot is there. */
async function open(sim: Sim, page: string, shot: string) {
  const prefs = join(simctl('get_app_container', sim.id, APP_ID, 'data'), 'Library/Preferences', APP_ID);
  const ready = () => {
    try { return simctl('spawn', sim.id, 'defaults', 'read', prefs, 'CapacitorStorage.store-shots-ready'); } catch { return ''; }
  };
  // Now and then a launch right after the screen turned shows nothing: once more.
  for (let tries = 0; tries < 3; tries++) {
    try { simctl('terminate', sim.id, APP_ID); } catch { /* Not running. */ }
    try { simctl('spawn', sim.id, 'defaults', 'delete', prefs, 'CapacitorStorage.store-shots-ready'); } catch { /* None yet. */ }
    simctl('launch', sim.id, APP_ID, '-CapacitorStorage.cfop:last-screen:v1', page, '-CapacitorStorage.store-shots', shot);
    for (const until = Date.now() + 45_000; Date.now() < until;) {
      await pause(500);
      const said = ready();
      if (said === shot) return;
      if (said) throw new Error(`${shot}: ${said}`);
    }
    console.log(`${shot}: nothing yet, launched again`);
  }
  throw new Error(`${shot}: nothing on the screen`);
}

async function take({ id, device }: Sim, file: string) {
  const raw = `${file}.raw.png`;
  for (let tries = 0; ; tries++) {
    simctl('io', id, 'screenshot', '--type=png', '--mask=ignored', ...(device.display ? [`--display=${device.display}`] : []), raw);
    /** The darkest and the lightest there, 0 to 255. */
    const range = (crop: string) => { const grey = execFileSync('ffmpeg', ['-v', 'error', '-i', raw, '-vf', `crop=${crop}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']); return [Math.min(...grey), Math.max(...grey)]; };
    // An empty Dynamic Island is not in a screenshot, but for some seconds after a launch it can be: black, at the top's middle (the dark theme's page is 10).
    const island = !!device.island && range(`2:2:${device.width / 2 - 1}:${device.island}`)[0] <= (THEME === 'dark' ? 4 : 128);
    // And after the home screen started again the bar is empty for a while: the time dark on white, or white on dark.
    const [dark, light] = range(device.clock);
    if (!island && dark < 80 && light > 200) break;
    assert.ok(tries < 40, `${file}: ${island ? 'the Dynamic Island stays in the picture' : 'no time in the bar'}`);
    await pause(1000);
  }
  // App Store Connect takes no alpha channel. The simulator leaves a black speck of 3 px in the iPhones' top left corner: covered with what is beside it.
  run('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-filter_complex', 'format=gbrp,split[all][some];[some]crop=4:4:8:0[beside];[all][beside]overlay=0:0:format=gbrp', '-pix_fmt', 'rgb24', '-map_metadata', '-1', file]);
  rmSync(raw);
  const png = readFileSync(file);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [device.width, device.height, 2], `${file}: width, height, RGB without alpha`);
}

/** A device's shots in one language side by side. */
function sheet(files: string[], to: string) {
  run('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex',
    `${files.map((_, i) => `[${i}]scale=-2:1300,pad=iw+40:ih+40:20:20:0x9ca3af[s${i}]`).join(';')};${files.map((_, i) => `[s${i}]`).join('')}${files.length > 1 ? `hstack=inputs=${files.length}` : 'null'}`, '-frames:v', '1', to]);
}

const temporary = mkdtempSync(join(tmpdir(), 'store-shots-'));
const built = option('--app');
function clean() {
  if (running) {
    const { id } = running;
    running = null;
    try { simctl('shutdown', id); } catch { /* Not booted. */ }
    simctl('delete', id);
  }
}
process.on('exit', () => { clean(); rmSync(temporary, { recursive: true, force: true }); if (!built) rmSync(BUILT, { recursive: true, force: true }); });
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const shots = SHOTS.filter((s) => (option('--only') ?? '').split(',').some((text) => s.name.includes(text)));
const app = prepare(built ?? buildApp(), temporary);
for (const device of DEVICES.filter((d) => d.folder === (option('--device') ?? d.folder))) {
  wait();
  const started = Date.now();
  const sim = await boot(device, app);
  console.log(`${device.folder}: started and installed in ${Math.round((Date.now() - started) / 1000)} s`);
  for (const [nth, locale] of locales.entries()) {
    const from = Date.now();
    await speak(sim, locale);
    let records: Records | null = null;
    const fill = async (wanted: Records) => {
      if (records !== wanted) await open(sim, '/store-shots', `${locale}/${device.folder}/${wanted}`);
      records = wanted;
    };
    await fill(shots[0].records ?? 'cube');
    console.log(`${device.folder} ${locale}: language and records in ${Math.round((Date.now() - from) / 1000)} s`);
    // Only now: just booted, the simulator is too busy to follow its hinge.
    if (device.open && nth === 0) await unfold(sim);
    const folder = join(OUT, locale, device.folder);
    mkdirSync(folder, { recursive: true });
    for (const shot of shots) {
      const file = join(folder, `${shot.name}.png`);
      const from = Date.now();
      await fill(shot.records ?? 'cube');
      await open(sim, (device.folder === 'ipad-13' && shot.iPadPath) || shot.path, `${locale}/${device.folder}/${shot.name}`);
      await take(sim, file);
      console.log(`${file} (${(statSync(file).size / 1000).toFixed(0)} KB, ${Math.round((Date.now() - from) / 1000)} s)`);
    }
    // A whole set taken: those of an earlier one go.
    if (!option('--only')) for (const name of readdirSync(folder)) if (name.endsWith('.png') && !shots.some((s) => `${s.name}.png` === name)) rmSync(join(folder, name));
    if (SHEETS) {
      mkdirSync(SHEETS, { recursive: true });
      const to = join(SHEETS, `${locale}-${device.folder}.png`);
      sheet(readdirSync(folder).filter((name) => name.endsWith('.png')).sort().map((name) => join(folder, name)), to);
      console.log(to);
    }
  }
  clean();
  console.log(`${device.folder}: ${locales.length} languages in ${Math.round((Date.now() - started) / 1000)} s`);
}
assert.ok(existsSync(OUT));
