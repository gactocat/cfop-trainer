// The page's side of the scramble worker: random-state scrambles, one kept
// ready ahead for each kind of solve, routes between cube states for the
// smart cube guide, and practice cases' setups as face turns. Where a worker cannot start, the same code runs on the
// main thread after a paint, so the page still works (it may pause while the
// tables are built).

import { noteDiagnostic } from '@/lib/dev-mode/diagnostics';
import type { CubeState, Face } from '@/lib/smart-cube/cube-state';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { scrambleFitsMode } from '@/lib/solve/solve-goal';
import type { CfopRequest, RouxRequest } from '@/lib/solver/cfop-request';
import type { CfopSolution } from '@/lib/solver/cfop-solver';
import type { RouxSolution } from '@/lib/solver/roux-solver';
import type { StageOptimal, StageOptimalRequest } from '@/lib/solver/stage-optimal';
import type { SolverMove } from '@/lib/solver/two-phase';
import type { PracticeSetupRequest } from '@/lib/solve/practice-setup';
import { recentSetups, rememberSetup } from '@/lib/solve/shown-setups';
import type { ScrambleRequest, ScrambleResponse } from '@/lib/solve/scramble-worker';

type Body = ScrambleRequest extends infer R ? (R extends ScrambleRequest ? Omit<R, 'id'> : never) : never;

let worker: Worker | null | undefined;
let nextId = 1;
interface Pending {
  body: Body;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  /** Times it has been sent to a worker. */
  tries: number;
  timer: ReturnType<typeof setTimeout> | null;
}
const pending = new Map<number, Pending>();

/**
 * A request not answered in this long, from when it was sent, is sent again
 * to a new worker: the worker may have stopped answering (a page in the
 * background for long, a search that never ends). The worker answers in
 * order, so the time counts any requests before it (the tables built first
 * take a few hundred milliseconds, more on a slow phone).
 */
function timeoutOf(body: Body): number {
  if (body.type === 'route') return body.timeLimitMs + 8000;
  if (body.type === 'practice-setup') return 8000;
  return 20000;
}
/** Sent this many times to a worker without an answer, a request is made on this thread instead. */
const MAX_TRIES = 2;

/** Run a request on this thread: the fallback when no worker can run. */
async function runHere(body: Body): Promise<unknown> {
  // Let the page paint its "making a scramble" state first.
  await new Promise((resolve) => setTimeout(resolve, 30));
  const { routeBetween } = await import('@/lib/solve/scramble');
  const { generateModeScramble } = await import('@/lib/solve/mode-scramble');
  const { initTwoPhase } = await import('@/lib/solver/two-phase');
  if (body.type === 'init') {
    initTwoPhase();
    return true;
  }
  if (body.type === 'scramble') return generateModeScramble(body.mode ?? 'cfop', body.face);
  if (body.type === 'cfop') return (await import('@/lib/solver/cfop-request')).solveCfopRequest(body);
  if (body.type === 'roux') return (await import('@/lib/solver/cfop-request')).solveRouxRequest(body);
  if (body.type === 'practice-setup') return (await import('@/lib/solve/practice-setup')).computePracticeSetup(body);
  if (body.type === 'stage-optimal') return (await import('@/lib/solver/stage-optimal')).stageOptimal(body.request);
  return routeBetween(body.from, body.to, body.timeLimitMs);
}

/** Take the requests waiting on the worker, their timers stopped. */
function takePending(): Pending[] {
  const waiting = [...pending.values()];
  pending.clear();
  for (const entry of waiting) if (entry.timer) clearTimeout(entry.timer);
  return waiting;
}

function failOver() {
  worker?.terminate();
  worker = null;
  for (const { body, resolve, reject } of takePending()) runHere(body).then(resolve, reject);
}

/** The worker did not answer in time: start a new one and send it what is waiting (made here after MAX_TRIES). */
function restartWorker() {
  worker?.terminate();
  worker = undefined;
  noteDiagnostic('scramble-worker-restarted', { waiting: [...pending.values()].map((entry) => ({ type: entry.body.type, tries: entry.tries })) });
  for (const entry of takePending()) {
    if (entry.tries >= MAX_TRIES) runHere(entry.body).then(entry.resolve, entry.reject);
    else send(entry.body, entry.resolve, entry.reject, entry.tries);
  }
}

