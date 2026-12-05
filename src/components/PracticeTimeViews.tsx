'use client';

// Prototype (practice-timeline-time): two more ways to show where an
// attempt's time went, picked with ?pv= (b1, the bars over a2's stretches,
// is a2's Timeline with `bars`):
//
// - b2: the attempt's time as a band in the solve's look (a block a move,
//   where it was made, a pause a gap in it), and under it a2's even row of
//   notation, a thin line from each move to its block.
// - b3: the moves split at their pauses into runs, the band in proportion
//   to time, each run's moves written over (or under) its block and the
//   pause between two runs written in its gap when there is room.
//
// Only for a smart cube's timed moves; without one, a2's even row and its note.

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import type { PracticeReplay } from '@/lib/practice-replay';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { formatStageTime } from '@/lib/solve/solve-stats';
import { MIN_GAP, moveTone, NOTATION_ROOM, PLAY_LEAD_MS, PRACTICE_COLOUR, rowsOf, type Player } from './PracticeResult';

export type TimeViewName = 'b1' | 'b2' | 'b3';

const subscribeNone = () => () => {};
const readView = (): TimeViewName | null => {
  const value = new URLSearchParams(window.location.search).get('pv');
  return value === 'b1' || value === 'b2' || value === 'b3' ? value : null;
};

/** The prototype picked in the address (?pv=b1|b2|b3), none on the server. */
export function useTimeView(): TimeViewName | null {
  return useSyncExternalStore(subscribeNone, readView, () => null);
}

/** b2 or b3 for a timed attempt, else `fallback` (a2's row, b1's bars). */
export function TimeView({ player, practice, fallback }: { player: Player; practice: TrainerPractice; fallback: ReactNode }) {
  const view = useTimeView();
  if (!player.replay.timed) return fallback;
  if (view === 'b2') return <BandAndRow player={player} practice={practice} />;
  if (view === 'b3') return <Runs player={player} practice={practice} />;
  return fallback;
}

// --- Shared: the band's scale, its progress, measuring

/** The usual time a move takes (the median), ms. */
function usualOf(replay: PracticeReplay): number {
  const sorted = replay.moves.slice(1).map((m) => m.dt).sort((a, b) => a - b);
  return Math.max(40, sorted.length ? sorted[Math.floor(sorted.length / 2)] : 100);
}

/**
 * The band's scale: a move is a block ending where it was made, as long as
 * the usual move at most, so a pause before it is a gap. The first move's
 * block starts a usual move before 0.
 */
function scaleOf(replay: PracticeReplay) {
  const usual = usualOf(replay);
  const start = -usual;
  const end = replay.moves[replay.moves.length - 1].t;
  const span = Math.max(1, end - start);
  const blocks = replay.moves.map((m, i) => ({ from: m.t - (i === 0 ? usual : Math.min(m.dt, usual)), to: m.t }));
  return { usual, start, span, blocks, share: (ms: number) => (ms - start) / span };
}
type Scale = ReturnType<typeof scaleOf>;

/** How far the band is lit, and how long to take getting there (on to the next move while it plays). */
function progressOf(player: Player, scale: Scale) {
  const { replay, step, last, live, speed } = player;
  const at = (s: number) => (s === 0 ? scale.start : replay.moves[s - 1].t);
  if (!live || step >= last) return { share: scale.share(at(step)), ms: 150, ease: 'ease-out' };
  const ms = step === 0 ? PLAY_LEAD_MS : (replay.moves[step].t - replay.moves[step - 1].t) / speed;
  return { share: scale.share(replay.moves[step].t), ms, ease: 'linear' };
}

/** The move nearest a press on the band (its block's middle), as the step after it. */
function stepAt(x: number, width: number, scale: Scale): number {
  if (x < 4) return 0;
  const ms = scale.start + (x / Math.max(1, width)) * scale.span;
  let best = 0;
  scale.blocks.forEach((b, i) => {
    if (Math.abs((b.from + b.to) / 2 - ms) < Math.abs((scale.blocks[best].from + scale.blocks[best].to) / 2 - ms)) best = i;
  });
  return best + 1;
}

