// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/seed-review-solves.mts [options]
//
// CFOP solve records for the App Store review account, whose reviewers rarely
// have a smart cube: without records they never see a solve's result (the
// stages table, stepping through the solve, the share image). It makes about
// a dozen solves spread over the last two weeks, most timed by a smart cube
// and a few by hand, and checks each the way the screens read it.
//
// A cube solve is made as the app makes one: a random-state scramble
// (scramble.ts), held white top, green front; the scrambled cube solved with
// CFOP by the developer cube's solver (cross, the four pairs, OLL, PLL by
// their preset algorithms), each turn timed as a person turns (a pause to
// recognise each stage, moves at a pace that varies), played through the
// solve session (solve-session.ts) and recorded by modeCubeSolve. The screens
// read the stages again from the turns, so the checks are theirs: all seven
// stages, none skipped, an OLL and a PLL case, a replay that ends solved.
//
// Options:
//   --seed <n>     the random source (default 20261201), so a dry run and the upload make the same solves
//   --out <file>   write the records as JSON (for loading into a browser's guest storage to look at them)
//   --upload       save them to the review account. It signs in as the app does (the public key and the
//                  account's own session, so the database's row rules apply) with the email and password
//                  in the macOS Keychain (service cfop-review-account: the account name is the email, the
//                  password the secret), neither ever printed; it refuses an account that already has
//                  solves, and signs out (this session only) when done. The Supabase URL and public key are
//                  the app's settings, as scripts/reply-dev-note.mjs reads them.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, SOLVED, stateEquals, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, turnedDown, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import { cubeSolveTurn, startCubeSolve, type CubeSolveSession } from '@/lib/smart-cube/solve-session';
import { CFOP_STAGES } from '@/lib/solve/cfop-split';
import { recordLastLayerCases } from '@/lib/solve/last-layer-case';
import { modeCubeSolve, modeHandSolve, modeRecordStages, recordReplay } from '@/lib/solve/mode-record';
import { generateScramble, scrambleState } from '@/lib/solve/scramble';
import { modeGoal } from '@/lib/solve/solve-goal';
import { parseSolveRecord, type SolveRecord } from '@/lib/solve/solve-record';
import { averageOf, countedMs, formatSolveTime } from '@/lib/solve/solve-stats';
import { solveCfop, type CfopSolution } from '@/lib/solver/cfop-solver';
import { supabaseConfig } from './reply-dev-note.mjs';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const SEED = Number(option('--seed') ?? 20261201);
const OUT = option('--out');
const UPLOAD = args.includes('--upload');

/** A repeatable source of numbers in [0, 1) (mulberry32). */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = seeded(SEED);
const between = (lo: number, hi: number) => lo + (hi - lo) * random();
const jitter = (ms: number, spread = 0.3) => ms * (1 - spread + 2 * spread * random());

const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
const WCA: ColourHolding = { top: 'white', front: 'green' };
const WCA_FRAME = colourFrame(WCA)!;

// --- A person's pace

interface StagePace { recognition: [number, number]; tps: [number, number] }
const PACE: Record<string, StagePace> = {
  cross: { recognition: [0, 0], tps: [3.2, 4.6] },
  f2l: { recognition: [450, 1300], tps: [3.4, 5.2] },
  oll: { recognition: [500, 1100], tps: [5.5, 7.5] },
  pll: { recognition: [550, 1200], tps: [6, 8.5] },
};
/** The second quarter of a half turn, and the second face of a slice. */
const HALF_TURN_MS: [number, number] = [55, 85];
const SLICE_LAG_MS: [number, number] = [8, 18];

type Turn = readonly [face: Face, amount: 1 | 3, together?: boolean];

/**
 * A stage's moves, each as its quarter turns. Turns of one face in a row are
 * one move, as a person makes them: the solver can end an algorithm with U'
 * and add the AUF U after it, which nobody turns.
 */
function stageMoves(stage: CfopSolution['stages'][number]): Turn[][] {
  const moves: Turn[][] = [];
  let from = 0;
  for (const end of stage.moveEnds) {
    moves.push(stage.turns.slice(from, end + 1));
    from = end + 1;
  }
  const merged: Turn[][] = [];
  const oneFace = (m: Turn[]) => m.every(([f, , together]) => f === m[0][0] && !together);
  for (const move of moves) {
    const last = merged[merged.length - 1];
    if (last && oneFace(last) && oneFace(move) && last[0][0] === move[0][0]) {
      const face = move[0][0];
      const q = ([...last, ...move].reduce((sum, [, a]) => sum + a, 0)) % 4;
      merged.pop();
      if (q) merged.push(q === 3 ? [[face, 3]] : q === 2 ? [[face, 1], [face, 1]] : [[face, 1]]);
    } else merged.push(move);
  }
  return merged;
}

