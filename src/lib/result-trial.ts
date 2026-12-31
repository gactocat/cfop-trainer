// The Android trial build's marks on a result's way to the screen, for its
// log (solve-trial.ts): what a first result waits for on a real phone, the
// page's own work, the GPU's, or a file. It only watches: the cube and the
// result's transition do what they do in every other build.
//
// - The new cube's WebGL context made, its shaders asked for and linked, its
//   first frame begun and drawn: the browser's own functions are
//   listened to from the solve's end until its line is written, then put back.
// - The transition's first animation ready to move, and the page's fonts.
// - Long frames and long tasks: a busy page has them, a waiting GPU none.
// - The files fetched after the last turn.

import { watchFirstFrames } from '@/lib/cube-perf';

/** Of the longest frames, tasks and files so many are told. */
const TOLD = 5;
/** What the browser tells late (a frame's own entry) is waited for this long. */
const LATE_MS = 300;

const MARKS = ['context made', 'shaders asked for', 'shaders linked', 'first cube frame begun', 'first cube frame drawn', 'transition ready', 'fonts ready'] as const;
type Mark = (typeof MARKS)[number];

interface Span { at: number; ms: number; what?: string }
export interface ResultWay {
  marks: Map<Mark, number>;
  contextMs: number;
  programs: number;
  frames: Span[];
  tasks: Span[];
  files: Span[];
}

const longest = (spans: Span[]) => (spans.length === 0 ? 'none' : [...spans].sort((a, b) => b.ms - a.ms).slice(0, TOLD).sort((a, b) => a.at - b.at)
  .map(({ at, ms, what }) => `${Math.round(at)}+${Math.round(ms)}${what ? ` (${what})` : ''}`).join(' ') + (spans.length > TOLD ? ` and ${spans.length - TOLD} more` : ''));

/** The line: each mark's milliseconds after the solve's end, and spans as start+length. */
export function resultWayLine(by: string, way: ResultWay): string {
  const extra: Partial<Record<Mark, string>> = { 'context made': ` in ${Math.round(way.contextMs)}`, 'shaders linked': ` (${way.programs})` };
  const marks = MARKS.map((mark) => `${mark} ${way.marks.has(mark) ? `${Math.round(way.marks.get(mark)!)}${extra[mark] ?? ''}` : 'not seen'}`);
  return `the result’s way, ms after ${by}: ${marks.join(', ')}; long frames ${longest(way.frames)}; long tasks ${longest(way.tasks)}; files ${longest(way.files)}`;
}

interface LongFrame extends PerformanceEntry { styleAndLayoutStart?: number; scripts?: { duration: number }[] }

/** A long frame's parts: its scripts, and from its styles and layout to its end. */
function frameParts({ startTime, duration, styleAndLayoutStart, scripts }: LongFrame) {
  const script = (scripts ?? []).reduce((sum, { duration: ms }) => sum + ms, 0);
  return `scripts ${Math.round(script)}, layout ${styleAndLayoutStart ? Math.round(startTime + duration - styleAndLayoutStart) : 0}`;
}

/** A file's own name: no address, no query. */
const fileName = (url: string) => (/^(blob|data):/.test(url) ? url.slice(0, 4) : url.split(/[?#]/)[0].split('/').filter(Boolean).at(-1)!);

const COMPLETION_STATUS = 0x91b1;
const LINK_STATUS = 0x8b82;

/** Watches from the solve's end, at `from` (performance.now()), until `end`, which gives the line a moment later. */
export function watchResultWay(by: string, from: number, tell: (line: string) => void) {
  const way: ResultWay = { marks: new Map(), contextMs: 0, programs: 0, frames: [], tasks: [], files: [] };
  const mark = (name: Mark, at = performance.now()) => { if (!way.marks.has(name)) way.marks.set(name, at - from); };

  const canvas = HTMLCanvasElement.prototype;
  const { getContext } = canvas;
  const known = new WeakSet<object>();
  canvas.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const began = performance.now();
    const context = Reflect.apply(getContext, this, args) as object | null;
    // Only one made now: a canvas asked again gives the context it has, at once.
    if (context && String(args[0]).startsWith('webgl') && !known.has(context)) {
      known.add(context);
      way.contextMs = Math.max(way.contextMs, performance.now() - began);
      mark('context made');
    }
    return context;
  } as typeof getContext;

  const gl = typeof WebGL2RenderingContext === 'undefined' ? null : WebGL2RenderingContext.prototype;
  const linkProgram = gl?.linkProgram;
  const getProgramParameter = gl?.getProgramParameter;
  const linking = new Set<WebGLProgram>();
  if (gl && linkProgram && getProgramParameter) {
    gl.linkProgram = function (program) {
      mark('shaders asked for');
      way.programs++;
      linking.add(program);
      way.marks.delete('shaders linked');
      linkProgram.call(this, program);
    };
    gl.getProgramParameter = function (program, name) {
      const value: unknown = getProgramParameter.call(this, program, name);
      if ((name === COMPLETION_STATUS || name === LINK_STATUS) && value === true && linking.delete(program) && linking.size === 0) mark('shaders linked');
      return value;
    };
  }

  watchFirstFrames((what) => mark(what === 'begun' ? 'first cube frame begun' : 'first cube frame drawn'));

  const observers: PerformanceObserver[] = [];
  const watch = (type: string, take: (entry: PerformanceEntry) => void) => {
    if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes.includes(type)) return;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.startTime + entry.duration > from) take(entry);
    });
    observer.observe({ type, buffered: true });
    observers.push(observer);
  };
  const span = ({ startTime, duration }: PerformanceEntry, what?: string): Span => ({ at: startTime - from, ms: duration, what });
  watch('long-animation-frame', (entry) => way.frames.push(span(entry, frameParts(entry))));
  watch('longtask', (entry) => way.tasks.push(span(entry)));
  watch('resource', (entry) => { if (entry.startTime > from) way.files.push(span(entry, fileName(entry.name))); });

  let ended = false;
  let told = false;
  const finish = () => {
    if (told) return;
    told = true;
    for (const observer of observers) observer.disconnect();
    tell(resultWayLine(by, way));
  };
  return {
    /** The result is on the page, its transition under way. */
    onPage(frame: HTMLElement) {
      const first = frame.getAnimations({ subtree: true })[0];
      if (first) void first.ready.then(() => mark('transition ready'), () => {});
      void document.fonts.ready.then(() => mark('fonts ready'));
    },
    /** Everything is there, or was waited for long enough; `now`: the next solve has ended. */
    end(now = false) {
      if (!ended) {
        ended = true;
        canvas.getContext = getContext;
        if (gl && linkProgram && getProgramParameter) Object.assign(gl, { linkProgram, getProgramParameter });
        watchFirstFrames(null);
        window.setTimeout(finish, LATE_MS);
      }
      if (now) finish();
    },
  };
}
