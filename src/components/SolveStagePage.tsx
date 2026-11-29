'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useSolves } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { FACE_COLOUR } from '@/lib/smart-cube/holding';
import type { CfopStage } from '@/lib/solve/cfop-split';
import { readModeRecord, recordStageReplay, type StagePoint } from '@/lib/solve/mode-record';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { RECORD_PARAM, STAGE_PARAM, stageOf } from '@/lib/solve/solve-pages';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { CubeColourMark } from './CubeColourMark';
import { StepButtons, useCubeSteps } from './CubeSteps';
import { Figure, Figures } from './Figure';
import { Tokens } from './SolveScreens';
import { STAGE_LABEL, StageMark } from './SolveStages';
import { CARD, Chip } from './ui';
import { VirtualCube } from './VirtualCube';

/**
 * The cube through a stage, a move at a time: as the stage began, its next
 * move turning part of the way over and over (as a guided scramble shows
 * it), and each step played to its end, forward or back (the buttons, or
 * the arrow keys).
 */
function StageCube({ moves, points }: { moves: string[]; points: StagePoint[] }) {
  const { step, last, go, guide } = useCubeSteps(points, moves);
  return (
    <>
      <p aria-live="polite" className="min-h-[3.25em] max-w-xl text-center font-mono text-xl font-semibold leading-relaxed tracking-wide break-words text-zinc-900 sm:text-2xl dark:text-zinc-50">
        <Tokens tokens={moves} done={step} />
      </p>
      <div className="size-56 shrink-0 overflow-hidden rounded-xl sm:size-64">
        <VirtualCube practice={null} holding={null} guide={guide} className="h-full w-full" />
      </div>
      <StepButtons step={step} last={last} go={go} />
    </>
  );
}

function StageView({ record, stage }: { record: SolveRecord; stage: CfopStage }) {
  const { t } = useT();
  const replay = useMemo(() => recordStageReplay(record, stage), [record, stage]);
  const reading = useMemo(() => readModeRecord(record), [record]);
  if (!replay || !reading) return <Missing text={t('solve.stage.missing')} />;
  const { stage: result } = replay;
  const dash = (value: string) => (result.skipped ? '-' : value);
  return (
    <section data-ui="SolveStagePage" aria-label={t(STAGE_LABEL[stage])}
      className={`${CARD} mx-auto flex w-full max-w-3xl flex-col items-center gap-5 p-4 sm:p-6`}>
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <StageMark stage={stage} faint={result.skipped} />
        {t(STAGE_LABEL[stage])}
        {stage === 'cross' && <CubeColourMark colour={FACE_COLOUR[reading.split.cross]} className="size-3.5" />}
        {result.skipped && <Chip>{t('solve.stage.skip')}</Chip>}
      </h2>
      <Figures fill className="max-w-md">
        <Figure size="sm" label={t('solve.time')} value={formatTimerTime(result.ms)} />
        <Figure size="sm" label={t('solve.stage.recognition')} value={dash(formatTimerTime(result.recognitionMs))} />
        <Figure size="sm" label={t('solve.stage.execution')} value={dash(formatTimerTime(result.executionMs))} />
        <Figure size="sm" label={t('solve.moves')} value={dash(String(result.moves))} />
        <Figure size="sm" label="TPS" value={result.skipped || result.tps === null ? '-' : result.tps.toFixed(2)} />
      </Figures>
      {replay.points ? <StageCube key={`${record.id}:${stage}`} moves={replay.moves} points={replay.points} /> : (
        <>
          <p className="max-w-xl text-center font-mono text-xl font-semibold leading-relaxed tracking-wide break-words sm:text-2xl">{replay.moves.join(' ')}</p>
          <p className="max-w-sm text-center text-sm text-zinc-500 dark:text-zinc-400">{t('solve.stage.noCube')}</p>
        </>
      )}
    </section>
  );
}

function Missing({ text }: { text: string }) {
  return <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">{text}</p>;
}

function StageById({ mode }: { mode: SolveMode }) {
  const { t } = useT();
  const params = useSearchParams();
  const id = params.get(RECORD_PARAM);
  const stage = stageOf(params.get(STAGE_PARAM));
  const { solves, status } = useSolves(mode);
  const record = solves.find((s) => s.id === id);
  if (record && stage) return <StageView record={record} stage={stage} />;
  if (record) return <Missing text={t('solve.stage.missing')} />;
  return <Missing text={t(status === 'loading' ? 'common.loading' : 'solve.detail.missing')} />;
}

// One stage of a cube solve, a page under its result or under the solve's
// page in the records (/solve/cfop/stage?id=…&stage=f2l1): the stage's
// name, its figures (time, recognition, execution, moves, TPS), its moves,
// and the cube from where the stage began, a move at a time to where it
// ended. A card of its own, so more can go beside it. The solve and the
// stage are named in the query, which is only known in the browser.
export function SolveStagePage({ mode }: { mode: SolveMode }) {
  const mounted = useMounted();
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <StageById mode={mode} />
    </Suspense>
  );
}
