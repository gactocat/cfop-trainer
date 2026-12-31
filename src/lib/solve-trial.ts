// The Android trial build's word on how long a solve's end takes on a real
// phone, in its log (smart-cube/cube-trial.ts): from the last turn (or the
// press) to the record made, the solve saved, the result on the page and
// painted, and its cube drawn; what the result waited for on its way
// (result-trial.ts); and the slowest frames of the cube while the solve ran. Also how what the first result works out was made ahead on the
// scramble screen (prepare-result.ts), and whether all of it was there when a
// solve ended. Called only where NEXT_PUBLIC_CUBE_TRIAL itself is compared, so no
// other build has it (scripts/verify-no-cube-trial.mts).

import { whenDrawn } from '@/lib/cube-look';
import { watchCubeFrames } from '@/lib/cube-perf';
import type { PrepareWatch } from '@/lib/prepare-result';
import { watchResultWay } from '@/lib/result-trial';
import { noteTrial } from '@/lib/smart-cube/cube-trial';
import { resultWorkLeft, type ResultNeeds } from '@/lib/solve/result-work';
import type { SolveRecord } from '@/lib/solve/solve-record';

const LONG_MS = 25;
const STALL_MS = 100;
const SLOWEST = 5;
/** What has not come by then is said to be missing. */
const WAIT_MS = 6000;
const STEPS = ['record made', 'result on the page', 'result painted', 'saved', 'its cube drawn'] as const;
type Step = (typeof STEPS)[number];

let frames: number[] = [];
let ended: { by: string; at: number; steps: Map<Step, number>; timer: ReturnType<typeof setTimeout>; way: ReturnType<typeof watchResultWay> } | null = null;
/** The last solve's way, until its line is written. */
let lastWay: ReturnType<typeof watchResultWay> | null = null;

/** The solve begins: the cube's frames count from here. */
export function trialSolveBegan() {
  frames = [];
  watchCubeFrames((ms) => { frames.push(ms); });
}

function tell() {
  if (!ended) return;
  const { by, steps, timer, way } = ended;
  ended = null;
  clearTimeout(timer);
  noteTrial(`solve ended, ms after ${by}: ${STEPS.map((step) => `${step} ${steps.has(step) ? Math.round(steps.get(step)!) : 'not seen'}`).join(', ')}`);
  way.end();
}

/** The last turn seen, or the press that stopped the timer, at `at` (performance.now()). */
export function trialSolveEnded(by: 'the last turn' | 'the press', at: number) {
  tell();
  lastWay?.end(true);
  watchCubeFrames(null);
  const slowest = [...frames].sort((a, b) => b - a).slice(0, SLOWEST).map((ms) => Math.round(ms)).join(', ');
  noteTrial(`the cube while solving: ${frames.length} frames, ${frames.filter((ms) => ms > LONG_MS).length} over ${LONG_MS} ms, `
    + `${frames.filter((ms) => ms > STALL_MS).length} over ${STALL_MS} ms, slowest ${slowest || 'none'}`);
  lastWay = watchResultWay(by, at, noteTrial);
  ended = { by, at, steps: new Map(), timer: setTimeout(tell, WAIT_MS), way: lastWay };
}

export function trialStep(step: Step) {
  if (!ended || ended.steps.has(step)) return;
  ended.steps.set(step, performance.now() - ended.at);
  if (ended.steps.size === STEPS.length) tell();
}

/** The result is on the page (`frame`), not painted yet. */
export function trialResult(frame: HTMLElement) {
  const solve = ended;
  if (!solve) return;
  trialStep('result on the page');
  solve.way.onPage(frame);
  requestAnimationFrame(() => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); trialStep('result painted'); };
    port2.postMessage(null);
  });
  const look = () => {
    if (ended !== solve) return;
    const player = frame.querySelector<HTMLElement>('[data-ui="ResultCube"] twisty-player');
    if (player) void whenDrawn(player).then(() => { if (ended === solve) trialStep('its cube drawn'); });
    else requestAnimationFrame(look);
  };
  look();
}

// --- What was made ahead on the scramble screen

let needs: ResultNeeds | null = null;
/** The scramble screen as last opened, until its line is written. */
let opening: { at: number; began: number | null; pieces: number; longest: number; work: number; presses: number } | null = null;

const leftOver = (n: ResultNeeds) => {
  const { date, crosses, solves } = resultWorkLeft(n);
  return [...(date ? ['the date'] : []), ...(crosses.length ? [`the cases of ${crosses.length} crosses`] : []), ...(solves ? [`${solves} older solves`] : [])].join(', ');
};

function tellPrepared(how: string) {
  if (!opening) return;
  const { at, began, pieces, longest, work, presses } = opening;
  opening = null;
  const left = needs ? leftOver(needs) : 'the older solves not loaded';
  if (began === null && !left) { noteTrial('prepared ahead: everything was ready as the scramble screen came'); return; }
  noteTrial(`prepared ahead, ms after the scramble screen came: ${began === null ? 'not begun' : `began ${Math.round(began - at)}`}, ${how} ${Math.round(performance.now() - at)}, `
    + `${pieces} pieces, longest ${Math.round(longest)}, ${Math.round(work)} in all, held off by ${presses} presses, left: ${left || 'nothing'}`);
}

/** What the next result needs, as the timer has it now. */
export function trialNeeds(next: ResultNeeds | null) {
  needs = next;
}

export const trialPrepare: PrepareWatch = {
  opened() { opening = { at: performance.now(), began: null, pieces: 0, longest: 0, work: 0, presses: 0 }; },
  began() { if (opening) opening.began ??= performance.now(); },
  piece(ms) {
    if (!opening) return;
    opening.pieces++;
    opening.work += ms;
    opening.longest = Math.max(opening.longest, ms);
  },
  stopped(by) {
    if (by === 'a press') { if (opening) opening.presses++; } else tellPrepared(by === 'a turn' ? 'stopped by a turn at' : 'the scramble screen left at');
  },
  ended() { tellPrepared('ended'); },
};

/** The solve just recorded, before its result reads anything: whether all was made. */
export function trialReady(solve: SolveRecord) {
  if (!needs) return;
  const left = leftOver(needs);
  const own = solve.split && resultWorkLeft(needs).crosses.includes(solve.split.cross);
  noteTrial(`the result finds ${left ? `not ready: ${left}` : 'everything ready'}${solve.split ? `, the cases of its own cross ${own ? 'not ' : ''}ready` : ''}`);
}
