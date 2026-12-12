'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { invertAlg } from '@/lib/invert-alg';
import { applyTurn, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import type { CubeColour } from '@/lib/smart-cube/holding';
import type { StagePoint } from '@/lib/solve/mode-record';
import { findStageOptimal, peekStageOptimal } from '@/lib/solve/scramble-client';
import type { StageOptimalRequest, StageSolution } from '@/lib/solver/stage-optimal';
import { JoinedColours } from './CubeColourMark';
import { Icon, iconButtonClass, Loader, Panel, PlayIcon, StopIcon } from './ui';
import type { CubeGuide } from './VirtualCube';

/**
 * A cross solve's shortest crosses, one for each colour (stage-optimal.ts),
 * from the scramble worker; null while they are worked out (or with no
 * `start`). `colour` is the cross the solve made (for a solve timed by hand,
 * the one at the bottom as the scramble is held).
 */
export function useOptimalCrosses(start: StagePoint | null, colour: CubeColour): StageSolution[] | null {
  const request = useMemo<StageOptimalRequest | null>(() => (start ? { stage: 'cross', state: start.state, frame: start.frame, colour, ends: true } : null), [start, colour]);
  const [found, setFound] = useState<{ request: StageOptimalRequest; crosses: StageSolution[] } | null>(null);
  const known = request ? peekStageOptimal(request) : undefined;
  useEffect(() => {
    if (!request || known) return;
    let live = true;
    findStageOptimal(request).then(
      (answer) => { if (live) setFound({ request, crosses: answer.solutions }); },
      () => { if (live) setFound({ request, crosses: [] }); },
    );
    return () => { live = false; };
  }, [request, known]);
  if (!request) return null;
  return known?.solutions ?? (found && found.request === request ? found.crosses : null);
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
 * (the cube staying where it is); `pick` puts one on at its start, still;
 * `go` steps the one on, a step to the next or the one before played;
 * `clear` gives the cube back. `owner` is what
 * the steps belong to (a solve's start): another one's are not on. With
 * `rest`, that one is on, at its start, while no other is (a dialog's
 * cube, stepped before any is played).
 */
export function useStepsPlay(owner: unknown, steps: readonly PlaySteps[], rest?: number) {
  const [state, setOn] = useState<{ owner: unknown; index: number; step: number; made?: { from: CubeState; alg: string }; playing: boolean } | null>(null);
  // Another solve's (a record's page gone to the next) is not this one's.
  const own = state && state.owner === owner ? state : null;
  const on = own ?? (rest !== undefined && steps[rest] ? { owner, index: rest, step: 0, playing: false } : null);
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
  // Picked: that one on at its start, stopped (picked again: back to its start).
  const pick = (index: number) => setOn({ owner, index, step: 0, playing: false });
  // Only one played is played on (`rest` alone never plays).
  const played = own ? steps[own.index] : undefined;
  useEffect(() => {
    if (!own?.playing || !played) return;
    const timer = window.setTimeout(() => {
      if (own.step >= played.moves.length) setOn({ ...own, playing: false });
      else setOn({ ...own, step: own.step + 1, made: { from: played.points[own.step].state, alg: played.moves[own.step] } });
    }, own.step === 0 ? PLAY_LEAD_MS : PLAY_MOVE_MS);
    return () => window.clearTimeout(timer);
  }, [own, played]);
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
    pick,
    clear: () => setOn(null),
  };
}

/** One of the shortest crosses played or stepped on the result's cube (useStepsPlay), with its colour. */
export function useCrossPlay(start: StagePoint | null, crosses: readonly StageSolution[] | null) {
  const steps = useMemo(() => (start && crosses ? crosses.map((cross) => rotatedSteps(start, cross.frame, cross)) : []), [start, crosses]);
  const play = useStepsPlay(start, steps);
  return { ...play, colour: play.index !== null && crosses ? crosses[play.index]?.colour ?? null : null };
}

export type CrossPlay = ReturnType<typeof useCrossPlay>;

const CROSS_ICON = <Icon><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" /></Icon>;
const ROW = 'col-span-full grid grid-cols-subgrid items-center';
const MUTED = 'text-zinc-500 dark:text-zinc-400';
const HEAD = `text-[11px] font-medium @sm:text-xs ${MUTED}`;

/** Crosses there are: one for each colour. */
const COLOURS = 6;

/**
 * A heading row in a table of moves (a stage's dialog, Optimal Cross): its
 * name, quiet and small, over the columns before the figures (`span`), then
 * `children` (the figures' column names), a rule under it; `first` sits at
 * the table's top, the others leave room above them. Without `rule`, no
 * line: over a card of rows (a stage's dialog), whose edge is the line.
 */
export function MovesHead({ label, span, first = false, rule = true, children }: { label: string; span: string; first?: boolean; rule?: boolean; children?: ReactNode }) {
  return (
    <div role="row" className={`${ROW} -mx-2 px-2 pb-1 ${rule ? 'border-b border-zinc-200 dark:border-zinc-800' : ''} ${first ? '' : 'pt-2'}`}>
      <span role="columnheader" className={`${span} ${HEAD}`}>{label}</span>
      {children}
    </div>
  );
}

/** A figures' column name in a MovesHead: right-aligned, as quiet as the heading. */
export function MovesHeadCell({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return <span role="columnheader" className={`text-right ${HEAD} ${className}`}>{children}</span>;
}

/**
 * A cross solve's shortest crosses, under its stages (or where they would
 * be), in a panel as they are, one for each of the six colours under one
 * heading, shortest first: each the cross's colour, its moves as the
 * result's cube is held (as it was solved, or as the scramble was held for
 * a solve timed by hand; the rotation that turns the cross to the bottom
 * first, quieter, not counted) and how many, with a play button that plays
 * it on the cube from the scrambled cube. Its rows' room is kept while they
 * are worked out, a loader over it, so nothing moves.
 */
export function OptimalCrossPanel({ crosses, play, onPlay = play.toggle, className = '' }: {
  crosses: readonly StageSolution[] | null;
  play: CrossPlay;
  /** A play button pressed (`play.toggle` unless given). */
  onPlay?: (index: number) => void;
  className?: string;
}) {
  const { t } = useT();
  // While they are worked out, every colour's room.
  const rows = crosses ?? Array.from({ length: COLOURS }, () => undefined);
  return (
    <Panel title={t('solve.optimalCross.section')} info="solve.optimalCross" icon={CROSS_ICON} className={`w-full ${className}`}>
      <div data-ui="OptimalCross" role="table" aria-label={t('solve.optimalCross.section')} aria-busy={!crosses}
        className="@container relative grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-2">
        <div role="rowgroup" className={ROW}>
          <MovesHead label={t('solve.stageOptimal.optimal')} span="col-span-3" first>
            <MovesHeadCell>{t('solve.moves')}</MovesHeadCell>
          </MovesHead>
          <div className={`${ROW} divide-y divide-zinc-200 dark:divide-zinc-800`}>
            {rows.map((cross, i) => (
              <div key={i} role="row" data-ui="OptimalCross.row" className={`${ROW} -mx-2 h-10 px-2 ${cross && play.index === i ? 'bg-white dark:bg-zinc-800/60' : ''}`}>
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
                    <span role="cell">{cross.colour && <JoinedColours colours={[cross.colour]} ui="OptimalCross.colour" />}</span>
                    <span role="cell" data-ui="OptimalCross.moves" translate="no" className="min-w-0 truncate font-mono text-[13px] text-zinc-800 sm:text-sm dark:text-zinc-100">
                      {cross.rotation && <span className={MUTED}>{cross.rotation} </span>}
                      {cross.moves.join(' ')}
                    </span>
                    <span role="cell" className="text-right font-mono text-[13px] font-semibold tabular-nums text-zinc-800 sm:text-sm dark:text-zinc-100">{cross.moves.length}</span>
                  </>
                )}
              </div>
            ))}
          </div>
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
