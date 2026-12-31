// Field measurement of the 3D cubes (cube_perf in docs/analytics.md): how
// long each cube took to appear, whether its look compiled, and how smoothly
// it moved, counted on the visitor's device and sent once per cube, after
// the fact, through analytics.ts (website only, never from a developer).
//
// Light by rule: nothing runs but what cube-look.ts's hooks already run. A
// render and a cube asking to be drawn (cubing.js's scheduleRender, when
// nothing was pending) each read the animation frame's time and bump fixed
// counters. A frame's time is from the frame the cube asked in to the frame
// it was drawn in: while a cube moves, each frame asks for the next, so it
// is the frame interval (16.7 ms at 60 Hz, 33.3 when one is dropped), and a
// pause between moves (when nothing asks) is never taken for a long frame.
// Nothing is allocated per frame (a fixed histogram per cube gives the
// p95), no animation frame is added, and the event is built in an idle
// callback once the cube is gone, or at once when the page is hidden.
// Nothing is sent while timing.

import { track, type AnalyticsEvents } from '@/lib/analytics';
import { appPath } from '@/lib/locale-path';
import { isSharedPage } from '@/lib/share-link/share-link';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';

export type CubeScreen = AnalyticsEvents['cube_perf']['screen'];
export type GpuClass = AnalyticsEvents['cube_perf']['gpu_class'];
/** The look a cube is drawn in (cube-look.ts): e, or A2 flat and unlit. */
export type CubeLook = 'e' | 'A2';
/** Which component made the cube: a live / guided cube (VirtualCube) or a case player. */
export type CubeKind = 'virtual' | 'case';

/**
 * What a frame was: `first_draw`, the frame the cube was first drawn in (asked
 * for the next one in it); `turn`, asked for in the frame of the last draw (a
 * turn or animation going on); `turn_start`, asked for after a pause (a turn
 * starting, or one redraw).
 */
export type FramePhase = 'first_draw' | 'turn' | 'turn_start';

/** A frame longer than this is a dropped one at 60 Hz (as the lab's scripts count). */
const LONG_MS = 25;
const STALL_MS = 100;
/** Histogram buckets of 1 ms; the last takes everything longer. */
const BUCKETS = 128;

export interface CubePerf {
  kind: CubeKind;
  screen: CubeScreen;
  live: boolean;
  /** performance.now() when the cube was made, its first render's start, the first draw's end. */
  made: number;
  renderStart: number;
  firstDraw: number;
  firstFrameMs: number;
  /** The animation frame's time when the cube asked to be drawn with nothing pending (-1: nothing pending). */
  asked: number;
  frames: number;
  over: number;
  /** Frames over 100 ms: a stall anyone feels. */
  stalls: number;
  longest: number;
  /** The longest frame's end, ms after the cube was made, and what it was (see FramePhase). */
  longestAt: number;
  longestPhase: FramePhase;
  /** The animation frame's time of the last render, and of the first draw (-1: none yet). */
  lastFrame: number;
  firstDrawFrame: number;
  histogram: Uint16Array;
  renderer: object | null;
  lookOk: boolean;
  lookChecks: number;
  /** performance.now() when it was shown flat for want of WebGL (webgl-fallback.ts; 0: it was not). */
  flatAt: number;
  /** The page was hidden, frozen or left while the cube was on it. */
  away: boolean;
  /** performance.now() when it left the page (0: still there). */
  ended: number;
  sent: boolean;
}

// The Android trial build counts too, for its log alone (solve-trial.ts): nothing is sent from an app.
const BUILT = process.env.NEXT_PUBLIC_NATIVE_APP !== '1' || process.env.NEXT_PUBLIC_CUBE_TRIAL === '1';
let onFrame: ((ms: number) => void) | null = null;
/** The Android trial build: told each frame's time of any cube, until called with null. */
export function watchCubeFrames(told: ((ms: number) => void) | null) {
  onFrame = told;
}
let onFirstFrame: ((what: 'begun' | 'drawn') => void) | null = null;
/** The Android trial build: told as a new cube begins its first frame and has drawn it, until called with null. */
export function watchFirstFrames(told: ((what: 'begun' | 'drawn') => void) | null) {
  onFirstFrame = told;
}
const alive = new Set<CubePerf>();
const waiting: CubePerf[] = [];
const lostRenderers = new WeakSet<object>();
let smartCubeConnected = false;
let listening = false;
/** The page is hidden or frozen: no frames come, so a frame asked for now or before would count the time away. */
let pageAway = false;
let flushScheduled = false;
let unsubscribeTimer: (() => void) | null = null;

