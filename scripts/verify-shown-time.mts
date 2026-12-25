// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-shown-time.mts
//
// Developer mode's scaled times (lib/shown-time.ts), recognition and
// execution each at its own percent. The setting reads the one percent kept
// before as both. Every way the app writes a time or a TPS follows Exec's
// percent, and a recognition written on its own Recog's; the inspection
// does not move. A solve's or a practice attempt's link and the post's time
// carry the times shown: read back at scale 1 they give what the screen
// showed; at 100 / 100 the link is the measured one. A cube solve shown (solve/shown-solve.ts, the
// solves seed-review-solves.mts makes) has each stage's recognition at
// Recog's percent and its execution at Exec's, its time their sum, the
// solve's time the stages' sum, the recognition's share and TPS from them,
// and the Stats page's facts the same; the clock while the cube times it
// reads the result's time at its last turn; a solve timed by hand moves
// with Exec's. Each percent is changed alone and both together. The share
// image's payload is scaled as the screen is. Then the components are read
// for a time or TPS written without the shared functions (a `.toFixed` on
// one), so a new screen cannot leave the scale out unnoticed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { parseTimePercents } from '@/lib/dev-mode/dev-mode-settings';
import { holdingFrame } from '@/lib/smart-cube/holding';
import { modeCubeSolve, modeHandSolve, modeRecordStages } from '@/lib/solve/mode-record';
import { measuredRecord } from '@/lib/solve/measured-record';
import { recogExec } from '@/lib/solve/recog-exec';
import { recordFacts } from '@/lib/solve/record-facts';
import { runningShownMs, shownFacts, shownSolve } from '@/lib/solve/shown-solve';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import { replayRecord, withFavorite, withPenalty, type SolveRecord } from '@/lib/solve/solve-record';
import {
  formatInspection, formatRecordTime, formatShareTime, formatSolveTime, formatStageTime, formatTimerTime, timerParts,
} from '@/lib/solve/solve-stats';
import { formatSeconds } from '@/lib/stats';
import { formatTps, getShownScales, recogStretch, setShownScales, shownMs, shownPace } from '@/lib/shown-time';
import { paceLine, runScale } from '@/lib/practice-runs';
import { sharePayload } from '@/lib/share-image/from-record';
import { shownSharePayload } from '@/lib/share-image/shown';
import { decodePracticeLink, encodePracticeLink, linkSolution, type SharedAttempt } from '@/lib/practice-link';
import { exampleCubeSolve, practiceReplay } from '@/lib/practice-replay';
import { sharedResult } from '@/lib/practice-share';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import { linkedAttempt, linkedSolve } from '@/lib/solve/shown-link';
import type { PracticeSharePayload, SharePayload } from '@/lib/share-image/payload';

