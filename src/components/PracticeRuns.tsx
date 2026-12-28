'use client';

// A timed practice attempt's timeline (lib/practice-runs.ts): the moves
// split at their pauses into runs on a band in proportion to time, as a
// solve's line (lit up to where the replay is, its knob there), the pace
// (TPS) as a faint area over it with a round pace or two marked, each run's moves written over its block
// and each pause's time in its gap when there is room. The run's moves are
// buttons: a press goes to that move, the one the cube is at is lit, a
// move not in the algorithm is amber. A press or a drag anywhere else goes
// to the time under the pointer, as on a solve's line (useReplaySeek).
//
// The words stay on one row over the band: shifted along it as little as
// they can be while each still covers its block, else written a little
// smaller and closer; only when even that does not fit do every other
// run's words go under the band, a thin line from their block to them.

import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useSeekGesture } from '@/hooks/useReplaySeek';
import { useT } from '@/hooks/useT';
import { formatStageTime } from '@/lib/solve/solve-stats';
import { movesInRuns, paceLine, placeRuns, RUN_TEXTS, runScale, smoothPath, type PlacedRun, type Run, type RunScale, type RunText } from '@/lib/practice-runs';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { timelineSlider } from './CubeSteps';
import { moveTone, PRACTICE_COLOUR, useLineProgress, type Player } from './PracticeResult';

/** Rows, px: the runs' moves, the pace's area, the band, the moves dropped under it. */
const WORDS_TOP = 2;
const WORDS_HEIGHT = 16;
const AREA_TOP = 22;
const BAND_TOP = 60;
const BELOW_TOP = 72;

interface Fit {
  width: number;
  text: RunText;
  /** Null: too long for the line, the runs as one wrapped paragraph. */
  placed: PlacedRun[] | null;
  /** The pauses' times, all in one size. */
  gaps: { label: string; centre: number; fits: boolean }[];
  gapSize: number;
}

/** The least size of the words here, px: where text-note's does not fit, the moves and the pauses' times go down to it. */
const LEAST = RUN_TEXTS[RUN_TEXTS.length - 1].size;

/** The runs and the pauses' times placed for the line's width, in the page's mono font and at most text-note's size, again when the width changes (before the first paint). */
function useFit(box: RefObject<HTMLElement | null>, probe: RefObject<HTMLElement | null>, runs: readonly Run[], scale: RunScale, text: (run: Run) => string, moves: Player['replay']['moves']): Fit | null {
  const [fit, setFit] = useState<Fit | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    const sample = probe.current;
    const context = document.createElement('canvas').getContext('2d');
    if (!element || !sample || !context) return;
    let gone = false;
    const place = () => {
      if (gone) return;
      const style = getComputedStyle(sample);
      const family = style.fontFamily;
      const note = parseFloat(style.getPropertyValue('font-size'));
      const width = element.clientWidth;
      const measure = (run: Run, t: RunText) => {
        context.font = `${t.size}px ${family}`;
        const words = text(run);
        const spaces = run.to - run.from;
        return Math.ceil(context.measureText(words).width + spaces * t.spacing * t.size);
      };
      const { text: chosen, placed } = placeRuns(runs, width, scale, measure, RUN_TEXTS.filter(({ size }) => size <= note));
      const gaps = runs.slice(1).map((run, k) => {
        const label = formatStageTime(moves[run.from].dt);
        const from = scale.share(runs[k].end) * width;
        const to = scale.share(run.start) * width;
        return { label, centre: (from + to) / 2, room: to - from };
      });
      const fits = (gap: (typeof gaps)[number], size: number) => {
        context.font = `${size}px ${family}`;
        return Math.ceil(context.measureText(gap.label).width) + 6 <= gap.room;
      };
      // As large as leaves out no time that a smaller size would have room for.
      let gapSize = note;
      while (gapSize > LEAST && gaps.some((gap) => fits(gap, LEAST) && !fits(gap, gapSize))) gapSize--;
      setFit({ width, text: chosen, placed, gaps: gaps.map((gap) => ({ ...gap, fits: fits(gap, gapSize) })), gapSize });
    };
    const observer = new ResizeObserver(place);
    observer.observe(element);
    void document.fonts.ready.then(place);
    return () => {
      gone = true;
      observer.disconnect();
    };
  }, [box, probe, runs, scale, text, moves]);
  return fit;
}

