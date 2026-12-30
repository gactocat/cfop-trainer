// The Android trial build's word on how long a solve's end takes on a real
// phone, in its log (smart-cube/cube-trial.ts): from the last turn (or the
// press) to the record made, the solve saved, the result on the page and
// painted, and its cube drawn; and the slowest frames of the cube while the
// solve ran. Called only where NEXT_PUBLIC_CUBE_TRIAL itself is compared, so no
// other build has it (scripts/verify-no-cube-trial.mts).

import { whenDrawn } from '@/lib/cube-look';
import { watchCubeFrames } from '@/lib/cube-perf';
import { noteTrial } from '@/lib/smart-cube/cube-trial';

const LONG_MS = 25;
const STALL_MS = 100;
const SLOWEST = 5;
/** What has not come by then is said to be missing. */
const WAIT_MS = 6000;
const STEPS = ['record made', 'result on the page', 'result painted', 'saved', 'its cube drawn'] as const;
type Step = (typeof STEPS)[number];

let frames: number[] = [];
let ended: { by: string; at: number; steps: Map<Step, number>; timer: ReturnType<typeof setTimeout> } | null = null;

/** The solve begins: the cube's frames count from here. */
export function trialSolveBegan() {
  frames = [];
  watchCubeFrames((ms) => { frames.push(ms); });
}

function tell() {
  if (!ended) return;
  const { by, steps, timer } = ended;
  ended = null;
  clearTimeout(timer);
  noteTrial(`solve ended, ms after ${by}: ${STEPS.map((step) => `${step} ${steps.has(step) ? Math.round(steps.get(step)!) : 'not seen'}`).join(', ')}`);
}

/** The last turn seen, or the press that stopped the timer, at `at` (performance.now()). */
export function trialSolveEnded(by: 'the last turn' | 'the press', at: number) {
  tell();
  watchCubeFrames(null);
  const slowest = [...frames].sort((a, b) => b - a).slice(0, SLOWEST).map((ms) => Math.round(ms)).join(', ');
  noteTrial(`the cube while solving: ${frames.length} frames, ${frames.filter((ms) => ms > LONG_MS).length} over ${LONG_MS} ms, `
    + `${frames.filter((ms) => ms > STALL_MS).length} over ${STALL_MS} ms, slowest ${slowest || 'none'}`);
  ended = { by, at, steps: new Map(), timer: setTimeout(tell, WAIT_MS) };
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
