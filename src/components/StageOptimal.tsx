'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import type { SolveStage } from '@/lib/solve/cfop-split';
import type { SolveReplay } from '@/lib/solve/mode-record';
import type { StageOptimal, StageOptimalRequest } from '@/lib/solver/stage-optimal';
import type { CubeColour } from '@/lib/smart-cube/holding';
import { AppModal } from './AppModal';
import { JoinedColours } from './CubeColourMark';
import { CROSS_GROUP_LABEL, MovesHead, MovesHeadCell, rotatedSteps, useStepsPlay, type PlaySteps } from './OptimalCross';
import { STAGE_LABEL, StageMark } from './SolveStages';
import { Icon, iconButtonClass, PlayIcon, StopIcon } from './ui';
import { VirtualCube } from './VirtualCube';

const ROW = 'col-span-full grid grid-cols-subgrid items-center';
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
 * where the stage began. It opens with its answer in (`optimal`, worked out
 * before), so it is as large as it stays from the first frame.
 */
export function StageOptimalDialog({ stage, request, optimal, replay, colours, onClose }: {
  stage: SolveStage;
  request: StageOptimalRequest;
  optimal: StageOptimal;
  replay: SolveReplay;
  /** The stage's colours, as its row shows them. */
  colours?: readonly CubeColour[];
  onClose: () => void;
}) {
  const { t } = useT();
  const span = replay.stages.find((s) => s.stage === stage)!;
  const start = replay.points[span.from];
  const yours = useMemo<PlaySteps>(() => ({
    points: replay.points.slice(span.from, span.to + 1),
    moves: replay.moves.slice(span.from, span.to).map((m) => m.move),
  }), [replay, span]);
  const count = yours.moves.length;
  const solutions = optimal.solutions;
  const steps = useMemo(() => [yours, ...solutions.map((s) => rotatedSteps(start, s.frame, s))], [yours, solutions, start]);
  const play = useStepsPlay(request, steps);
  const shortest = solutions.length > 0 && count <= optimal.fewest;
  const cross = request.stage === 'cross';

  // Opened: how many moves over the fewest the stage took, once.
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || optimal.solutions.length === 0) return;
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
        <div role="table" aria-label={t(STAGE_LABEL[stage])} className={`@container grid w-full items-center gap-x-2 ${columns}`}>
          <MovesHead label={t('solve.stageOptimal.yours')} span={span2} first>
            <MovesHeadCell>{t('solve.moves')}</MovesHeadCell>
            <MovesHeadCell><span className="sr-only">{t('solve.stageOptimal.fewer')}</span></MovesHeadCell>
          </MovesHead>
          <div data-ui="StageOptimal.yours" role="row" className={`${ROW} -mx-2 min-h-10 px-2 py-1.5 ${marked(0)}`}>
            <span role="cell" className="flex self-start">{playButton(0, 'StageOptimal.yoursPlay')}</span>
            {cross && <span role="cell"><JoinedColours colours={[request.colour]} /></span>}
            <span role="cell" className={`${MOVES} break-words`}>{yours.moves.join(' ')}</span>
            <span role="cell" className={COUNT}>{count}</span>
            <span role="cell" className="flex justify-end">
              {shortest && <span role="img" aria-label={t('solve.stageOptimal.shortest')} title={t('solve.stageOptimal.shortest')}>{CHECK}</span>}
            </span>
          </div>
          {/* The cross: each group under its own heading. A pair: its fewest under one. */}
          {(cross ? solutions.map((solution, i) => ({ head: solution.group && t(CROSS_GROUP_LABEL[solution.group]), rows: [i] }))
            : [{ head: t('solve.stageOptimal.optimal'), rows: solutions.map((_, i) => i) }]).map(({ head, rows }, g) => (
            <div key={g} role="rowgroup" className={ROW}>
              <MovesHead label={head ?? ''} span={span2}>
                <MovesHeadCell className="col-span-2"><span className="sr-only">{t('solve.moves')}</span></MovesHeadCell>
              </MovesHead>
              <div className={`${ROW} divide-y divide-zinc-200 dark:divide-zinc-800`}>
                {rows.map((i) => {
                  const solution = solutions[i];
                  return (
                    <div key={i} role="row" className={`${ROW} -mx-2 h-10 px-2 ${marked(i + 1)}`}>
                      <span role="cell" className="flex">{playButton(i + 1, 'StageOptimal.play')}</span>
                      {cross && <span role="cell">{solution.colour && <JoinedColours colours={[solution.colour]} />}</span>}
                      <span role="cell" data-ui="StageOptimal.moves" className={`${MOVES} truncate`}>
                        {solution.rotation && <span className={MUTED}>{solution.rotation} </span>}
                        {solution.moves.join(' ')}
                      </span>
                      <span role="cell" className={COUNT}>{solution.moves.length}</span>
                      <span role="cell" className={`text-right font-mono text-[13px] tabular-nums sm:text-sm ${MUTED}`}>{fewer(solution.moves.length, count)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppModal>
  );
}