/** The band (as a solve's line): a block a run in the practice's colour, lit up to where the replay is, the solve's knob there. */
function Band({ player, practice, scale, runs }: { player: Player; practice: TrainerPractice; scale: RunScale; runs: readonly Run[] }) {
  const colour = PRACTICE_COLOUR[practice];
  const { t } = useT();
  const { share, ms, ease, at, end, knob } = useLineProgress(player);
  const layer = (lit: boolean) => (
    <span aria-hidden className={`absolute inset-x-0 h-1.5 ${lit ? '' : 'opacity-25 dark:opacity-40'}`}
      style={{ top: BAND_TOP, ...(lit ? { clipPath: `inset(0 ${(1 - share) * 100}% 0 0)`, transition: `clip-path ${ms}ms ${ease}` } : {}) }}>
      {runs.map((run) => (
        <span key={run.from} className="absolute inset-y-0 rounded-full"
          style={{ left: `${scale.share(run.start) * 100}%`, width: `max(3px, calc(${(scale.share(run.end) - scale.share(run.start)) * 100}% - 1px))`, backgroundColor: colour }} />
      ))}
    </span>
  );
  return (
    <>
      {layer(false)}
      {layer(true)}
      {/* The keyboard's and a screen reader's slider; presses are the whole timeline's, whose moves are buttons. */}
      <span {...timelineSlider({ label: t('solve.steps.timeline'), at, from: scale.start, to: end, step: player.step, last: player.last, go: player.go })}
        className="absolute -inset-x-1 h-4 rounded-control focus-visible:outline-2 focus-visible:outline-emerald-600" style={{ top: BAND_TOP - 5 }} />
      <span aria-hidden data-ui="PracticeResult.knob" className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-600 bg-white shadow-sm dark:bg-zinc-900"
        style={{ top: BAND_TOP + 3, left: `${share * 100}%`, opacity: knob ? 1 : 0, transition: `left ${ms}ms ${ease}, opacity 200ms` }} />
    </>
  );
}

/**
 * The pace as a faint area between the words and the band: gray, the part
 * played in the clock's colour over it, a thin line on top; behind it a
 * dotted guide at a round pace or two, each named at the right under its
 * line (the highest with its unit, TPS).
 */
function PaceArea({ player, scale, width }: { player: Player; scale: RunScale; width: number }) {
  const { replay } = player;
  const height = BAND_TOP - 6 - AREA_TOP;
  const { line, ticks } = useMemo(() => {
    const pace = paceLine(replay.moves, scale, width, height);
    return { line: smoothPath(pace.points, 0, height), ticks: pace.ticks };
  }, [replay, scale, width, height]);
  const { share, ms, ease } = useLineProgress(player);
  const area = `${line} L${width},${height} L0,${height} Z`;
  const svg = (lit: boolean) => (
    <svg aria-hidden width={width} height={height} className="absolute inset-0 overflow-visible">
      <path d={area} className={lit ? 'fill-zinc-900/[0.06] dark:fill-zinc-50/[0.08]' : 'fill-zinc-500/[0.08] dark:fill-zinc-400/[0.09]'} />
      <path d={line} fill="none" strokeWidth={1} className={lit ? 'stroke-zinc-900/30 dark:stroke-zinc-50/35' : 'stroke-zinc-400/40 dark:stroke-zinc-500/45'} />
    </svg>
  );
  return (
    <span aria-hidden className="pointer-events-none absolute left-0" style={{ top: AREA_TOP, width, height }}>
      <svg aria-hidden width={width} height={height} className="absolute inset-0 overflow-visible">
        {ticks.map((tick) => (
          <line key={tick.tps} x1={0} x2={width} y1={tick.y} y2={tick.y} strokeWidth={1} strokeDasharray="2 3" className="stroke-zinc-400/50 dark:stroke-zinc-500/50" />
        ))}
      </svg>
      {svg(false)}
      <span className="absolute inset-0" style={{ clipPath: `inset(0 ${(1 - share) * 100}% 0 0)`, transition: `clip-path ${ms}ms ${ease}` }}>{svg(true)}</span>
      {ticks.map((tick, k) => (
        <span key={tick.tps} className="absolute right-0 font-mono text-note leading-3 whitespace-nowrap tabular-nums text-faint" style={{ top: tick.y + 1.5 }}>
          {k === ticks.length - 1 ? `${tick.tps} TPS` : tick.tps}
        </span>
      ))}
    </span>
  );
}