/** Each quarter turn of the solution with the wait before it. */
function pace(solution: CfopSolution): { face: Face; amount: 1 | 3; waitMs: number; inner: boolean }[] {
  const out: { face: Face; amount: 1 | 3; waitMs: number; inner: boolean }[] = [];
  solution.stages.forEach((stage, s) => {
    const p = PACE[stage.stage];
    const perMove = 1000 / between(...p.tps);
    const moves = stageMoves(stage);
    // Now and then a pair or the cross is stopped in the middle to look for a piece.
    const lookAt = stage.stage !== 'oll' && stage.stage !== 'pll' && random() < 0.35 ? Math.floor(between(2, Math.max(3, moves.length - 1))) : -1;
    moves.forEach((move, m) => {
      move.forEach(([face, amount, together], i) => {
        let waitMs: number;
        if (i > 0) waitMs = together ? between(...SLICE_LAG_MS) : between(...HALF_TURN_MS);
        else if (m > 0) waitMs = jitter(perMove) + (m === lookAt ? between(250, 650) : 0);
        else waitMs = s === 0 ? 0 : between(...p.recognition);
        out.push({ face, amount, waitMs, inner: i > 0 });
      });
    });
  });
  return out;
}

// --- Cube solves

interface Made { record: SolveRecord; notes: string }

function cubeSolve(cross: CubeColour, targetMs: [number, number], now: Date): Made {
  for (;;) {
    const scramble = generateScramble(random);
    const start = scrambleState(scramble, WCA_FRAME);
    const solution = solveCfop(start, { cross: colourFace(cross), frame: turnedDown(WCA_FRAME, cross).frame, until: 'solved', oll: OLL, pll: PLL });
    if (!solution) continue;
    // A full table: the cross, four pairs one at a time, OLL and PLL, none skipped.
    if (solution.stages.map((s) => s.stage).join() !== 'cross,f2l,f2l,f2l,f2l,oll,pll') continue;
    // The time aimed at, reached by slowing or quickening the pace (not the turns of one move).
    const paced = pace(solution);
    const target = between(...targetMs);
    const inner = paced.reduce((sum, t) => sum + (t.inner ? t.waitMs : 0), 0);
    const outer = paced.reduce((sum, t) => sum + (t.inner ? 0 : t.waitMs), 0);
    const scale = (target - inner) / outer;
    if (scale < 0.75 || scale > 1.35) continue;
    for (const t of paced) if (!t.inner) t.waitMs *= scale;

    let session: CubeSolveSession = startCubeSolve(scramble, WCA_FRAME, start, modeGoal('cfop'));
    const events: string[] = [];
    let t = Math.round(between(100_000, 900_000));
    for (const { face, amount, waitMs } of paced) {
      t += Math.round(waitMs);
      assert.notEqual(session.phase, 'done', 'the solve stops at its last turn');
      const result = cubeSolveTurn(session, { face, amount, cubeTime: t, state: applyTurn(session.state, face, amount) });
      session = result.session;
      if (result.event) events.push(result.event);
    }
    assert.equal(events.join(), 'start,stop', 'started by the first turn, stopped by the one that solved it');
    const record = modeCubeSolve('cfop', {
      scramble, scrambleHolding: WCA, start, turns: session.turns,
      inspectionMs: Math.round(between(6_000, 11_500)), now,
    });
    return { record, notes: check(record, cross) };
  }
}

/** The record as the screens read it: its stages, cases, replay and moves. */
function check(record: SolveRecord, cross: CubeColour): string {
  assert.ok(parseSolveRecord(JSON.parse(JSON.stringify(record))), 'reads back as a record');
  assert.equal(record.crossColour, cross, 'the cross read is the one built');
  const stages = modeRecordStages(record)!;
  assert.deepEqual(stages.map((s) => s.stage), [...CFOP_STAGES], 'every stage');
  assert.ok(stages.every((s) => !s.skipped && s.moves > 0), 'none skipped');
  assert.equal(stages[0].recognitionMs, 0, 'the cross starts the timer');
  const cases = recordLastLayerCases(record);
  assert.ok(cases.oll && !('skip' in cases.oll) && cases.pll && !('skip' in cases.pll), 'an OLL and a PLL case');
  const replay = recordReplay(record)!;
  assert.ok(replay, 'can be stepped through');
  assert.ok(stateEquals(replay.points[replay.points.length - 1].state, SOLVED), 'the last step leaves it solved');
  assert.equal(replay.moves.length, record.moveCount, 'a step for each move counted');
  const tps = record.moveCount! / (record.ms / 1000);
  assert.ok(tps > 2.4 && tps < 5, `TPS ${tps.toFixed(2)}`);
  const oll = 'id' in cases.oll! ? cases.oll!.id : '-';
  const pll = 'id' in cases.pll! ? cases.pll!.id : '-';
  const stageText = stages.map((s) => `${s.stage} ${(s.ms / 1000).toFixed(1)}`).join(', ');
  return `${cross} cross, ${record.moveCount} moves, ${tps.toFixed(2)} TPS, OLL ${oll}, PLL ${pll} (${stageText})`;
}

// --- The solves, oldest first: evenings over the last twelve days, a few at a time