/** The screen a cube is on, from the path it was made on (without its language's /ja). */
export function screenOf(path: string): CubeScreen {
  const p = appPath(path);
  if (p.startsWith('/drills/')) return 'drill';
  if (isSharedPage(p) || /\/(records|times)\/detail\/?$/.test(p)) return 'replay';
  if (p.startsWith('/solve/')) return 'solve';
  if (/^\/(pll|oll|f2l)\/(random|[^/]+\/practice)(\/|$)/.test(p)) return 'practice';
  if (/^\/(pll|oll|f2l)\/[^/]+\/?$/.test(p)) return 'case';
  return 'other';
}

/** A GPU's maker from the renderer's name, never the name itself (a fingerprinting signal). */
export function gpuClassOf(name: string): GpuClass {
  const n = name.toLowerCase();
  // A name a browser puts in place of the GPU's (Brave, Firefox resisting
  // fingerprinting, no WEBGL_debug_renderer_info: "WebKit WebGL",
  // "Mozilla", a random word) names no graphics API or chip: unknown, not other.
  if (!n || !/angle|gpu|graphics|opengl|direct3d|d3d1|vulkan|metal|mesa|adreno|qualcomm|mali|powervr|imagination|nvidia|geforce|quadro|tegra|amd|radeon|\bati\b|intel|apple|xclipse|vivante|videocore/.test(n)) return 'unknown';
  if (/adreno|qualcomm/.test(n)) return 'adreno';
  if (/mali/.test(n)) return 'mali';
  if (/powervr|imagination/.test(n)) return 'powervr';
  if (/nvidia|geforce|quadro|tegra/.test(n)) return 'nvidia';
  if (/\bamd\b|radeon|\bati\b/.test(n)) return 'amd';
  if (/intel/.test(n)) return 'intel';
  if (/apple/.test(n)) return 'apple';
  return 'other';
}

/** A smart cube connected or gone (smart-cube-store.ts): cubes on screen while one is connected are its live cube. */
export function noteSmartCube(connected: boolean) {
  // In the trial build a cube's first frame waits as in the app itself (cube-look.ts's mayHold asks for `live`).
  if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') return;
  smartCubeConnected = connected;
  if (connected) for (const perf of alive) if (perf.kind === 'virtual') perf.live = true;
}

/** Starts counting a cube just made (drawOnPage). */
export function startCubePerf(kind: CubeKind): CubePerf | null {
  if (!BUILT || typeof window === 'undefined') return null;
  const perf: CubePerf = {
    kind,
    screen: screenOf(window.location.pathname),
    live: kind === 'virtual' && smartCubeConnected,
    made: performance.now(),
    renderStart: 0,
    firstDraw: 0,
    firstFrameMs: 0,
    asked: -1,
    frames: 0,
    over: 0,
    stalls: 0,
    longest: 0,
    longestAt: 0,
    longestPhase: 'turn',
    lastFrame: -1,
    firstDrawFrame: -1,
    histogram: new Uint16Array(BUCKETS),
    renderer: null,
    lookOk: false,
    lookChecks: 0,
    flatAt: 0,
    away: pageAway,
    ended: 0,
    sent: false,
  };
  alive.add(perf);
  if (!listening) {
    listening = true;
    document.addEventListener('visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      away(hidden);
      if (hidden) sendAllNow();
    });
    window.addEventListener('pagehide', () => { away(true); sendAllNow(); });
    window.addEventListener('pageshow', () => away(false));
    document.addEventListener('freeze', () => away(true));
    document.addEventListener('resume', () => away(false));
  }
  return perf;
}