/** A run's moves as buttons, in the size the line chose. */
function RunMoves({ player, run }: { player: Player; run: Run }) {
  const { replay } = player;
  return replay.moves.slice(run.from, run.to + 1).map((m, k) => {
    const i = run.from + k;
    return (
      <span key={i}>
        {k > 0 && ' '}
        <button type="button" title={`${m.move} · ${formatStageTime(m.dt)}`} onClick={() => player.go(i + 1)}
          className={`press-dim transition-colors ${moveTone(player, i)}`}>{m.move}</button>
      </span>
    );
  });
}

export function PracticeRuns({ player, practice }: { player: Player; practice: TrainerPractice }) {
  const { replay } = player;
  const scale = useMemo(() => runScale(replay.moves), [replay]);
  const runs = useMemo(() => movesInRuns(replay.moves, scale), [replay, scale]);
  const text = useMemo(() => (run: Run) => replay.moves.slice(run.from, run.to + 1).map((m) => m.move).join(' '), [replay]);
  const box = useRef<HTMLDivElement | null>(null);
  const probe = useRef<HTMLSpanElement | null>(null);
  const fit = useFit(box, probe, runs, scale, text, replay.moves);
  const below = fit?.placed?.some((p) => p.below) ?? false;
  const words = fit ? { fontSize: fit.text.size, wordSpacing: `${fit.text.spacing}em` } : undefined;
  useSeekGesture(box, player.seek);
  return (
    <div data-ui="PracticeResult.timeline" className="w-full wide:max-w-md select-none">
      {/* Too long for the line however written: the runs as a paragraph over it, a wider gap between two. */}
      {fit && !fit.placed && (
        <p className="mb-pair font-mono leading-5 text-faint" style={words}>
          {runs.map((run, k) => <span key={run.from} className={k > 0 ? 'ml-part' : ''}><RunMoves player={player} run={run} /></span>)}
        </p>
      )}
      <div ref={box} className="relative w-full cursor-pointer touch-pan-y"
        style={{ height: below ? BELOW_TOP + WORDS_HEIGHT + 2 : BAND_TOP + 14, marginTop: fit && !fit.placed ? -AREA_TOP + 4 : 0 }}>
        <span ref={probe} aria-hidden className="invisible absolute font-mono text-note" />
        {fit && <PaceArea player={player} scale={scale} width={fit.width} />}
        <Band player={player} practice={practice} scale={scale} runs={runs} />
        {fit?.gaps.map((gap, k) => gap.fits && (
          <span key={k} aria-hidden className="absolute -translate-x-1/2 font-mono leading-3 whitespace-nowrap tabular-nums text-faint"
            style={{ fontSize: fit.gapSize, left: gap.centre, top: BAND_TOP - 3 }}>
            {gap.label}
          </span>
        ))}
        {fit?.placed?.map((run) => {
          const from = scale.share(run.start) * fit.width;
          const to = scale.share(run.end) * fit.width;
          // Under the band: a thin line from its block to its words, where the two meet.
          const x = (Math.max(from, run.left) + Math.min(to, run.left + run.width)) / 2;
          return (
            <span key={run.from}>
              {run.below && <span aria-hidden className="absolute w-px bg-zinc-300 dark:bg-zinc-600" style={{ left: x, top: BAND_TOP + 7, height: BELOW_TOP - BAND_TOP - 6 }} />}
              <span className="absolute font-mono whitespace-nowrap" style={{ ...words, lineHeight: `${WORDS_HEIGHT}px`, left: run.left, top: run.below ? BELOW_TOP + 1 : WORDS_TOP }}>
                <RunMoves player={player} run={run} />
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