const set = (recog: number, exec: number) => setShownScales({ recog: recog / 100, exec: exec / 100 });
/** Recog only, Exec only, both apart, both the same. */
const PAIRS: [number, number][] = [[60, 100], [100, 90], [60, 90], [120, 80], [80, 80]];
const near = (a: number, b: number, what: string, within = 0.5) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} vs ${b}`);

// --- The setting: two percents, the one kept before read as both

assert.deepEqual(parseTimePercents(null), { recog: 100, exec: 100 });
assert.deepEqual(parseTimePercents({ percent: 80 }), { recog: 80, exec: 80 }, 'the one percent kept before is both');
assert.deepEqual(parseTimePercents({ recog: 60, exec: 90 }), { recog: 60, exec: 90 });
assert.deepEqual(parseTimePercents({ recog: 60, exec: 91, percent: 120 }), { recog: 60, exec: 120 }, 'a percent off the steps falls back');
assert.deepEqual(parseTimePercents({ recog: 'x', exec: 300 }), { recog: 100, exec: 100 });

// --- The formatters: Exec's percent, or Recog's for a recognition on its own

const cases: [string, () => string, string][] = [
  ['formatSolveTime', () => formatSolveTime(10_000), '10.000'],
  ['formatSolveTime average', () => formatSolveTime(12_345, { average: true }), '12.345'],
  ['formatTimerTime', () => formatTimerTime(10_000), '10.000'],
  ['timerParts', () => { const p = timerParts(75_000); return p.whole + p.fraction; }, '1:15.000'],
  ['formatStageTime', () => formatStageTime(5_000), '5.0s'],
  ['formatRecordTime +2', () => formatRecordTime({ ms: 8_000, penalty: 'plus2' }), '10.000+'],
  ['formatSeconds', () => formatSeconds(2), '2.000'],
  ['formatTps', () => formatTps(4), '4.00'],
];
const recogCases: [string, () => string, string][] = [
  ['formatSolveTime recog', () => formatSolveTime(10_000, { recog: true }), '10.000'],
  ['formatTimerTime recog', () => formatTimerTime(10_000, { recog: true }), '10.000'],
  ['formatStageTime recog', () => formatStageTime(5_000, { recog: true }), '5.0s'],
];
/** The text of a time at 100 % ("1:15.000", "5.0s", "10.00+") scaled, written as it was. */
function scaledText(text: string, scale: number): string {
  const m = /^(?:(\d+):)?(\d+)\.(\d+)(s|\+)?$/.exec(text)!;
  const decimals = m[3].length;
  const seconds = (Number(m[1] ?? 0) * 60 + Number(`${m[2]}.${m[3]}`)) * scale;
  const cut = Math.floor(seconds * 10 ** decimals + 1e-6) / 10 ** decimals;
  const minutes = Math.floor(cut / 60);
  const rest = (cut - minutes * 60).toFixed(decimals);
  return `${minutes > 0 ? `${minutes}:${rest.padStart(decimals + 3, '0')}` : rest}${m[4] ?? ''}`;
}

for (const [recog, exec] of [[100, 100], ...PAIRS]) {
  set(recog, exec);
  assert.deepEqual(getShownScales(), { recog: recog / 100, exec: exec / 100 });
  for (const [name, run, at100] of cases) {
    const want = name === 'formatTps' ? (4 / (exec / 100)).toFixed(2)
      : name === 'formatSolveTime average' ? formatSolveTime(12_345 * (exec / 100), { average: true, asIs: true })
      : scaledText(at100, exec / 100);
    assert.equal(run(), want, `${name} at Recog ${recog} / Exec ${exec}`);
  }
  for (const [name, run, at100] of recogCases) assert.equal(run(), scaledText(at100, recog / 100), `${name} at Recog ${recog} / Exec ${exec}`);
  // Never scaled: the inspection, and the time a post or a link's card gives.
  assert.equal(formatInspection(8_400), '8s');
  assert.equal(formatShareTime({ ms: 12_345 }), '12.345');
  assert.equal(formatShareTime({ ms: 8_000, penalty: 'plus2' }), '10.000+');
  assert.equal(formatSolveTime(10_000, { asIs: true }), '10.000');
  assert.equal(formatStageTime(5_000, { asIs: true }), '5.0s');
  // A replay at 1× takes the execution shown: 10 s at Exec 80 % plays in 8 s.
  assert.equal(shownPace(1), 100 / exec);
  near(recogStretch(), recog / exec, "recognition's stretch", 1e-12);
}

// Bad scales fall back to 1.
setShownScales({ recog: 0, exec: Number.NaN });
assert.deepEqual(getShownScales(), { recog: 1, exec: 1 });

// --- A cube solve shown: recognition at Recog's percent, execution at Exec's

const tmp = mkdtempSync(join(tmpdir(), 'shown-time-'));
execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(tmp, 'solves.json')], { stdio: 'ignore' });
const solves = JSON.parse(readFileSync(join(tmp, 'solves.json'), 'utf8')) as SolveRecord[];
rmSync(tmp, { recursive: true, force: true });
const cubeSolves = solves.filter((s) => s.timer === 'cube');
const hand = solves.find((s) => s.timer === 'hand')!;
assert.ok(cubeSolves.length > 3 && hand, 'the seed makes cube and hand solves');

for (const [recog, exec] of PAIRS) {
  const r = recog / 100;
  const e = exec / 100;
  const where = `Recog ${recog} / Exec ${exec}`;
  set(recog, exec);
  // Timed by hand: the time is execution's.
  assert.equal(shownSolve(hand), hand, `${where}: a hand solve is shown as it is`);
  assert.equal(formatSolveTime(hand.ms), formatSolveTime(hand.ms * e, { asIs: true }), `${where}: a hand solve's time moves with Exec`);
  for (const record of cubeSolves) {
    const shown = shownSolve(record);
    const measured = modeRecordStages(record)!;
    const stages = modeRecordStages(shown)!;
    assert.equal(stages.length, measured.length);
    let recognition = 0;
    let execution = 0;
    stages.forEach((s, i) => {
      const m = measured[i];
      // As the screen writes them: every time through the formatters' Exec scale.
      near(shownMs(s.recognitionMs), m.recognitionMs * r, `${where}: ${s.stage} Recog`);
      near(shownMs(s.executionMs), m.executionMs * e, `${where}: ${s.stage} Exec`);
      near(s.ms, s.recognitionMs + s.executionMs, `${where}: ${s.stage} Time is Recog + Exec`, 1e-6);
      assert.equal(formatTps(s.tps), formatTps(m.tps === null ? null : m.tps), `${where}: ${s.stage} TPS`);
      assert.equal(s.moves, m.moves);
      recognition += m.recognitionMs;
      execution += m.executionMs;
    });
    // The solve's time is the stages' (their sum), each part at its own percent.
    near(shownMs(shown.ms), stages.reduce((sum, s) => sum + shownMs(s.ms), 0), `${where}: the solve's time is the stages' sum`, 1);
    near(shownMs(shown.ms), recognition * r + execution * e + (record.ms - recognition - execution) * e, `${where}: the solve's time`, 1);
    // The recognition's share from the times shown.
    const share = recogExec(stages);
    if (share) assert.equal(share.recognitionPct, Math.round((recognition * r / (recognition * r + execution * e)) * 100), `${where}: the ring's %`);
    // The Stats page's facts, read from the record measured, shown the same.
    const facts = shownFacts(recordFacts(record, 'figures'))!;
    facts.stages!.forEach((f, i) => {
      near(f.recognitionMs, stages[i].recognitionMs, `${where}: Stats ${f.stage} Recog`, 1e-6);
      near(f.ms, stages[i].ms, `${where}: Stats ${f.stage} Time`, 1e-6);
      assert.equal(f.tps, stages[i].tps);
    });
    // Saved, linked and posted as measured.
    assert.equal(measuredRecord(shown), record);
    assert.equal(shownSolve(shown), shown, 'shown twice is shown once');
    const penalised = withPenalty(shown, 'plus2');
    assert.deepEqual([penalised.ms, penalised.turns], [record.ms, record.turns], `${where}: a penalty saves the record measured`);
    assert.deepEqual(withFavorite(shown, true).turns, record.turns, `${where}: a star saves the record measured`);
    assert.equal(encodeSolveLink(measuredRecord(shown)), encodeSolveLink(record));
    // The share image, from the solve shown: each stage's parts at their own percent.
    const payload = shownSharePayload(sharePayload(shown, holdingFrame('white-green'), 'en', 'light')) as SharePayload;
    payload.stages.forEach((p, i) => {
      near(p.recognitionMs, measured[i].recognitionMs * r, `${where}: image ${p.stage} Recog`);
      near(p.executionMs, measured[i].executionMs * e, `${where}: image ${p.stage} Exec`);
    });
    near(payload.ms, shownMs(shown.ms), `${where}: image time`);
    assert.equal(payload.inspectionMs, record.inspectionMs ?? null, `${where}: the image's inspection is not scaled`);
  }
}
// The clock while the cube times a solve: its recognition so far stretched
// as the record's will be, so at the last turn it reads the result's time
// (no jump), and it never runs back.
for (const [recog, exec] of PAIRS) {
  set(recog, exec);
  for (const record of cubeSolves) {
    const replay = replayRecord(record)!;
    const turns = record.turns!.map((turn, i) => ({ ...turn, cubeTime: 1_000 + turn.t, state: replay.states[i] }));
    const sofar = (n: number) => modeCubeSolve(record.event, {
      scramble: record.scramble, scrambleHolding: record.scrambleHolding!, start: replay.start, turns: turns.slice(0, n),
    });
    const final = sofar(turns.length);
    near(runningShownMs(final, record.ms), shownSolve(record).ms, `Recog ${recog} / Exec ${exec}: the clock at the last turn is the result's`, 1);
    let before = 0;
    for (let n = 1; n <= turns.length; n++) {
      const at = sofar(n);
      for (const elapsed of [turns[n - 1].t, n < turns.length ? (turns[n - 1].t + turns[n].t) / 2 : record.ms]) {
        const clock = runningShownMs(at, elapsed);
        assert.ok(clock >= before - 1e-6, `Recog ${recog} / Exec ${exec}: the clock runs back at turn ${n}`);
        before = clock;
      }
    }
  }
}

