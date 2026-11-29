'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useSolves } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { invertMove } from '@/lib/invert-alg';
import type { CubeState } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR } from '@/lib/smart-cube/holding';
import type { CfopStage } from '@/lib/solve/cfop-split';
import { readModeRecord, recordStageReplay, type StageReplay } from '@/lib/solve/mode-record';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { RECORD_PARAM, STAGE_PARAM, stageOf } from '@/lib/solve/solve-pages';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { CubeColourMark } from './CubeColourMark';
import { Figure, Figures } from './Figure';
import { Tokens } from './SolveScreens';
import { STAGE_LABEL, StageMark } from './SolveStages';
import { CARD, ChevronIcon, Chip, iconButtonClass } from './ui';
import { VirtualCube } from './VirtualCube';

const typing = (target: EventTarget | null) => !!(target as Element | null)?.closest?.('input, textarea, select, [contenteditable]');

/**
 * The cube through a stage, a move at a time: as the stage began, its next
 * move turning part of the way over and over (as a guided scramble shows
 * it), and each step played to its end, forward or back (the buttons, or
 * the arrow keys).
 */
function StageCube({ replay, points }: { replay: StageReplay; points: NonNullable<StageReplay['points']> }) {
  const { t } = useT();
  const { moves } = replay;
  const [step, setStep] = useState(0);
  // The move just played, from the state shown before (a slice, or a step back, is not read from the states).
  const [made, setMade] = useState<{ from: CubeState; alg: string } | undefined>(undefined);
  const go = (to: number) => {
    if (to < 0 || to > moves.length || to === step) return;
    const alg = to === step + 1 ? moves[step] : to === step - 1 ? invertMove(moves[to]) : null;
    setMade(alg ? { from: points[step].state, alg } : undefined);
    setStep(to);
  };
  // The arrow keys step too, read through a ref so the listener is set up once.
  const latest = useRef({ step, go });
  useEffect(() => { latest.current = { step, go }; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
      event.preventDefault();
      const { step: at, go: to } = latest.current;
      to(event.key === 'ArrowLeft' ? at - 1 : at + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const point = points[step];
  const guide = { state: point.state, move: { frame: point.frame, alg: moves[step] ?? '' }, made };
  return (
    <>
      <p aria-live="polite" className="min-h-[3.25em] max-w-xl text-center font-mono text-xl font-semibold leading-relaxed tracking-wide break-words text-zinc-900 sm:text-2xl dark:text-zinc-50">
        <Tokens tokens={moves} done={step} />
      </p>
      <div className="size-56 shrink-0 overflow-hidden rounded-xl sm:size-64">
        <VirtualCube practice={null} holding={null} guide={guide} className="h-full w-full" />
      </div>
      <div data-ui="StageSteps" className="flex items-center gap-3">
        <button type="button" onClick={() => go(step - 1)} disabled={step === 0}
          aria-label={t('solve.stage.previous')} title={`${t('solve.stage.previous')} (←)`} className={iconButtonClass('outline')}>
          <ChevronIcon className="size-4 rotate-180" />
        </button>
        <button type="button" onClick={() => go(step + 1)} disabled={step === moves.length}
          aria-label={t('solve.stage.next')} title={`${t('solve.stage.next')} (→)`} className={iconButtonClass('outline')}>
          <ChevronIcon />
        </button>
      </div>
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
      {replay.points ? <StageCube key={`${record.id}:${stage}`} replay={replay} points={replay.points} /> : (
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