const PLAN: ({ kind: 'cube'; cross: CubeColour; target: [number, number] } | { kind: 'hand'; ms: number; plus2?: boolean })[] = [
  { kind: 'hand', ms: 21_884 },
  { kind: 'cube', cross: 'white', target: [21_000, 24_800] },
  { kind: 'cube', cross: 'white', target: [19_000, 23_000] },
  { kind: 'cube', cross: 'white', target: [20_000, 24_000] },
  { kind: 'hand', ms: 18_517, plus2: true },
  { kind: 'cube', cross: 'yellow', target: [18_000, 21_500] },
  { kind: 'cube', cross: 'white', target: [17_500, 21_000] },
  { kind: 'cube', cross: 'white', target: [18_500, 22_000] },
  { kind: 'cube', cross: 'white', target: [15_500, 18_000] },
  { kind: 'hand', ms: 19_306 },
  { kind: 'cube', cross: 'white', target: [16_500, 20_000] },
  { kind: 'cube', cross: 'yellow', target: [17_000, 20_500] },
  { kind: 'cube', cross: 'white', target: [16_000, 19_500] },
];
/** Days ago each solve was made, in the plan's order (sessions of one to three). */
const DAYS_AGO = [12, 12, 10, 10, 8, 7, 7, 5, 4, 4, 2, 1, 1];

function when(i: number, today: Date): Date {
  const day = new Date(today);
  day.setUTCDate(day.getUTCDate() - DAYS_AGO[i]);
  // An evening in Japan (11:00-14:00 UTC), the solves of one session a minute or two apart.
  const session = DAYS_AGO.indexOf(DAYS_AGO[i]);
  const startMinute = 11 * 60 + Math.floor(seeded(SEED + DAYS_AGO[i])() * 150);
  day.setUTCHours(0, startMinute + (i - session) * 2, Math.floor(random() * 60), Math.floor(random() * 1000));
  return day;
}

const today = new Date();
const made: Made[] = PLAN.map((p, i) => {
  const now = when(i, today);
  if (p.kind === 'hand') {
    const scramble = generateScramble(random);
    const record = modeHandSolve('cfop', scramble, p.ms, { inspectionMs: Math.round(between(6_000, 11_000)), ...(p.plus2 ? { penalty: 'plus2' as const } : {}) }, now);
    return { record, notes: `by hand${p.plus2 ? ', +2' : ''}` };
  }
  return cubeSolve(p.cross, p.target, now);
});
const records = made.map((m) => m.record);

made.forEach(({ record, notes }) => {
  console.log(`${record.recordedAt.slice(0, 16)}  ${record.timer.padEnd(4)}  ${formatSolveTime(countedMs(record)).padStart(6)}  ${notes}`);
});
const newestFirst = records.map(countedMs).reverse();
console.log(`best ${formatSolveTime(Math.min(...newestFirst))}, ao5 ${formatSolveTime(averageOf(newestFirst, 5), { average: true })}, ao12 ${formatSolveTime(averageOf(newestFirst, 12), { average: true })}`);

if (OUT) {
  await writeFile(OUT, JSON.stringify(records));
  console.log(`written to ${OUT}`);
}
if (UPLOAD) await upload(records);

// --- The upload, as the app saves solves (solve-store.ts)

function keychain(withSecret: boolean): Promise<string> {
  const argv = ['find-generic-password', '-s', 'cfop-review-account', ...(withSecret ? ['-w'] : [])];
  return new Promise((resolve, reject) => {
    execFile('security', argv, { encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(new Error('The review account is not in the Keychain (service cfop-review-account)'));
      else resolve(stdout);
    });
  });
}

async function upload(solves: SolveRecord[]) {
  const email = /"acct"<blob>="([^"]+)"/.exec(await keychain(false))?.[1];
  const password = (await keychain(true)).replace(/\n$/, '');
  if (!email || !password) throw new Error('The Keychain item has no account name or password');
  const { url, key } = await supabaseConfig();
  const json = { apikey: key, 'Content-Type': 'application/json' };

  const signIn = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: json, body: JSON.stringify({ email, password }) });
  if (!signIn.ok) throw new Error(`Sign-in refused (${signIn.status})`);
  const session = await signIn.json() as { access_token: string; user: { id: string } };
  const auth = { ...json, Authorization: `Bearer ${session.access_token}` };
  try {
    const existing = await fetch(`${url}/rest/v1/solves?select=id&limit=1`, { headers: auth });
    if (!existing.ok) throw new Error(`Could not read the account's solves (${existing.status})`);
    if (((await existing.json()) as unknown[]).length > 0) throw new Error('The account already has solves; nothing was saved');
    const saved = await fetch(`${url}/rest/v1/rpc/save_solves`, {
      method: 'POST', headers: auth, body: JSON.stringify({ p_solves: solves, p_expected_user_id: session.user.id }),
    });
    if (!saved.ok) throw new Error(`save_solves refused (${saved.status}): ${await saved.text()}`);
    const back = await fetch(`${url}/rest/v1/solves?select=id&event=eq.cfop`, { headers: auth });
    const count = ((await back.json()) as unknown[]).length;
    console.log(`saved ${await saved.json()} solves; the account has ${count} CFOP solves`);
  } finally {
    await fetch(`${url}/auth/v1/logout?scope=local`, { method: 'POST', headers: auth });
  }
}
