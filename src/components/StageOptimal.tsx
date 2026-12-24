'use client';

import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { applyTurn } from '@/lib/smart-cube/cube-state';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import { CORNER_FACES, slotPieces, type SolveStage } from '@/lib/solve/cfop-split';
import type { SolveReplay, StagePoint } from '@/lib/solve/mode-record';
import type { SolveStageOptimalRequest as StageOptimalRequest, StageOptimal } from '@/lib/solver/stage-optimal';
import type { MarkedMoves } from '@/lib/smart-cube/slice-moves';
import type { StageReading } from '@/lib/solve/stage-algorithm';
import { stageCaseHref, stageCaseName, type StageCase } from '@/lib/solve/stage-case';
import { colourFace, FACE_COLOUR, rotationBetween, turnedDown, type CubeColour, type Frame } from '@/lib/smart-cube/holding';
import type { StageFocus } from '@/lib/stage-stickering-mask';
import { AppModal } from './AppModal';
import { ColourUnderline, CrossColourMark } from './CubeColourMark';
import { StepButtons, Tokens } from './CubeSteps';
import { MovesHead, MovesHeadCell, useStepsPlay, type PlaySteps } from './OptimalCross';
import { STAGE_LABEL, StageMark } from './SolveStages';
import { AlgorithmsIcon, CARD, CubeIcon, Icon, LinkChip, Panel } from './ui';
import { VirtualCube } from './VirtualCube';

const ROW = 'col-span-full grid grid-cols-subgrid items-center';
const MOVES = 'min-w-0 font-mono text-sm leading-7 text-zinc-900 dark:text-zinc-50';
const COUNT = 'text-right font-mono text-sm font-semibold tabular-nums text-zinc-800 dark:text-zinc-100';
/** The cube at a case's size (CASE_CUBE) where the window has room for it and the moves under it, smaller where it has not. */
const CUBE = 'size-[clamp(11rem,min(66vw,30dvh),18rem)]';
const MUTED = 'text-zinc-500 dark:text-zinc-400';
const CHECK = <Icon className="size-4 text-[#43bd89]"><path d="M20 6 9 17l-5-5" /></Icon>;

/**
 * Moves played from the cube as the stage began, held with its cross's
 * colour at the bottom (`down`): the turn from there to how the moves are
 * held (`held`) goes before the first, so stepping back to the start puts
 * the cube that way again.
 */
function heldDown(start: StagePoint, down: CubeColour, held: Frame, rest: StagePoint[], moves: readonly string[]): PlaySteps {
  const base = turnedDown(start.frame, down).frame;
  const turn = rotationBetween(base, held);
  return {
    points: [{ state: start.state, frame: base }, ...rest],
    moves: moves.map((move, i) => (i === 0 && turn ? `${turn} ${move}` : move)),
  };
}

/** The OLL or PLL case named by its id. */
const caseOf = (stage: 'oll' | 'pll', id: string) => ({ stage, id }) as Exclude<StageCase, { skip: true }>;

/** How many fewer than `yours`: "−3", "±0", or more for a cross of another colour longer than the solve's: "+1". */
const fewer = (moves: number, yours: number) => (yours > moves ? `−${yours - moves}` : yours < moves ? `+${moves - yours}` : '±0');

/**
 * A solve's stage done in the fewest moves, in a dialog from its row in the
 * stages (the cross, each F2L pair, OLL, PLL): its name at the top (a pair's slot
 * colours as a line under it, as its row in the stages has them), the
 * cube as the stage began held as the replay holds it, then the stage's own
 * moves and how many, and the shortest (stage-optimal.ts) each with how many
 * and how many fewer than the stage's, a check by the stage's own when they
 * were already the fewest. A row picked anywhere in it (the stage's own
 * until another is; picked again, back to its start) puts the cube where the
 * stage began, held with that row's cross colour at the bottom, and the
 * buttons under the cube step its moves, its move at hand underlined in its
 * row. A cross's cube shows only the picked row's cross and the centres in
 * colour. It opens with its answer in (`optimal`, worked out before), so it
 * is as large as it stays from the first frame.
 */
