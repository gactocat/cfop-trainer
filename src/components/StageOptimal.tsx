'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import type { SolveStage } from '@/lib/solve/cfop-split';
import type { SolveReplay } from '@/lib/solve/mode-record';
import { findStageOptimal, peekStageOptimal } from '@/lib/solve/scramble-client';
import type { StageOptimal, StageOptimalRequest } from '@/lib/solver/stage-optimal';
import type { CubeColour } from '@/lib/smart-cube/holding';
import { AppModal } from './AppModal';
import { JoinedColours } from './CubeColourMark';
import { rotatedSteps, useStepsPlay, type PlaySteps } from './OptimalCross';
import { STAGE_LABEL, StageMark } from './SolveStages';
import { Icon, iconButtonClass, Loader, PlayIcon, StopIcon } from './ui';
import { VirtualCube } from './VirtualCube';

/** A stage's shortest moves, from the scramble worker (once per request); null while they are worked out. */
function useStageOptimal(request: StageOptimalRequest): StageOptimal | null {
  const [found, setFound] = useState<{ request: StageOptimalRequest; answer: StageOptimal } | null>(null);
  const known = peekStageOptimal(request);
  useEffect(() => {
    if (known) return;
    let live = true;
    findStageOptimal(request).then(
      (answer) => { if (live) setFound({ request, answer }); },
      () => { if (live) setFound({ request, answer: { solutions: [], fewest: 0 } }); },
    );
    return () => { live = false; };
  }, [request, known]);
  return known ?? (found && found.request === request ? found.answer : null);
}

/** The shortest shown (stage-optimal.ts's STAGE_OPTIMAL_SHOWN; not imported, which would bring the solver into the page). */
const SHOWN = 3;
const ROW = 'col-span-full grid grid-cols-subgrid items-center';
const HEAD = 'text-[11px] font-medium @sm:text-xs text-zinc-500 dark:text-zinc-400';
const MOVES = 'min-w-0 font-mono text-[13px] text-zinc-800 sm:text-sm dark:text-zinc-100';
const COUNT = 'text-right font-mono text-[13px] font-semibold tabular-nums text-zinc-800 sm:text-sm dark:text-zinc-100';
const MUTED = 'text-zinc-500 dark:text-zinc-400';
const CHECK = <Icon className="size-4 text-[#43bd89]"><path d="M20 6 9 17l-5-5" /></Icon>;

/** How many fewer than `yours`: "−3", "±0" (never more: these are the fewest). */
const fewer = (moves: number, yours: number) => (yours > moves ? `−${yours - moves}` : '±0');

/**
 * A solve's stage done in the fewest moves, in a dialog from its row in the
 * stages (the cross, each F2L pair): its name and colours at the top, the
 * cube as the stage began held as the replay holds it, then the stage's own
 * moves and how many, and the shortest (stage-optimal.ts) each with how many
 * and how many fewer than the stage's, a check by the stage's own when they
 * were already the fewest. Each has a play that plays it on the cube from
 * where the stage began. The rows' room is kept while they are worked out,
 * a loader in it, so nothing moves when they come.
 */
