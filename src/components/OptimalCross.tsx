'use client';

import { useEffect, useMemo, useState } from 'react';
import { useT } from '@/hooks/useT';
import { invertAlg } from '@/lib/invert-alg';
import { applyTurn, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { turnedDown } from '@/lib/smart-cube/holding';
import type { StagePoint } from '@/lib/solve/mode-record';
import { findOptimalCrosses } from '@/lib/solve/scramble-client';
import type { OptimalCross } from '@/lib/solver/optimal-cross';
import { JoinedColours } from './CubeColourMark';
import { Icon, iconButtonClass, Loader, Panel, PlayIcon, StopIcon } from './ui';
import type { CubeGuide } from './VirtualCube';

/** How many are shown: the room kept for them while they are worked out. */
const SHOWN = 3;

/**
 * The shortest crosses of a cross solve's scramble (optimal-cross.ts), from
 * the scramble worker; null while they are worked out (or with no `start`).
 */
export function useOptimalCrosses(start: StagePoint | null): OptimalCross[] | null {
  const [found, setFound] = useState<{ start: StagePoint; crosses: OptimalCross[] } | null>(null);
  useEffect(() => {
    if (!start) return;
    let live = true;
    findOptimalCrosses(start.state, start.frame).then(
      (crosses) => { if (live) setFound({ start, crosses }); },
      () => { if (live) setFound({ start, crosses: [] }); },
    );
    return () => { live = false; };
  }, [start]);
  return found && found.start === start ? found.crosses : null;
}

/** Moves played on a cube: the cube before them, then after each (one more point than moves). */
export interface PlaySteps {
  points: StagePoint[];
  moves: string[];
}

/** A cross played on the cube: the scrambled cube, then after each move, the first led by its rotation. */
export function rotatedSteps(start: StagePoint, frame: StagePoint['frame'], solution: { rotation: string; moves: readonly string[]; turns: readonly { face: Face; amount: Amount }[] }): PlaySteps {
  const points: StagePoint[] = [start];
  let state: CubeState = start.state;
  for (const turn of solution.turns) {
    state = applyTurn(state, turn.face, turn.amount);
    points.push({ state, frame });
  }
  const moves = solution.moves.map((move, i) => (i === 0 && solution.rotation ? `${solution.rotation} ${move}` : move));
  return { points, moves };
}

/** A sequence played on the cube: a pause on the scrambled cube, then a move each this long (as a stage plays). */
const PLAY_LEAD_MS = 500;
const PLAY_MOVE_MS = 400;

/**
 * One of `steps` played or stepped on a cube, in place of what it shows
 * otherwise: `index` the one on, `guide` the cube while one is on (null
 * otherwise). `toggle` plays one from its start, or stops it while it plays
 * (the cube staying where it is); `go` steps the one on, a step to the next
 * or the one before played; `clear` gives the cube back. `owner` is what
 * the steps belong to (a solve's start): another one's are not on.
 */
export function useStepsPlay(owner: unknown, steps: readonly PlaySteps[]) {
  const [state, setOn] = useState<{ owner: unknown; index: number; step: number; made?: { from: CubeState; alg: string }; playing: boolean } | null>(null);
  // Another solve's (a record's page gone to the next) is not this one's.
  const on = state && state.owner === owner ? state : null;
  const sequence = on ? steps[on.index] : undefined;
  const go = (to: number) => {
    if (!on || !sequence || to < 0 || to > sequence.moves.length || to === on.step) return;
    const alg = to === on.step + 1 ? sequence.moves[on.step] : to === on.step - 1 ? invertAlg(sequence.moves[to]) : null;
    setOn({ ...on, step: to, playing: false, made: alg ? { from: sequence.points[on.step].state, alg } : undefined });
  };
  const toggle = (index: number) => {
    if (on?.index === index && on.playing) setOn({ ...on, playing: false });
    else setOn({ owner, index, step: 0, playing: true });
  };
  useEffect(() => {
    if (!on?.playing || !sequence) return;
    const timer = window.setTimeout(() => {
      if (on.step >= sequence.moves.length) setOn({ ...on, playing: false });
      else setOn({ ...on, step: on.step + 1, made: { from: sequence.points[on.step].state, alg: sequence.moves[on.step] } });
    }, on.step === 0 ? PLAY_LEAD_MS : PLAY_MOVE_MS);
    return () => window.clearTimeout(timer);
  }, [on, sequence]);
  const point = on && sequence ? sequence.points[on.step] : null;
  const guide: CubeGuide | null = point && on ? { state: point.state, move: { frame: point.frame, alg: '' }, made: on.made } : null;
  return {
    index: on?.index ?? null,
    playing: on?.playing ? on.index : null,
    step: on?.step ?? 0,
    last: sequence?.moves.length ?? 0,
    guide,
    go,
    toggle,
    clear: () => setOn(null),
  };
}

/** One of the shortest crosses played or stepped on the result's cube (useStepsPlay), with its colour. */
export function useCrossPlay(start: StagePoint | null, crosses: readonly OptimalCross[] | null) {
  const steps = useMemo(() => (start && crosses ? crosses.map((cross) => rotatedSteps(start, turnedDown(start.frame, cross.colour).frame, cross)) : []), [start, crosses]);
  const play = useStepsPlay(start, steps);
  return { ...play, colour: play.index !== null && crosses ? crosses[play.index]?.colour ?? null : null };
}

export type CrossPlay = ReturnType<typeof useCrossPlay>;

const CROSS_ICON = <Icon><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" /></Icon>;
const ROW = 'col-span-full grid grid-cols-subgrid items-center';
const MUTED = 'text-zinc-500 dark:text-zinc-400';

/**
 * A cross solve's shortest crosses, under its stages (or where they would
 * be), in a panel as they are: each the cross's colour (as the stages give
 * it), its moves as the result's cube is held (as it was solved, or as the
 * scramble was held for a solve timed by hand; the rotation that turns the
 * cross to the bottom first, quieter, not counted) and how many, with a
 * play button that plays it on the cube from the scrambled cube. Its rows'
 * room is kept while they are worked out, a loader in it, so nothing moves.
 */
export function OptimalCrossPanel({ crosses, play, onPlay = play.toggle, className = '' }: {
  crosses: readonly OptimalCross[] | null;
  play: CrossPlay;
  /** A play button pressed (`play.toggle` unless given). */
  onPlay?: (index: number) => void;
  className?: string;
}) {
  const { t } = useT();
  const rows = crosses ?? [];
  return (
    <Panel title={t('solve.optimalCross.section')} info="solve.optimalCross" icon={CROSS_ICON} className={`w-full ${className}`}>
      <div data-ui="OptimalCross" role="table" aria-label={t('solve.optimalCross.section')} aria-busy={!crosses}
        className="relative grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-2">
        <div role="row" className={`${ROW} -mx-2 border-b border-zinc-200 px-2 pb-1 dark:border-zinc-800`}>
          <span role="columnheader" className="col-span-3"><span className="sr-only">{t('solve.optimalCross.section')}</span></span>
          <span role="columnheader" className={`text-right text-[11px] font-medium @sm:text-xs ${MUTED}`}>{t('solve.moves')}</span>
        </div>
        <div role="rowgroup" className={`${ROW} divide-y divide-zinc-200 dark:divide-zinc-800`}>
          {Array.from({ length: SHOWN }, (_, i) => {
            const cross = rows[i];
            const marked = cross && play.index === i;
            return (
              <div key={i} role="row" className={`${ROW} -mx-2 h-10 px-2 ${marked ? 'bg-white dark:bg-zinc-800/60' : ''}`}>
                {cross && (
                  <>
                    <span role="cell" className="flex">
                      <button type="button" data-ui="OptimalCross.play" onClick={() => onPlay(i)} aria-pressed={play.playing === i}
                        aria-label={t(play.playing === i ? 'solve.stage.stop' : 'solve.optimalCross.play')}
                        title={t(play.playing === i ? 'solve.stage.stop' : 'solve.optimalCross.play')}
                        className={`${iconButtonClass('ghostAccent', false, 'sm')} -ml-1.5`}>
                        {play.playing === i ? <StopIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                      </button>
                    </span>
                    <span role="cell"><JoinedColours colours={[cross.colour]} ui="OptimalCross.colour" /></span>
                    <span role="cell" data-ui="OptimalCross.moves" className="min-w-0 truncate font-mono text-[13px] text-zinc-800 sm:text-sm dark:text-zinc-100">
                      {cross.rotation && <span className={MUTED}>{cross.rotation} </span>}
                      {cross.moves.join(' ')}
                    </span>
                    <span role="cell" className="text-right font-mono text-[13px] font-semibold tabular-nums text-zinc-800 sm:text-sm dark:text-zinc-100">{cross.moves.length}</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
        {!crosses && (
          <div className="absolute inset-x-0 bottom-0 top-6 flex items-center justify-center">
            <Loader delayed />
          </div>
        )}
      </div>
    </Panel>
  );
}