set(100, 100);
assert.equal(shownSolve(cubeSolves[0]), cubeSolves[0], 'at 100 / 100 a solve is shown as it is');

// --- Links and posts: the times as shown, read back at scale 1 (the link's page) as the screen showed them

const ONE = { recog: 1, exec: 1 };
for (const record of cubeSolves) {
  // At 100 / 100 (and with developer mode off) the measured link, byte for byte.
  assert.equal(encodeSolveLink(linkedSolve(record, ONE)), encodeSolveLink(record), 'at 100 / 100 the link is the measured one');
}
for (const [recog, exec] of [[60, 90], ...PAIRS, [150, 50], [50, 150]]) {
  const where = `link at Recog ${recog} / Exec ${exec}`;
  const scales = { recog: recog / 100, exec: exec / 100 };
  for (const record of cubeSolves) {
    // What the screen shows: the formatters at these scales.
    set(recog, exec);
    const shown = shownSolve(record);
    const screen = modeRecordStages(shown)!.map((st) => ({
      recognitionMs: shownMs(st.recognitionMs), executionMs: shownMs(st.executionMs), ms: shownMs(st.ms), tps: formatTps(st.tps), moves: st.moves,
    }));
    const screenTime = formatTimerTime(shown.ms);
    const screenMs = shownMs(shown.ms);
    const screenShare = recogExec(modeRecordStages(shown)!);
    const screenLast = shownMs(shown.turns!.at(-1)!.t);
    const linked = linkedSolve(shown, scales);
    const post = formatShareTime(linked);
    const data = encodeSolveLink(linked);
    assert.ok(data, `${where}: the link is made`);
    // Opened at scale 1, as the link's page is, by a viewer whatever their setting.
    set(100, 100);
    const back = decodeSolveLink(data)!;
    assert.ok(back, `${where}: the link reads back`);
    assert.equal(back.inspectionMs, record.inspectionMs, `${where}: the inspection is as measured`);
    near(back.ms, screenMs, `${where}: the time`, 1);
    assert.equal(post, formatShareTime(back), `${where}: the post's time is the link's`);
    near(Number(formatTimerTime(back.ms)), Number(screenTime), `${where}: the time written`, 0.0015);
    // The replay's clock ends at the last turn as the screen's did (turn times kept to 10 ms).
    near(back.turns!.at(-1)!.t, screenLast, `${where}: the replay's last turn`, 10);
    const stages = modeRecordStages(back)!;
    assert.equal(stages.length, screen.length);
    stages.forEach((st, i) => {
      const sc = screen[i];
      near(st.recognitionMs, sc.recognitionMs, `${where}: ${st.stage} Recog`, 10);
      near(st.executionMs, sc.executionMs, `${where}: ${st.stage} Exec`, 20);
      assert.equal(st.moves, sc.moves, `${where}: ${st.stage} moves`);
      // As a link to 10 ms moves any TPS, by up to 20 ms of the stage's execution.
      near(Number(formatTps(st.tps)), Number(sc.tps), `${where}: ${st.stage} TPS`, Number(sc.tps) * (20 / sc.executionMs) + 0.011);
    });
    const share = recogExec(stages);
    if (screenShare) near(share!.recognitionPct, screenShare.recognitionPct, `${where}: the ring's %`, 1);
    // The record is not changed.
    assert.equal(measuredRecord(shown), record);
  }
}
set(100, 100);
const handLink = modeHandSolve('cfop', "R U R' U'", 12_340, { inspectionMs: 8_000 }, new Date('2026-12-01T10:00:00Z'));
assert.equal(decodeSolveLink(encodeSolveLink(handLink))!.ms, 12_340);
assert.equal(decodeSolveLink(encodeSolveLink(linkedSolve(handLink, { recog: 0.6, exec: 0.9 })))!.ms, 11_106, 'a hand solve\'s link at Exec\'s');
assert.equal(formatShareTime(linkedSolve(withPenalty(handLink, 'plus2'), { recog: 0.6, exec: 0.9 })), formatTimerTime((12_340 + 2000) * 0.9, { asIs: true }) + '+', 'a +2\'s whole time at Exec\'s');