export function StageOptimalDialog({ stage, request, optimal, replay, colours, reading, onClose }: {
  stage: SolveStage;
  request: StageOptimalRequest;
  optimal: StageOptimal;
  replay: SolveReplay;
  /** The stage's colours: a pair's slot, underlined as its row has it. */
  colours?: readonly CubeColour[];
  /** OLL or PLL read against the case's algorithms (stage-algorithm.ts): one of them in place of the shortest, and the slips. */
  reading?: StageReading;
  onClose: () => void;
}) {
  const { t } = useT();
  const span = replay.stages.find((s) => s.stage === stage)!;
  const start = replay.points[span.from];
  const cross = request.stage === 'cross';
  // The colour at the bottom: a cross's own (each shortest's its own), a pair's cross.
  const down = request.stage === 'cross' ? request.colour : FACE_COLOUR[request.cross];
  const solutions = optimal.solutions;
  const own = useMemo(() => replay.moves.slice(span.from, span.to).map((m) => m.move), [replay, span]);
  // Whole-cube rotations (a solve with holds) are steps but no moves.
  const count = useMemo(() => replay.moves.slice(span.from, span.to).filter((m) => !m.rotation).length, [replay, span]);
  // Each from its start held with its cross at the bottom, the moves after that.
  const steps = useMemo<PlaySteps[]>(() => [
    heldDown(start, down, start.frame, replay.points.slice(span.from + 1, span.to + 1), own),
    ...solutions.map((s) => {
      let state = start.state;
      const rest = s.after ?? s.turns.map((turn) => ({ state: (state = applyTurn(state, turn.face, turn.amount)), frame: s.frame }));
      return heldDown(start, s.colour ?? down, s.frame, rest, s.moves);
    }),
  ], [start, down, replay, span, own, solutions]);
  const play = useStepsPlay(request, steps, 0);
  // One of the case's algorithms: shown in place of the shortest, the stage's own as good as them.
  const algorithm = reading?.algorithm ?? null;
  const shortest = !algorithm && solutions.length > 0 && count <= optimal.fewest;
  const met = request.stage === 'oll' || request.stage === 'pll' ? caseOf(request.stage, request.id) : null;

  // Opened: how many moves over the fewest the stage took, once.
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || optimal.solutions.length === 0) return;
    sent.current = true;
    track('stage_optimal_opened', { stage: request.stage, moves_over_optimal: Math.max(0, count - optimal.fewest) });
  }, [optimal, request.stage, count]);

  const guide = play.guide ?? { state: start.state, move: { frame: start.frame, alg: '' } };
  // A row picked anywhere in it (or by Enter / Space): it on the cube from its start.
  const pickable = (index: number) => ({
    role: 'row',
    tabIndex: 0,
    'aria-selected': play.index === index,
    onClick: () => play.pick(index),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      play.pick(index);
    },
    className: `${ROW} min-h-11 cursor-pointer px-2 py-2 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 sm:px-3 ${
      play.index === index ? 'bg-zinc-100 dark:bg-zinc-800' : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'}`,
  });
  // The moves of a row, the one picked with its move at hand underlined.
  const tokens = (index: number, moves: readonly string[], slips?: MarkedMoves) => (
    <Tokens tokens={moves} done={play.index === index ? play.step : null} offset="underline-offset-[3px]" slips={slips} />
  );
  // What the cube shows in colour: the picked row's cross (a shortest of another colour turns its edges to colour), a pair, the pairs already in (their slots cannot be used) and the cross, the last layer.
  const focus = useMemo<StageFocus>(() => {
    if (request.stage === 'cross') return { stage: 'cross', cross: colourFace(play.index ? solutions[play.index - 1]?.colour ?? request.colour : request.colour) };
    if (request.stage === 'f2l') {
      // A slot's two side faces: its corner's but the cross's.
      const sides = (k: number) => CORNER_FACES[slotPieces(request.cross).slots[k].corner].filter((f) => f !== request.cross);
      return { stage: 'f2l', cross: request.cross, slot: sides(request.target), filled: request.keep.map(sides) };
    }
    return { stage: request.stage, cross: request.cross };
  }, [request, solutions, play.index]);
  // The colour column only for the cross, whose shortest may be of another colour.
  const columns = cross ? 'grid-cols-[auto_minmax(0,1fr)_auto_2.25rem]' : 'grid-cols-[minmax(0,1fr)_auto_2.25rem]';
  const span2 = cross ? 'col-span-2' : 'col-span-1';
  // Laid out as a case's page (CaseDetail): the cube in a panel at the case's size with its step buttons, then the moves in a card, a row each.
  return (
    <AppModal title={t(STAGE_LABEL[stage])} info="solve.stageOptimal" onClose={onClose} wide
      lead={<StageMark stage={stage} className="mr-1" />}
      underline={!cross && colours?.length === 2 && <ColourUnderline colours={colours} ui="StageOptimal.colours" />}>
      <div data-ui="StageOptimal" className="space-y-4">
        <Panel title={t('solve.stageOptimal.cube')} icon={<CubeIcon />}>
          <div data-ui="StageOptimal.cube" className="flex flex-col items-center gap-3 pb-1">
            <div className={`${CUBE} shrink-0 overflow-hidden rounded-xl`}>
              <VirtualCube practice={null} holding={null} guide={guide} focus={focus} className="h-full w-full" />
            </div>
            <StepButtons step={play.step} last={play.last} go={play.go} ends>
              <p data-ui="StageOptimal.position" aria-live="polite" className="w-14 text-center font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100">{play.step}</span>/<span className="text-[10px]">{play.last}</span>
              </p>
            </StepButtons>
          </div>
        </Panel>
        <Panel title={t('solve.stageOptimal.list')} icon={<AlgorithmsIcon />}>
          <div role="grid" aria-label={t(STAGE_LABEL[stage])} className={`@container grid w-full items-center gap-x-2 ${columns}`}>
            <MovesHead label={t('solve.stageOptimal.yours')} span={span2} first rule={false}>
              <MovesHeadCell>{t('solve.moves')}</MovesHeadCell>
              <MovesHeadCell><span className="sr-only">{t('solve.stageOptimal.fewer')}</span></MovesHeadCell>
            </MovesHead>
            <div className={`${ROW} ${CARD} mb-2 overflow-hidden`}>
              <div data-ui="StageOptimal.yours" {...pickable(0)}>
                {cross && <span role="gridcell"><CrossColourMark colour={request.colour} className="size-3.5" /></span>}
                <span role="gridcell" translate="no" className={`${MOVES} break-words`}>{tokens(0, own, reading?.marks)}</span>
                <span role="gridcell" className={COUNT}>{count}</span>
                <span role="gridcell" className="flex justify-end">
                  {(shortest || algorithm) && (
                    <span role="img" aria-label={t(algorithm ? 'solve.stageOptimal.matched' : 'solve.stageOptimal.shortest')}
                      title={t(algorithm ? 'solve.stageOptimal.matched' : 'solve.stageOptimal.shortest')}>{CHECK}</span>
                  )}
                </span>
              </div>
            </div>
            {algorithm ? (
              // The case's algorithm the stage was, as the presets write it, after the case's name.
              <div role="rowgroup" data-ui="StageOptimal.algorithm" className={ROW}>
                <MovesHead label={t('solve.stageOptimal.algorithm')} span={span2} rule={false}>
                  <MovesHeadCell className="col-span-2"><span className="sr-only">{t('solve.moves')}</span></MovesHeadCell>
                </MovesHead>
                <div className={`${ROW} ${CARD} px-2 py-2 sm:px-3`}>
                  <span role="gridcell" className="col-span-full flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    {met && <LinkChip href={stageCaseHref(met)}>{stageCaseName(met)}</LinkChip>}
                    <span translate="no" className={`${MOVES} break-words`}>{algorithm}</span>
                  </span>
                </div>
              </div>
            ) : (
              // The fewest under one heading: a cross's one for each colour, its colour before it; a pair's best few.
              <div role="rowgroup" className={ROW}>
                <MovesHead label={t('solve.stageOptimal.optimal')} span={span2} rule={false}>
                  <MovesHeadCell className="col-span-2"><span className="sr-only">{t('solve.moves')}</span></MovesHeadCell>
                </MovesHead>
                <div className={`${ROW} ${CARD} divide-y divide-zinc-100 overflow-hidden dark:divide-zinc-800`}>
                  {solutions.map((solution, i) => (
                    <div key={i} data-ui="StageOptimal.row" {...pickable(i + 1)}>
                      {cross && <span role="gridcell">{solution.colour && <CrossColourMark colour={solution.colour} className="size-3.5" />}</span>}
                      <span role="gridcell" data-ui="StageOptimal.moves" translate="no" className={`${MOVES} truncate`}>
                        {solution.rotation && <span className={MUTED}>{solution.rotation} </span>}
                        {tokens(i + 1, solution.moves)}
                      </span>
                      <span role="gridcell" className={COUNT}>{solution.moves.length}</span>
                      <span role="gridcell" className={`text-right font-mono text-sm tabular-nums ${MUTED}`}>{fewer(solution.moves.length, count)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Panel>
      </div>
    </AppModal>
  );
}
