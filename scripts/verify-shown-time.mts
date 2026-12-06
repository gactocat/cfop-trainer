// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-shown-time.mts
//
// Developer mode's scaled times (lib/shown-time.ts): every way the app
// writes a time or a TPS follows the scale (80 % and 120 % checked against
// 100 %), the inspection does not, and what is passed on (a solve's link,
// the post's time) keeps the time measured, while the share image's
// payload is scaled as the screen is. Then the components are read for a
// time or TPS written without the shared functions (a `.toFixed` on one),
// so a new screen cannot leave the scale out unnoticed.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { modeHandSolve } from '@/lib/solve/mode-record';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import {
  formatInspection, formatRecordTime, formatShareTime, formatSolveTime, formatStageTime, formatTimerTime, timerParts,
} from '@/lib/solve/solve-stats';
import { formatSeconds } from '@/lib/stats';
import { formatTps, getShownScale, setShownScale, shownPace } from '@/lib/shown-time';
import { paceLine, runScale } from '@/lib/practice-runs';
import { shownSharePayload } from '@/lib/share-image/shown';
import type { PracticeSharePayload, SharePayload } from '@/lib/share-image/payload';

// --- The formatters follow the scale

const cases: [string, (scale: number) => [string, string]][] = [
  ['formatSolveTime', () => [formatSolveTime(10_000), '10.00']],
  ['formatSolveTime average', () => [formatSolveTime(12_345, { average: true }), '12.35']],
  ['formatTimerTime', () => [formatTimerTime(10_000), '10.000']],
  ['timerParts', () => { const p = timerParts(75_000); return [p.whole + p.fraction, '1:15.000']; }],
  ['formatStageTime', () => [formatStageTime(5_000), '5.0s']],
  ['formatRecordTime +2', () => [formatRecordTime({ ms: 8_000, penalty: 'plus2' }), '10.00+']],
  ['formatSeconds', () => [formatSeconds(2), '2.000']],
  ['formatTps', () => [formatTps(4), '4.00']],
];
const expected: Record<string, Record<number, string>> = {
  formatSolveTime: { 0.8: '8.00', 1.2: '12.00' },
  'formatSolveTime average': { 0.8: '9.88', 1.2: '14.81' },
  formatTimerTime: { 0.8: '8.000', 1.2: '12.000' },
  timerParts: { 0.8: '1:00.000', 1.2: '1:30.000' },
  formatStageTime: { 0.8: '4.0s', 1.2: '6.0s' },
  'formatRecordTime +2': { 0.8: '8.00+', 1.2: '12.00+' },
  formatSeconds: { 0.8: '1.600', 1.2: '2.400' },
  formatTps: { 0.8: '5.00', 1.2: '3.33' },
};

for (const scale of [1, 0.8, 1.2]) {
  setShownScale(scale);
  assert.equal(getShownScale(), scale);
  for (const [name, run] of cases) {
    const [got, at100] = run(scale);
    assert.equal(got, scale === 1 ? at100 : expected[name][scale], `${name} at ${scale * 100} %`);
  }
  // Never scaled: the inspection, and the time a post or a link's card gives.
  assert.equal(formatInspection(8_400), '8s', `inspection at ${scale * 100} %`);
  assert.equal(formatShareTime({ ms: 12_345 }), '12.345', `post's time at ${scale * 100} %`);
  assert.equal(formatShareTime({ ms: 8_000, penalty: 'plus2' }), '10.000+', `post's +2 at ${scale * 100} %`);
  assert.equal(formatSolveTime(10_000, { asIs: true }), '10.00', `asIs at ${scale * 100} %`);
  assert.equal(formatStageTime(5_000, { asIs: true }), '5.0s', `stage asIs at ${scale * 100} %`);
  // A replay at 1× takes the time shown: 10 s shown at 80 % plays in 8 s.
  assert.equal(shownPace(1), 1 / scale);
}

// Bad scales fall back to 1.
setShownScale(0);
assert.equal(getShownScale(), 1);
setShownScale(Number.NaN);
assert.equal(getShownScale(), 1);

// --- The practice timeline's pace follows the scale (TPS over the time shown)

const moves = Array.from({ length: 12 }, (_, i) => ({ move: 'R', t: i * 200, dt: i === 0 ? 0 : 200 }));
const scale = runScale(moves);
setShownScale(1);
const at100 = paceLine(moves, scale, 300, 40);
setShownScale(0.8);
const at80 = paceLine(moves, scale, 300, 40);
const most = (line: typeof at100) => Math.max(...line.ticks.map((t) => t.tps));
assert.ok(most(at80) >= most(at100), 'the timeline\'s TPS guides rise as the time shown falls');