// A practice attempt's link: its time and turns at Exec's, its recognition at Recog's; its moves as measured.
const T_PERM = "R U R' U' R' F R2 U' R' U' R U R' F'";
const U_PERM = "M2 U M U2 M' U M2";
for (const [solution, caseId, move] of [[T_PERM, 'T', 140], [U_PERM, 'Ub', 70], [T_PERM, 'T', 70]] as const) {
  const cube = exampleCubeSolve({
    holding: 'yellow-blue', setup: invertAlg(rotationNeutral(solution)), solution, recognitionMs: 820, pace: { move, pauses: { 3: 380 } },
  })!;
  const measuredReplay = practiceReplay({ holding: 'yellow-blue', solution, seconds: cube.executionMs / 1000, recognitionMs: cube.recognitionMs, cube })!;
  const attempt: SharedAttempt = {
    practice: 'pll', caseId, solution: linkSolution(solution), ms: cube.executionMs, recognitionMs: cube.recognitionMs,
    moveCount: measuredReplay.moves.length, cube,
  };
  assert.equal(encodePracticeLink(linkedAttempt(attempt, ONE)), encodePracticeLink(attempt), 'at 100 / 100 the practice link is the measured one');
  for (const [recog, exec] of [[60, 90], [50, 50], [150, 150], [120, 80]]) {
    const where = `${caseId} practice link at Recog ${recog} / Exec ${exec}`;
    set(recog, exec);
    const screenTime = formatTimerTime(attempt.ms);
    const screenRecog = formatTimerTime(attempt.recognitionMs!, { recog: true });
    const screenTps = formatTps(attempt.moveCount! / (attempt.ms / 1000));
    const linked = linkedAttempt(attempt, { recog: recog / 100, exec: exec / 100 });
    const post = formatShareTime({ ms: linked.ms });
    const data = encodePracticeLink(linked);
    assert.ok(data, `${where}: the link is made`);
    set(100, 100);
    const back = decodePracticeLink(data)!;
    const result = sharedResult(back);
    assert.equal(formatTimerTime(result.seconds * 1000), screenTime, `${where}: the time`);
    assert.equal(post, formatShareTime({ ms: back.ms }), `${where}: the post's time is the link's`);
    near(Number(formatTimerTime(back.recognitionMs!)), Number(screenRecog), `${where}: the recognition`, 0.0015);
    // The result keeps TPS to the hundredth, which a scale stretches.
    near(Number(formatTps(result.tps)), Number(screenTps), `${where}: TPS`, 0.011 + 0.005 * 100 / exec);
    const replay = practiceReplay({ holding: 'yellow-blue', solution: back.solution, seconds: result.seconds, recognitionMs: back.recognitionMs, cube: back.cube })!;
    assert.deepEqual(replay.moves.map((m) => m.move), measuredReplay.moves.map((m) => m.move), `${where}: the moves read as measured`);
    // The replay's clock ends where the time shown does.
    near(replay.totalMs, cube.executionMs * exec / 100, `${where}: the replay's length`, 2);
  }
}
// A slice's two faces: scaling never carries them across the window (60 ms), either way.
const uCube = exampleCubeSolve({
  holding: 'yellow-blue', setup: invertAlg(rotationNeutral(U_PERM)), solution: U_PERM, recognitionMs: 600, pace: { move: 150, pauses: {} },
})!;
for (const [gapMs, exec] of [[100, 50], [50, 150], [58, 110], [64, 90]]) {
  // Every slice's faces `gapMs` apart: read as a slice under the window, as two turns over it.
  let shift = 0;
  const turns = uCube.turns.map((turn, k) => {
    const before = uCube.turns[k - 1];
    if (before && turn.cubeTime - before.cubeTime <= 20 && turn.face !== before.face) shift += gapMs - (turn.cubeTime - before.cubeTime);
    return { ...turn, cubeTime: turn.cubeTime + shift };
  });
  const cube = { ...uCube, turns, executionMs: turns.at(-1)!.cubeTime - turns[0].cubeTime };
  const measuredMoves = practiceReplay({ holding: 'yellow-blue', solution: U_PERM, seconds: 1, recognitionMs: 600, cube })!.moves.map((m) => m.move);
  const attempt: SharedAttempt = {
    practice: 'pll', caseId: 'Ub', solution: linkSolution(U_PERM), ms: cube.executionMs, recognitionMs: 600, moveCount: measuredMoves.length, cube,
  };
  const back = decodePracticeLink(encodePracticeLink(linkedAttempt(attempt, { recog: 1, exec: exec / 100 })))!;
  const moves = practiceReplay({ holding: 'yellow-blue', solution: back.solution, seconds: 1, recognitionMs: 600, cube: back.cube })!.moves.map((m) => m.move);
  assert.deepEqual(moves, measuredMoves, `slices ${gapMs} ms apart at Exec ${exec}: the moves read as measured`);
  // The other gaps give back what the slices keep, by up to half each: an algorithm of slices alone may end a little off.
  const scaled = cube.executionMs * exec / 100;
  near(back.cube!.executionMs, scaled, `slices ${gapMs} ms apart at Exec ${exec}: the length`, Math.abs(cube.executionMs - scaled) * 0.25);
}
set(100, 100);