export function StageOptimalDialog({ stage, request, replay, colours, onClose }: {
  stage: SolveStage;
  request: StageOptimalRequest;
  replay: SolveReplay;
  /** The stage's colours, as its row shows them. */
  colours?: readonly CubeColour[];
  onClose: () => void;
}) {
  const { t } = useT();
  const optimal = useStageOptimal(request);
  const span = replay.stages.find((s) => s.stage === stage)!;
  const start = replay.points[span.from];
  const yours = useMemo<PlaySteps>(() => ({
    points: replay.points.slice(span.from, span.to + 1),
    moves: replay.moves.slice(span.from, span.to).map((m) => m.move),
  }), [replay, span]);
  const count = yours.moves.length;
  const solutions = useMemo(() => optimal?.solutions ?? [], [optimal]);
  const steps = useMemo(() => [yours, ...solutions.map((s) => rotatedSteps(start, s.frame, s))], [yours, solutions, start]);
  const play = useStepsPlay(request, steps);
  const shortest = !!optimal && optimal.solutions.length > 0 && count <= optimal.fewest;
  const cross = request.stage === 'cross';

  // Opened, once its answer is in: how many moves over the fewest the stage took.
  const sent = useRef(false);
  useEffect(() => {
    if (!optimal || sent.current || optimal.solutions.length === 0) return;
    sent.current = true;
    track('stage_optimal_opened', { stage: cross ? 'cross' : 'f2l', moves_over_optimal: Math.max(0, count - optimal.fewest) });
  }, [optimal, cross, count]);

  const guide = play.guide ?? { state: start.state, move: { frame: start.frame, alg: '' } };
  const playButton = (index: number, ui: string) => (
    <button type="button" data-ui={ui} onClick={() => play.toggle(index)} aria-pressed={play.playing === index}
      aria-label={t(play.playing === index ? 'solve.stage.stop' : 'solve.optimalCross.play')}
      title={t(play.playing === index ? 'solve.stage.stop' : 'solve.optimalCross.play')}
      className={`${iconButtonClass('ghostAccent', false, 'sm')} -ml-1.5`}>
      {play.playing === index ? <StopIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
    </button>
  );
  const marked = (index: number) => (play.index === index ? 'bg-white dark:bg-zinc-800/60' : '');
  // The colour column only for the cross, whose shortest may be of another colour.
  const columns = cross ? 'grid-cols-[auto_auto_minmax(0,1fr)_auto_2.25rem]' : 'grid-cols-[auto_minmax(0,1fr)_auto_2.25rem]';
  const span2 = cross ? 'col-span-3' : 'col-span-2';
  return (
    <AppModal title={t(STAGE_LABEL[stage])} info="solve.stageOptimal" onClose={onClose}
      lead={<StageMark stage={stage} className="mr-1" />}
      after={colours && <JoinedColours colours={colours} className="ml-1" />}>
      <div data-ui="StageOptimal" className="flex flex-col items-center gap-4">
        <div data-ui="StageOptimal.cube" className="size-44 shrink-0 overflow-hidden rounded-xl sm:size-52">
          <VirtualCube practice={null} holding={null} guide={guide} className="h-full w-full" />
        </div>
        <div role="table" aria-label={t(STAGE_LABEL[stage])} aria-busy={!optimal} className={`@container relative grid w-full items-center gap-x-2 ${columns}`}>
          <div role="row" className={`${ROW} -mx-2 border-b border-zinc-200 px-2 pb-1 dark:border-zinc-800`}>
            <span role="columnheader" className={`${span2} ${HEAD}`}>{t('solve.stageOptimal.yours')}</span>
            <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.moves')}</span>
            <span role="columnheader"><span className="sr-only">{t('solve.stageOptimal.fewer')}</span></span>
          </div>
          <div data-ui="StageOptimal.yours" role="row" className={`${ROW} -mx-2 min-h-10 px-2 py-1.5 ${marked(0)}`}>
            <span role="cell" className="flex self-start">{playButton(0, 'StageOptimal.yoursPlay')}</span>
            {cross && <span role="cell"><JoinedColours colours={[request.colour]} /></span>}
            <span role="cell" className={`${MOVES} break-words`}>{yours.moves.join(' ')}</span>
            <span role="cell" className={COUNT}>{count}</span>
            <span role="cell" className="flex justify-end">
              {shortest && <span role="img" aria-label={t('solve.stageOptimal.shortest')} title={t('solve.stageOptimal.shortest')}>{CHECK}</span>}
            </span>
          </div>
          <div role="row" className={`${ROW} -mx-2 border-b border-zinc-200 px-2 pt-2 pb-1 dark:border-zinc-800`}>
            <span role="columnheader" className={`${span2} ${HEAD}`}>{t('solve.stageOptimal.optimal')}</span>
            <span role="columnheader" className="col-span-2"><span className="sr-only">{t('solve.moves')}</span></span>
          </div>
          {/* Rules between the rows there are; the room of rows not there (fewer than three of the fewest) stays blank. */}
          <div role="rowgroup" className={ROW}>
            {Array.from({ length: SHOWN }, (_, i) => {
              const solution = solutions[i];
              return (
                <div key={i} role="row" className={`${ROW} -mx-2 h-10 px-2 ${solution ? marked(i + 1) : ''} ${solution && i > 0 ? 'border-t border-zinc-200 dark:border-zinc-800' : ''}`}>
                  {solution && (
                    <>
                      <span role="cell" className="flex">{playButton(i + 1, 'StageOptimal.play')}</span>
                      {cross && <span role="cell">{solution.colour && <JoinedColours colours={[solution.colour]} />}</span>}
                      <span role="cell" data-ui="StageOptimal.moves" className={`${MOVES} truncate`}>
                        {solution.rotation && <span className={MUTED}>{solution.rotation} </span>}
                        {solution.moves.join(' ')}
                      </span>
                      <span role="cell" className={COUNT}>{solution.moves.length}</span>
                      <span role="cell" className={`text-right font-mono text-[13px] tabular-nums sm:text-sm ${MUTED}`}>{fewer(solution.moves.length, count)}</span>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          {!optimal && (
            <div className="absolute inset-x-0 bottom-0 h-30 flex items-center justify-center">
              <Loader delayed />
            </div>
          )}
        </div>
      </div>
    </AppModal>
  );
}