// --- The share image is drawn as shown; the link keeps the measured

setShownScale(1);
const hand = modeHandSolve('cfop', "R U R' U'", 12_340, { inspectionMs: 8_000 }, new Date('2026-12-01T10:00:00Z'));
const link = encodeSolveLink(hand);
setShownScale(0.8);
assert.equal(encodeSolveLink(hand), link, 'a solve\'s link does not change with the scale');
assert.equal(decodeSolveLink(link)!.ms, 12_340, 'the link keeps the time measured');

const solvePayload: SharePayload = {
  v: 1, locale: 'en', theme: 'light', ms: 10_000, penalty: null, at: [2026, 12, 1, 10, 0], timer: 'cube', moves: 50, tps: 5,
  inspectionMs: 8_000, cross: 'white', scramble: "R U R' U'", cube: null,
  stages: [{ stage: 'cross', skipped: false, ms: 2_000, recognitionMs: 500, executionMs: 1_500, moves: 8, tps: 4, notation: 'R U', case: null, colours: [] }],
};
const shown = shownSharePayload(solvePayload) as SharePayload;
assert.equal(shown.ms, 8_000);
assert.equal(shown.tps, 6.25);
assert.equal(shown.inspectionMs, 8_000, 'the image\'s inspection is not scaled');
assert.deepEqual([shown.stages[0].ms, shown.stages[0].recognitionMs, shown.stages[0].executionMs, shown.stages[0].tps], [1_600, 400, 1_200, 5]);
// A +2 is added on the server: the whole time is scaled, as the screen's.
const plus2 = shownSharePayload({ ...solvePayload, penalty: 'plus2' }) as SharePayload;
assert.equal(plus2.ms + 2000, (10_000 + 2000) * 0.8);
const practicePayload: PracticeSharePayload = {
  v: 1, kind: 'practice', locale: 'en', theme: 'dark', practice: 'pll', name: 'T Perm', algorithm: "R U R' U'", ms: 2_000,
  recognitionMs: 500, moves: 4, tps: 2, figure: 'x'.repeat(21), sequence: [{ move: 'R', extra: false, pause: 0, shade: null, at: 1_000 }],
};
const shownPractice = shownSharePayload(practicePayload) as PracticeSharePayload;
assert.deepEqual([shownPractice.ms, shownPractice.recognitionMs, shownPractice.tps, shownPractice.sequence[0].at], [1_600, 400, 2.5, 800]);
setShownScale(1);
assert.deepEqual(shownSharePayload(solvePayload), solvePayload, 'at 100 % the payload is as measured');

// --- No time or TPS written without the shared functions

// A `.toFixed` on a line that speaks of a time or a TPS writes it as measured.
const RAW = /\.toFixed\(/;
const TIME_WORDS = /tps|seconds|Ms\b|\bms\b|\/ 1000/i;
// Lines that write something else (a setting's wait, the developer cube's
// pace, the cube monitor's clock, the dev-only GAN spike) or a value
// already shown.
const ALLOWED: Record<string, RegExp[]> = {
  'src/components/PracticeSettings.tsx': [/format=\{\(seconds\) => `\$\{seconds\.toFixed\(1\)\}s`\}/],
  'src/components/StatsPage.tsx': [/if \(metric === 'time'\) return \(value \/ 1000\)\.toFixed/, /return asIs \? value\.toFixed\(2\)/],
  'src/components/CubeMonitor.tsx': [/./],
  'src/components/TestCubePanel.tsx': [/./],
  'src/app/dev/gan-i4/GanI4Spike.tsx': [/./],
};
const root = process.cwd();
const files: string[] = [];
const walk = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (/\.tsx?$/.test(entry.name)) files.push(path);
  }
};
walk(join(root, 'src/components'));
walk(join(root, 'src/app'));
const leaks: string[] = [];
for (const path of files) {
  const name = relative(root, path);
  readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
    if (!RAW.test(line) || !TIME_WORDS.test(line) || line.trim().startsWith('//')) return;
    if (ALLOWED[name]?.some((allowed) => allowed.test(line))) return;
    leaks.push(`${name}:${i + 1}: ${line.trim()}`);
  });
}
assert.deepEqual(leaks, [], `times or TPS written without lib/shown-time.ts or the solve-stats formatters:\n${leaks.join('\n')}`);

console.log('shown times: formatters, timeline, share payload, links and components ok');