// --- A practice attempt: the time and its timeline at Exec's percent, its recognition at Recog's

const moves = Array.from({ length: 12 }, (_, i) => ({ move: 'R', t: i * 200, dt: i === 0 ? 0 : 200 }));
const scale = runScale(moves);
const most = (line: ReturnType<typeof paceLine>) => Math.max(...line.ticks.map((t) => t.tps));
set(100, 100);
const at100 = most(paceLine(moves, scale, 300, 40));
set(60, 100);
assert.equal(most(paceLine(moves, scale, 300, 40)), at100, 'the timeline does not follow Recog');
set(100, 80);
assert.ok(most(paceLine(moves, scale, 300, 40)) >= at100, 'the timeline\'s TPS guides rise as Exec falls');

const practicePayload: PracticeSharePayload = {
  v: 1, kind: 'practice', locale: 'en', theme: 'dark', practice: 'pll', name: 'T Perm', algorithm: "R U R' U'", ms: 2_000,
  recognitionMs: 500, moves: 4, tps: 2, figure: 'x'.repeat(21), sequence: [{ move: 'R', extra: false, pause: 0, shade: null, at: 1_000 }],
};
set(60, 80);
const shownPractice = shownSharePayload(practicePayload) as PracticeSharePayload;
assert.deepEqual([shownPractice.ms, shownPractice.recognitionMs, shownPractice.tps, shownPractice.sequence[0].at], [1_600, 300, 2.5, 800]);
set(100, 100);
assert.deepEqual(shownSharePayload(practicePayload), practicePayload, 'at 100 % the payload is as measured');

