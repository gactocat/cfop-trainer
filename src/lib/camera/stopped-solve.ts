// A solve in front of the camera once its clock was stopped. It is a Full
// Solve timed by hand, and kept as one at once, before anything is read. Then
// its turns are read and added to the same record, which never changes its
// time; read or not, right or wrong, the solve stays and counts
// (docs/camera-solve.md). All of this is outside the screen, so a screen left
// in the meantime loses nothing.

import { isNativeApp, NativeBridge } from '@/lib/native';
import { getSolvesSnapshot, saveSolve } from '@/lib/solve-store';
import type { ColourHolding } from '@/lib/smart-cube/holding';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { filmedRecord, withoutReadTurns, withReadTurns, withSureTurns } from '@/lib/solve/video-solve';
import type { LiveSolve } from '@/lib/video-reader/live-reader';
import { openLiveThread, type LiveResult, type LiveRun, type LiveStage, type LiveThread } from '@/lib/video-reader/live-client';
import type { ReadProblem } from '@/lib/video-reader/read-error';
import { sureOfTurns } from '@/lib/video-reader/sureness';
import { VideoFrames } from '@/lib/video-frames/native-frames';
import { noteRun, noteWide, type WideSearch } from './camera-runs';
import { getCameraSettings } from './camera-settings-store';
import { keepSolve } from './kept-solves';
import { CameraFrames } from './native-camera';

/** Writes what came of a solve, and more, into the phone's own report. */
export type Note = (more?: object) => void;

export interface StoppedSolve {
  /** As it was kept at the stop. What it is now, its turns and penalty with it, the records say (useSolves). */
  record: SolveRecord;
  /** How far the reading is; null once it is over. */
  reading: { stage: LiveStage; part: number } | null;
  /** What came of it: turns on the record (and what was said of them), or why there are none. */
  turns: 'read' | 'right' | 'wrong' | ReadProblem | 'fault' | null;
  /** Read, but not from the scramble shown. */
  otherScramble: boolean;
  /** Whether the turns read are told to be those made (sureness.ts), once that is worked out. */
  sure: boolean | null;
  fit: number | null;
  /** The device could not keep it. */
  unsaved: boolean;
  /** Its frames, where they are wanted. */
  frames: 'keeping' | 'kept' | 'failed' | null;
}

let solve: StoppedSolve | null = null;
/** What belongs to it and is not shown. */
let own: { run: LiveRun | null; result: LiveResult | null; scrambleHolding: ColourHolding } | null = null;
const listeners = new Set<() => void>();
const set = (next: StoppedSolve | null) => {
  solve = next;
  listeners.forEach((listener) => listener());
};
const patch = (id: string, change: Partial<StoppedSolve>) => { if (solve?.record.id === id) set({ ...solve, ...change }); };