/**
 * The time of the animation frame now running, or of the last one between
 * frames (the document timeline's, the time requestAnimationFrame gets):
 * the same for everything drawn in a frame, wherever in it.
 */
function frameTime(): number {
  const time = document.timeline?.currentTime;
  return typeof time === 'number' ? time : performance.now();
}

/** The cube asked to be drawn (cubing.js's scheduleRender). */
export function cubeAsked(perf: CubePerf) {
  if (perf.asked < 0 && !pageAway) perf.asked = frameTime();
}

/**
 * The page goes away (hidden, frozen, left) or comes back: a frame asked for
 * before is not counted, as animation frames stop while it is away (a cube
 * that asked just before the app was switched would report seconds).
 */
function away(on: boolean) {
  pageAway = on;
  for (const perf of alive) {
    perf.asked = -1;
    if (on) perf.away = true;
  }
}

/** A render of the cube starts (its scene's onBeforeRender), at `now` (performance.now()). */
export function cubeRenderStart(perf: CubePerf, now: number) {
  const frame = frameTime();
  if (perf.firstDraw === 0) {
    perf.renderStart = now;
    if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') onFirstFrame?.('begun');
  } else if (perf.asked >= 0) {
    const ms = frame - perf.asked;
    perf.frames++;
    if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') onFrame?.(ms);
    if (ms > LONG_MS) perf.over++;
    if (ms > STALL_MS) perf.stalls++;
    if (ms > perf.longest) {
      perf.longest = ms;
      perf.longestAt = now - perf.made;
      perf.longestPhase = perf.asked === perf.firstDrawFrame ? 'first_draw' : perf.asked === perf.lastFrame ? 'turn' : 'turn_start';
    }
    perf.histogram[ms < BUCKETS - 1 ? ms | 0 : BUCKETS - 1]++;
  }
  perf.lastFrame = frame;
  perf.asked = -1;
}

/**
 * A render ended (its scene's onAfterRender): the first that drew anything
 * is the cube's first frame, and whether the look's program is in use and
 * compiled is read until it is (on a GPU). Returns whether it still needs
 * to be told (false: the hook may be taken off).
 */
export function cubeRenderEnd(perf: CubePerf, renderer: { info: { render: { calls: number }; programs?: { cacheKey: string; diagnostics?: { runnable: boolean } }[] | null }; domElement?: HTMLCanvasElement }, software: boolean): boolean {
  if (perf.firstDraw === 0) {
    if (renderer.info.render.calls === 0) return true;
    perf.firstDraw = performance.now();
    if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') onFirstFrame?.('drawn');
    perf.firstDrawFrame = perf.lastFrame;
    perf.firstFrameMs = perf.firstDraw - perf.renderStart;
    perf.renderer = renderer;
    watchLoss(renderer);
  }
  if (software) return false;
  perf.lookOk = !!renderer.info.programs?.some((program) => program.cacheKey.includes('cube-look') && program.diagnostics?.runnable !== false);
  // The look may come a render or two after the first draw (a material found later); not for ever.
  return !perf.lookOk && ++perf.lookChecks < 30;
}

/** The cube is shown flat, WebGL refused or its drawing lost for good (drawOnPage). */
export function cubeShownFlat(perf: CubePerf | null) {
  if (perf) perf.flatAt = performance.now();
}

const watched = new WeakSet<object>();
function watchLoss(renderer: { domElement?: HTMLCanvasElement }) {
  const canvas = renderer.domElement;
  if (!canvas || watched.has(renderer)) return;
  watched.add(renderer);
  canvas.addEventListener('webglcontextlost', () => { lostRenderers.add(renderer); });
}

/** The cube is gone (drawOnPage's cleanup): its event goes out when the page is idle. */
export function endCubePerf(perf: CubePerf | null) {
  if (!perf || perf.sent) return;
  perf.ended = performance.now();
  alive.delete(perf);
  waiting.push(perf);
  scheduleFlush();
}

type RendererFacts = { software: boolean | null; gpuClass: GpuClass; look: CubeLook | null };
let rendererOf: () => RendererFacts = () => ({ software: null, gpuClass: 'unknown', look: null });