// --- No time or TPS written without the shared functions

// A `.toFixed` on a line that speaks of a time or a TPS writes it as measured.
const RAW = /\.toFixed\(/;
const TIME_WORDS = /tps|seconds|Ms\b|\bms\b|\/ 1000/i;
// Lines that write something else (a setting's wait, the developer cube's
// pace, the cube monitor's clock, the dev-only GAN spike, how long reading a
// video took) or a value already shown.
const ALLOWED: Record<string, RegExp[]> = {
  'src/components/PracticeSettings.tsx': [/format=\{\(seconds\) => `\$\{seconds\.toFixed\(1\)\}s`\}/],
  'src/components/StatsPage.tsx': [/if \(metric === 'time'\) return \(value \/ 1000\)\.toFixed/, /return asIs \? value\.toFixed\(2\)/],
  'src/components/CubeMonitor.tsx': [/./],
  'src/components/TestCubePanel.tsx': [/./],
  'src/components/VideoFramesTest.tsx': [/./],
  'src/components/CameraMeasures.tsx': [/./],
  'src/components/CameraSolve.tsx': [/const sizeText = /, /色の当てはまり.*fit!\.toFixed\(2\)/],
  'src/components/ReadVerdict.tsx': [/fit\.toFixed\(2\)/],
  'src/components/KeptSolves.tsx': [/read\.lead\.toFixed\(1\)/, /read\.fit\.toFixed\(2\)/],
  'src/components/VideoSolve.tsx': [/const seconds = \(value: number\)/, /\['frame', /, /\['memory', /, /words\.times\(info\.duration/],
  'src/components/VideoSolveOne.tsx': [/secondsText = /],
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

console.log(`shown times: setting, formatters, ${cubeSolves.length} cube solves at ${PAIRS.length} pairs, practice, share payloads, links and components ok`);