export const getStoppedSolve = () => solve;
export const getServerStoppedSolve = () => null;
export function subscribeStoppedSolve(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

async function keep(record: SolveRecord): Promise<void> {
  try {
    await saveSolve(record);
    patch(record.id, { unsaved: false });
  } catch (error) {
    console.warn('The solve could not be kept', error);
    patch(record.id, { unsaved: true });
  }
}

/** Changes a solve as it is in the records now, so a penalty or a star set meanwhile stays; one deleted meanwhile stays deleted. */
function change(id: string, edit: (record: SolveRecord) => SolveRecord): void {
  const now = getSolvesSnapshot('cfop').solves.find((record) => record.id === id);
  if (now) void keep(edit(now));
}

/** Keeps the solve just stopped, and has its turns read by `run`, stopped `at` the same moment (performance.now()); without one, the time is all there is. */
export function stopSolve(record: SolveRecord, scrambleHolding: ColourHolding, run: LiveRun | null, at: number, note: Note): void {
  void keep(record);
  leaveSolve();
  own = { run, result: null, scrambleHolding };
  run?.done.then((result) => { if (result) settled(record, result, scrambleHolding, note); }, (error) => {
    console.warn('The solve could not be read', error);
    over(record.id, { turns: 'fault' });
  });
  try {
    run?.stop(at);
  } catch (error) {
    console.warn('The solve could not be read', error);
    run = null;
  }
  set({ record, reading: run && { stage: 'frames', part: 0 }, turns: run ? null : 'fault', otherScramble: false, sure: null, fit: null, unsaved: false, frames: null });
}

export function readingSolve(stage: LiveStage, part: number): void {
  if (solve?.reading) set({ ...solve, reading: { stage, part } });
}

function over(id: string, outcome: Partial<StoppedSolve>) {
  patch(id, { ...outcome, reading: null });
  if (!screens) tidy();
}

function settled(record: SolveRecord, result: LiveResult, scrambleHolding: ColourHolding, note: Note) {
  const { read, problem } = result, { id, scramble } = record, at = new Date(record.recordedAt);
  // On the scramble shown when its turns solve that, else on the one read.
  type Filmed = ReturnType<typeof filmedRecord>;
  let shown: Filmed = null, made: Filmed = null;
  try {
    shown = read && filmedRecord({ ...read, scramble, scrambleHolding }, at);
    made = read && (shown?.solved ? shown : filmedRecord({ ...read, scrambleHolding: { top: 'white', front: 'green' } }, at));
    const turns = made?.record;
    if (turns) change(id, (now) => withReadTurns(now, turns, false));
  } catch (error) {
    console.warn('The turns could not be added', error);
    made = null;
  }
  if (own && solve?.record.id === id) own.result = result;
  // Unread, its frames are kept at once.
  if (!made) keepFrames(record, result, scrambleHolding);
  over(id, { turns: made ? 'read' : problem ?? 'fault', otherScramble: !!made && !shown?.solved, fit: made ? read!.fit : null });
  note();
  void measured(result, made && !!shown?.solved, note, made && read ? checked(record, read) : null);
}

/** Whether its turns are sure is told after them: that takes longer than the search. Until then, and if it is not waited for, the record says that they are not. */
async function checked(record: SolveRecord, read: LiveSolve) {
  const lead = await thread?.lead() ?? undefined, sure = sureOfTurns({ ...read, lead }), here = solve?.record.id === record.id && solve.turns;
  // Taken off meanwhile, or told to be right: nothing is left to say.
  if (sure && here !== 'wrong') change(record.id, withSureTurns);
  patch(record.id, { sure });
}

/** For the table of measurements and the log. The searches compared wait until the reader's thread has said how sure the turns are. */
async function measured({ ms, read, problem, mirrored, measures }: LiveResult, asShown: boolean | null, note: Note, sure: Promise<void> | null) {
  const device = isNativeApp() ? await CameraFrames.device().catch(() => null) : null;
  const row = noteRun({
    ms, read: asShown !== null, asShown, fit: read?.fit ?? null, mirrored,
    battery: device?.battery ?? null, thermal: device?.thermal ?? null, search: read?.ms.search ?? null, searches: read?.searches ?? 0, measures,
  });
  void NativeBridge.debugLog({ message: `camera-solve ${JSON.stringify({ ...row, problem, notation: read?.notation })}` }).catch(() => {});
  await sure;
  if (getCameraSettings().measureWide) await searchWide(row.number, note);
}

/** Compared for a use to come: the search as it is, and with states enough for the fastest solves. */
const WIDE = [1500, 8000];
/** The same search on the solve just stopped, read or not, once with each: how long, and how much less memory the device had free at most than before the first. The next solve's frames wait for it. */
async function searchWide(number: number, note: Note) {
  const done: WideSearch[] = [], native = isNativeApp();
  for (const states of WIDE) {
    noteWide(number, { asked: WIDE.length, done: [...done] });
    if (native) await VideoFrames.startMemory({ goingOn: done.length > 0 }).catch(() => {});
    const measure = await thread?.measure(states) ?? null;
    const memory = native ? (await VideoFrames.peakMemory().catch(() => null))?.deviceDropBytes ?? null : null;
    done.push({ states, measure: measure && { ...measure, memory } });
  }
  noteWide(number, { asked: WIDE.length, done });
  note({ wide: done });
}

function keepFrames(record: SolveRecord, result: LiveResult, scrambleHolding: ColourHolding) {
  const { frames, read, hand, problem, mirrored, measures } = result, { id, scramble, recordedAt } = record;
  if (own?.result === result) own.result = null;
  if (!frames) return;
  patch(id, { frames: 'keeping' });
  keepSolve(frames, {
    id, scramble, scrambleHolding, solvedAt: recordedAt, hand, problem, clockMs: result.ms, mirrored, measures, read: read && { ...read, start: [...read.start] },
  }).then(() => patch(id, { frames: 'kept' }), (error) => {
    console.warn('The frames could not be kept', error);
    patch(id, { frames: 'failed' });
  }).finally(() => frames.keeper.close());
}

/** What its solver says of the turns. Wrong, they come off the record again and the frames are kept, where asked for; the time stays either way. */
export function judgeTurns(right: boolean): void {
  if (solve?.turns !== 'read' || !own) return;
  const { record } = solve, { result, scrambleHolding } = own;
  set({ ...solve, turns: right ? 'right' : 'wrong' });
  change(record.id, (now) => (right ? withSureTurns(now) : withoutReadTurns(now, record.scramble)));
  if (result && !right) keepFrames(record, result, scrambleHolding);
  else letGo();
}

/** Tries again to keep one that the device could not keep. */
export function keepAgain(): void {
  if (solve) void keep(getSolvesSnapshot('cfop').solves.find(({ id }) => id === solve!.record.id) ?? solve.record);
}

function letGo() {
  own?.result?.frames?.keeper.close();
  if (own) own.result = null;
}

/** On to the next: what is still being read is left, and the record stays as it is. */
export function leaveSolve(): void {
  own?.run?.leave();
  // Turns that nobody is sure of can be read again, where the frames are wanted.
  if (own?.result && solve?.turns === 'read' && !solve.sure) keepFrames(solve.record, own.result, own.scrambleHolding);
  letGo();
  own = null;
  if (solve) set(null);
}

// --- The reader's thread, for all the solves of the screen, so the networks
// are loaded once; a solve still being read when the screen is left has it until then.

let thread: LiveThread | null = null;
let screens = 0;

export function enterCamera(): LiveThread {
  screens++;
  return thread ??= openLiveThread();
}

export function leaveCamera(): void {
  screens--;
  setTimeout(() => { if (!screens) tidy(); }, 0);
}

function tidy() {
  if (solve?.reading) return;
  leaveSolve();
  thread?.close();
  thread = null;
}