/** cube-look.ts tells how to read the renderer's kind (known from the first cube's first render). */
export function setRendererReader(reader: () => RendererFacts) {
  rendererOf = reader;
}

function scheduleFlush() {
  if (flushScheduled) return;
  if (getTimerFocus()) {
    unsubscribeTimer ??= subscribeTimerFocus(() => {
      if (getTimerFocus()) return;
      unsubscribeTimer?.();
      unsubscribeTimer = null;
      scheduleFlush();
    });
    return;
  }
  flushScheduled = true;
  const run = () => {
    flushScheduled = false;
    if (getTimerFocus()) { scheduleFlush(); return; }
    for (const perf of waiting.splice(0)) send(perf, false);
  };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 10_000 });
  else window.setTimeout(run, 2000);
}

/** The page is hidden or leaving: everything counted goes out now (idle callbacks may never come). */
function sendAllNow() {
  if (getTimerFocus()) return;
  for (const perf of waiting.splice(0)) send(perf, true);
  for (const perf of alive) send(perf, true);
}

/** The frame time at `share` of the frames (0.5: the median), as its 1 ms bucket's upper end. */
function quantile(histogram: Uint16Array, frames: number, share: number): number | null {
  if (frames === 0) return null;
  const rank = Math.ceil(frames * share);
  let seen = 0;
  for (let ms = 0; ms < histogram.length; ms++) {
    seen += histogram[ms];
    if (seen >= rank) return ms + 1;
  }
  return histogram.length;
}

function dprBucket(): '1' | '1.5' | '2' | '3' {
  const dpr = window.devicePixelRatio || 1;
  return dpr < 1.25 ? '1' : dpr < 1.75 ? '1.5' : dpr < 2.5 ? '2' : '3';
}

const round = (ms: number) => Math.round(Math.min(ms, 600_000));

function send(perf: CubePerf, now: boolean) {
  if (perf.sent) return;
  perf.sent = true;
  alive.delete(perf);
  const { software, gpuClass, look } = rendererOf();
  const common = {
    screen: perf.screen === 'replay' ? 'replay' : perf.live ? 'live' : perf.screen,
    renderer: software === null ? 'unknown' : software ? 'software' : 'gpu',
    gpu_class: gpuClass,
    look,
    context_lost: perf.renderer !== null && lostRenderers.has(perf.renderer),
    page_hidden: perf.away,
    dpr: dprBucket(),
    flat: perf.flatAt > 0,
  } as const;
  // Shown flat on purpose: nothing WebGL drew to measure, only how long the flat drawing took to show.
  if (perf.flatAt > 0) {
    track('cube_perf', { ...common, flat: true, drawn: false, first_flat_ms: round(perf.flatAt - perf.made), mounted_ms: round((perf.ended || performance.now()) - perf.made) }, now ? { now: true } : undefined);
    return;
  }
  // A cube gone before its first draw (a quick page change, the timer's cube
  // swapped) has no look to judge and no frames: told apart by drawn, with how
  // long it was there, so a device that fails to draw at all still shows.
  track('cube_perf', perf.firstDraw === 0 ? { ...common, drawn: false, mounted_ms: round((perf.ended || performance.now()) - perf.made) } : {
    ...common,
    drawn: true,
    // Null where the flat look (A2) is drawn by design: a software renderer, and PowerVR's A2 half.
    look_ok: look === 'A2' ? null : perf.lookOk,
    first_cube_ms: round(perf.firstDraw - perf.made),
    first_frame_ms: Math.round(perf.firstFrameMs * 10) / 10,
    frames: perf.frames,
    frames_over_25ms: perf.over,
    longest_frame_ms: round(perf.longest),
    longest_frame_phase: perf.frames > 0 ? perf.longestPhase : null,
    longest_frame_at_ms: perf.frames > 0 ? round(perf.longestAt) : null,
    frames_over_100ms: perf.stalls,
    median_frame_ms: quantile(perf.histogram, perf.frames, 0.5),
    p95_frame_ms: quantile(perf.histogram, perf.frames, 0.95),
  }, now ? { now: true } : undefined);
}