const canvas = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');

/** A box's width and text measured in a probe's font, again when the width changes (before the first paint). */
function useMeasured<T>(box: RefObject<HTMLElement | null>, probe: RefObject<HTMLElement | null>, compute: (width: number, measure: (text: string) => number) => T, deps: readonly unknown[]): T | null {
  const [value, setValue] = useState<T | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    const sample = probe.current;
    if (!element || !sample || !canvas) return;
    let gone = false;
    const place = () => {
      if (gone) return;
      canvas.font = getComputedStyle(sample).font;
      setValue(compute(element.clientWidth, (text) => Math.ceil(canvas.measureText(text).width)));
    };
    const observer = new ResizeObserver(place);
    observer.observe(element);
    void document.fonts.ready.then(place);
    return () => {
      gone = true;
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

/** The band (as a solve's line): blocks in the practice's colour, lit up to where the replay is, the solve's knob there. */
function Band({ player, practice, scale, blocks, top }: {
  player: Player; practice: TrainerPractice; scale: Scale;
  blocks: readonly { from: number; to: number; extra: boolean }[]; top: number;
}) {
  const colour = PRACTICE_COLOUR[practice];
  const { share, ms, ease } = progressOf(player, scale);
  const shown = player.touched || player.live;
  const layer = (lit: boolean) => (
    <span aria-hidden className={`absolute inset-x-0 h-1.5 ${lit ? '' : 'opacity-25 dark:opacity-40'}`}
      style={{ top, ...(lit ? { clipPath: `inset(0 ${(1 - share) * 100}% 0 0)`, transition: `clip-path ${ms}ms ${ease}` } : {}) }}>
      {blocks.map((b, i) => (
        <span key={i} className="absolute inset-y-0 rounded-full"
          style={{ left: `${scale.share(b.from) * 100}%`, width: `max(3px, calc(${(scale.share(b.to) - scale.share(b.from)) * 100}% - 1px))`, backgroundColor: b.extra ? '#f59e0b' : colour }} />
      ))}
    </span>
  );
  return (
    <>
      {layer(false)}
      {layer(true)}
      <span aria-hidden className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-600 bg-white shadow-sm dark:bg-zinc-900"
        style={{ top: top + 3, left: `${share * 100}%`, opacity: shown && player.step > 0 ? 1 : 0, transition: `left ${ms}ms ${ease}, opacity 200ms` }} />
    </>
  );
}

// --- b2: the band, and the even row of notation under it

/** The room between the band and the notation, where the lines run, px. */
const LINK_HEIGHT = 18;
const BAND_TOP = 6;

function BandAndRow({ player, practice }: { player: Player; practice: TrainerPractice }) {
  const { replay } = player;
  const n = replay.moves.length;
  const scale = useMemo(() => scaleOf(replay), [replay]);
  const blocks = useMemo(() => scale.blocks.map((b, i) => ({ ...b, extra: replay.moves[i].extra })), [scale, replay]);
  const box = useRef<HTMLDivElement | null>(null);
  const probe = useRef<HTMLSpanElement | null>(null);
  const fit = useMeasured(box, probe, (width, measure) => {
    const need = Math.max(...replay.moves.map((m) => measure(m.move))) + NOTATION_ROOM;
    return { width, per: rowsOf(n, width, need, replay.moves.map(() => MIN_GAP)).per };
  }, [replay, n]);
  const width = fit?.width ?? 0;
  const per = fit?.per ?? n;
  const oneRow = per >= n;
  // Each stretch's middle in the row of notation (one row: even stretches, MIN_GAP apart).
  const stretch = (width - (n - 1) * MIN_GAP) / n;
  const middle = (i: number) => i * (stretch + MIN_GAP) + stretch / 2;
  const rows: number[][] = [];
  for (let from = 0; from < n; from += per) rows.push(Array.from({ length: Math.min(per, n - from) }, (_, k) => from + k));
  const top = oneRow ? BAND_TOP + 6 + LINK_HEIGHT : BAND_TOP + 6 + 6;
  return (
    <div data-ui="PracticeResult.timeline" ref={box} className="relative w-full max-w-md select-none">
      <span ref={probe} aria-hidden className="invisible absolute font-mono text-xs sm:text-[13px]" />
      {/* The band: a press goes to the move nearest it. */}
      <div className="relative w-full cursor-pointer" style={{ height: top }}
        onClick={(event) => player.go(stepAt(event.clientX - event.currentTarget.getBoundingClientRect().left, event.currentTarget.clientWidth, scale))}>
        <Band player={player} practice={practice} scale={scale} blocks={blocks} top={BAND_TOP} />
        {oneRow && width > 0 && (
          <svg aria-hidden className="pointer-events-none absolute inset-x-0" style={{ top: BAND_TOP + 9, height: LINK_HEIGHT }} width={width} height={LINK_HEIGHT}>
            {replay.moves.map((m, i) => {
              const b = scale.blocks[i];
              const x = ((scale.share(b.from) + scale.share(b.to)) / 2) * width;
              const current = i === player.current;
              return (
                <line key={i} x1={x} y1={0.5} x2={middle(i)} y2={LINK_HEIGHT - 1} strokeWidth={current ? 1.5 : 1}
                  className={`transition-colors ${current ? (m.extra ? 'stroke-amber-500' : 'stroke-zinc-900 dark:stroke-zinc-50') : 'stroke-zinc-200 dark:stroke-zinc-700'}`} />
              );
            })}
          </svg>
        )}
      </div>
      {rows.map((row, r) => (
        <div key={r} className="flex">
          {row.map((i, k) => (
            <button key={i} type="button" onClick={() => player.go(i + 1)} title={`${replay.moves[i].move} · ${formatStageTime(replay.moves[i].dt)}`}
              className="flex min-w-0 flex-1 justify-center pt-0.5 pb-2" style={{ marginLeft: k === 0 ? 0 : MIN_GAP }}>
              <span className={`font-mono text-xs leading-4 whitespace-nowrap transition-colors sm:text-[13px] ${moveTone(player, i)}`}>{replay.moves[i].move}</span>
            </button>
          ))}
          {Array.from({ length: per - row.length }, (_, k) => <span key={`rest-${k}`} aria-hidden className="ml-0.5 flex-1" />)}
        </div>
      ))}
    </div>
  );
}

// --- b3: runs of moves between pauses

/** A pause splits the moves when the time before a move is over twice the usual and 0.15 s over it. */
const runBreak = (dt: number, usual: number) => dt >= Math.max(usual * 2, usual + 150);

interface Run { from: number; to: number; start: number; end: number }

function runsOf(replay: PracticeReplay, scale: Scale): Run[] {
  const runs: Run[] = [];
  replay.moves.forEach((m, i) => {
    if (i === 0 || runBreak(m.dt, scale.usual)) runs.push({ from: i, to: i, start: scale.blocks[i].from, end: m.t });
    else Object.assign(runs[runs.length - 1], { to: i, end: m.t });
  });
  return runs;
}

/** A run's moves: a little smaller than a2's notation, so more of them fit their block. */
const RUN_TEXT = 'font-mono text-[11px] leading-4 whitespace-nowrap sm:text-xs';
/** The least room between two runs' words, px. */
const WORD_GAP = 8;
/** Rows: the runs' moves over the band, the band, the runs' moves that did not fit over it. */
const ABOVE_TOP = 2;
const RUN_BAND_TOP = 24;
const BELOW_TOP = 36;

interface PlacedRun extends Run { left: number; width: number; below: boolean }

/**
 * Each run's moves centred over its block, kept inside the line: over the
 * band while they do not touch the run's before them there, else under it,
 * else moved on past the one before (rare: many short runs close together).
 */
function placeRuns(runs: readonly Run[], width: number, scale: Scale, measure: (text: string) => number, text: (run: Run) => string): PlacedRun[] {
  let aboveEnd = -Infinity;
  let belowEnd = -Infinity;
  return runs.map((run) => {
    const w = measure(text(run));
    const centre = ((scale.share(run.start) + scale.share(run.end)) / 2) * width;
    const left = Math.max(0, Math.min(width - w, centre - w / 2));
    let placed: PlacedRun;
    if (left >= aboveEnd + WORD_GAP) placed = { ...run, left, width: w, below: false };
    else if (left >= belowEnd + WORD_GAP) placed = { ...run, left, width: w, below: true };
    else {
      const below = belowEnd < aboveEnd;
      placed = { ...run, left: Math.min(width - w, (below ? belowEnd : aboveEnd) + WORD_GAP), width: w, below };
    }
    if (placed.below) belowEnd = placed.left + w;
    else aboveEnd = placed.left + w;
    return placed;
  });
}

function Runs({ player, practice }: { player: Player; practice: TrainerPractice }) {
  const { replay } = player;
  const scale = useMemo(() => scaleOf(replay), [replay]);
  const runs = useMemo(() => runsOf(replay, scale), [replay, scale]);
  const blocks = useMemo(() => runs.map((r) => ({ from: r.start, to: r.end, extra: false })), [runs]);
  const text = (run: Run) => replay.moves.slice(run.from, run.to + 1).map((m) => m.move).join(' ');
  const box = useRef<HTMLDivElement | null>(null);
  const probe = useRef<HTMLSpanElement | null>(null);
  const timeProbe = useRef<HTMLSpanElement | null>(null);
  const fit = useMeasured(box, probe, (width, measure) => {
    const placed = placeRuns(runs, width, scale, measure, text);
    // The pauses' times, measured in their own (smaller) font.
    if (canvas && timeProbe.current) canvas.font = getComputedStyle(timeProbe.current).font;
    const gaps = runs.slice(1).map((run, k) => {
      const label = formatStageTime(replay.moves[run.from].dt);
      const from = scale.share(runs[k].end) * width;
      const to = scale.share(run.start) * width;
      return { label, centre: (from + to) / 2, fits: canvas ? Math.ceil(canvas.measureText(label).width) + 6 <= to - from : false };
    });
    return { width, placed, gaps };
  }, [runs, scale, replay]);
  const below = fit?.placed.some((p) => p.below) ?? false;
  return (
    <div data-ui="PracticeResult.timeline" ref={box} className="relative w-full max-w-md cursor-pointer select-none"
      style={{ height: below ? BELOW_TOP + 18 : RUN_BAND_TOP + 14 }}
      onClick={(event) => player.go(stepAt(event.clientX - event.currentTarget.getBoundingClientRect().left, event.currentTarget.clientWidth, scale))}>
      <span ref={probe} aria-hidden className={`invisible absolute ${RUN_TEXT}`} />
      <span ref={timeProbe} aria-hidden className="invisible absolute font-mono text-[10px]" />
      <Band player={player} practice={practice} scale={scale} blocks={blocks} top={RUN_BAND_TOP} />
      {fit?.gaps.map((gap, k) => gap.fits && (
        <span key={k} aria-hidden className="absolute -translate-x-1/2 font-mono text-[10px] leading-3 whitespace-nowrap tabular-nums text-zinc-500 dark:text-zinc-400"
          style={{ left: gap.centre, top: RUN_BAND_TOP - 3 }}>
          {gap.label}
        </span>
      ))}
      {fit?.placed.map((run) => (
        <span key={run.from} className={`absolute ${RUN_TEXT}`}
          style={{ left: run.left, top: run.below ? BELOW_TOP : ABOVE_TOP + 2 }}>
          {replay.moves.slice(run.from, run.to + 1).map((m, k) => {
            const i = run.from + k;
            return (
              <span key={i}>
                {k > 0 && ' '}
                <button type="button" title={`${m.move} · ${formatStageTime(m.dt)}`} onClick={(event) => { event.stopPropagation(); player.go(i + 1); }}
                  className={`transition-colors ${moveTone(player, i)}`}>{m.move}</button>
              </span>
            );
          })}
        </span>
      ))}
    </div>
  );
}