function startWorker(): Worker | null {
  if (worker !== undefined) return worker;
  let started: Worker;
  try {
    started = new Worker(new URL('./scramble-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
    return null;
  }
  worker = started;
  started.addEventListener('message', (event: MessageEvent<ScrambleResponse>) => {
    const entry = pending.get(event.data.id);
    if (!entry) return;
    pending.delete(event.data.id);
    if (entry.timer) clearTimeout(entry.timer);
    if (event.data.error !== undefined) entry.reject(new Error(event.data.error));
    else entry.resolve(event.data.result);
  });
  // The worker script failed to load or crashed: finish its requests here
  // (unless it has been replaced since).
  started.addEventListener('error', () => { if (worker === started) failOver(); });
  return started;
}

function send(body: Body, resolve: Pending['resolve'], reject: Pending['reject'], tries: number) {
  const target = typeof Worker === 'undefined' ? null : startWorker();
  if (!target) {
    runHere(body).then(resolve, reject);
    return;
  }
  const id = nextId++;
  const entry: Pending = { body, resolve, reject, tries: tries + 1, timer: null };
  entry.timer = setTimeout(() => { if (pending.get(id) === entry) restartWorker(); }, timeoutOf(body));
  pending.set(id, entry);
  target.postMessage({ ...body, id });
}

function call(body: Body): Promise<unknown> {
  return new Promise((resolve, reject) => send(body, resolve, reject, 0));
}

// --- The scramble on screen, with the next one made ahead (one feed per kind)

export interface ScrambleSnapshot {
  /** Null while the next scramble is being made. */
  scramble: string | null;
  failed: boolean;
  /** Counts the scrambles given to the feed (give): a new count is a solve to begin again. */
  given: number;
}

/**
 * The scrambles of one kind of solve. `face` (f2l and ll) is where the
 * scramble leaves the cross, as it is written: mode-scramble.ts's
 * scrambleCrossFace for the scramble orientation and cross colour (U for a
 * white cross from white top, green front, the default).
 */
export interface ScrambleSpec {
  mode: SolveMode;
  face?: Face;
}

export interface ScrambleFeed {
  getSnapshot(): ScrambleSnapshot;
  getServerSnapshot(): ScrambleSnapshot;
  /** Subscribing starts the first scramble. */
  subscribe(listener: () => void): () => void;
  /** Show the next scramble: at once when it is ready, otherwise once made. */
  next(): void;
  /**
   * Show `scramble` (a recorded solve's, to solve it again) in place of the
   * one on screen; the one made ahead waits for the next.
   */
  give(scramble: string): void;
  /**
   * `scramble` was solved (its solve recorded, DNF and +2 too): once the
   * screen is left, the feed moves on, so the screen opened again never
   * shows it. One not yet solved stays.
   */
  spend(scramble: string): void;
  /** Solve the spent scramble again (Try again on the result): it stays. */
  reuse(): void;
}

const EMPTY: ScrambleSnapshot = { scramble: null, failed: false, given: 0 };

/** One feed per mode and, for the modes that leave a cross, per face. */
const specKey = ({ mode, face = 'U' }: ScrambleSpec) => (mode === 'f2l' || mode === 'll' ? `${mode}:${face}` : mode);

function createFeed(spec: ScrambleSpec, key: string): ScrambleFeed {
  const body: Body = { type: 'scramble', mode: spec.mode, face: spec.face };
  let snapshot = EMPTY;
  const listeners = new Set<() => void>();
  let ready: string | null = null;
  let making = false;
  let waitingSince: number | null = null;
  let given = 0;
  let spent: string | null = null;

  const show = (next: Omit<ScrambleSnapshot, 'given'>) => {
    snapshot = { ...next, given };
    listeners.forEach((l) => l());
  };

  const deliver = (scramble: string) => {
    if (waitingSince !== null) {
      // How long the screen waited, readable in the browser's performance timeline.
      performance.measure?.(key === 'cfop' ? 'cfop:scramble-wait' : `cfop:scramble-wait:${key}`, { start: waitingSince, end: performance.now() });
      waitingSince = null;
    }
    show({ scramble, failed: false });
  };

  // A scramble that does not fit its mode comes from a worker of an earlier
  // deploy (a service worker cache can hand one out): stop using the worker
  // and make the scramble here instead.
  const fits = (value: unknown) => typeof value === 'string' && scrambleFitsMode(spec.mode, value, spec.face);
  const makeAhead = () => {
    if (ready !== null || making) return;
    making = true;
    call(body).then((value) => {
      if (fits(value)) return value;
      failOver();
      return runHere(body);
    }).then((value) => {
      making = false;
      if (waitingSince !== null) {
        deliver(value as string);
        makeAhead();
      } else {
        ready = value as string;
      }
    }, () => {
      making = false;
      if (waitingSince !== null) show({ scramble: null, failed: true });
    });
  };

  const next = () => {
    spent = null;
    if (ready !== null) {
      const scramble = ready;
      ready = null;
      show({ scramble, failed: false });
    } else {
      waitingSince = performance.now();
      show(EMPTY);
    }
    makeAhead();
  };

  const give = (scramble: string) => {
    // One being made for the screen is kept ahead instead.
    waitingSince = null;
    spent = null;
    given += 1;
    show({ scramble, failed: false });
    makeAhead();
  };

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => EMPTY,
    subscribe(listener) {
      listeners.add(listener);
      if (snapshot.scramble === null && waitingSince === null) next();
      return () => {
        listeners.delete(listener);
        // The screen is gone with a solved scramble on it: the next one is
        // shown (or made) now, so the screen opened again starts afresh.
        if (listeners.size === 0 && spent !== null && spent === snapshot.scramble) next();
      };
    },
    next,
    give,
    spend(scramble) { spent = scramble; },
    reuse() { spent = null; },
  };
}

const feeds = new Map<string, ScrambleFeed>();

/** The scrambles of one kind of solve; the same feed for the same kind, so it can be read with useSyncExternalStore. */
export function scrambleFeed(spec: ScrambleSpec): ScrambleFeed {
  const key = specKey(spec);
  let feed = feeds.get(key);
  if (!feed) {
    feed = createFeed(spec, key);
    feeds.set(key, feed);
  }
  return feed;
}

// CFOP's scrambles, as before modes.
const cfopFeed = scrambleFeed({ mode: 'cfop' });
export const getScrambleSnapshot = cfopFeed.getSnapshot;
export const getScrambleServerSnapshot = cfopFeed.getServerSnapshot;
export const subscribeScramble = cfopFeed.subscribe;
export const nextScramble = cfopFeed.next;

/** Cube-frame turns from one state to another, or null when there is no way (an illegal state). */
export function findRoute(from: CubeState, to: CubeState, timeLimitMs = 200): Promise<SolverMove[] | null> {
  return call({ type: 'route', from, to, timeLimitMs }) as Promise<SolverMove[] | null>;
}

/** A CFOP solve of a state as a person makes one (cfop-solver.ts), or null when there is none (an illegal state). */
export function findCfopSolve(request: CfopRequest): Promise<CfopSolution | null> {
  return call({ type: 'cfop', ...request }) as Promise<CfopSolution | null>;
}

/** The same with Roux (roux-solver.ts). */
export function findRouxSolve(request: RouxRequest): Promise<RouxSolution | null> {
  return call({ type: 'roux', ...request }) as Promise<RouxSolution | null>;
}

/** Answers given, kept for the page's life: a stage's dialog opened again shows them at once. */
const stageOptimals = new Map<string, Promise<StageOptimal>>();
const stageOptimalsGiven = new Map<string, StageOptimal>();

/** A stage's answer already given, at once; undefined before. */
export const peekStageOptimal = (request: StageOptimalRequest): StageOptimal | undefined => stageOptimalsGiven.get(JSON.stringify(request));

/** A solve's stage in the fewest moves (stage-optimal.ts), worked out once per request. */
export function findStageOptimal(request: StageOptimalRequest): Promise<StageOptimal> {
  const key = JSON.stringify(request);
  let answer = stageOptimals.get(key);
  if (!answer) {
    const body: Body = { type: 'stage-optimal', request };
    answer = call(body).then(
      (value) => (value && typeof value === 'object' && 'solutions' in value ? value as StageOptimal : runHere(body) as Promise<StageOptimal>),
      // A worker of an earlier deploy (from a service worker cache) does not know the request.
      () => runHere(body) as Promise<StageOptimal>,
    );
    answer.then((value) => { stageOptimalsGiven.set(key, value); }, () => { stageOptimals.delete(key); });
    stageOptimals.set(key, answer);
  }
  return answer;
}

/** Build the solver's tables now, so the first request does not wait for them. */
export function warmScrambleWorker(): void {
  void call({ type: 'init' }).catch(() => {});
}

/**
 * A practice case's setup as face turns (practice-setup.ts), or null when the
 * plain setup reaches no legal state. With noise it is none of the case's last
 * ones (shown-setups.ts), and is remembered as one of them.
 */
export async function findPracticeSetup({ caseId, ...request }: Omit<PracticeSetupRequest, 'avoid'> & { caseId: string }): Promise<string | null> {
  const avoid = request.noise ? recentSetups(caseId) : [];
  const setup = await makePracticeSetup({ type: 'practice-setup', ...request, avoid }, avoid);
  if (request.noise && setup) rememberSetup(caseId, setup);
  return setup;
}

async function makePracticeSetup(body: Body, avoid: readonly string[]): Promise<string | null> {
  try {
    const value = await call(body);
    if (value === null || (typeof value === 'string' && !avoid.includes(value))) return value;
  } catch {
    // Below.
  }
  // A worker of an earlier deploy (from a service worker cache) does not know the request, or what to avoid.
  return runHere(body) as Promise<string | null>;
}
