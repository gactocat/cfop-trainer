'use client';

// Variants of a records row for comparison (developer note: inspection, the
// cross's colour, the stages' bar and Recog in the list). A throwaway page:
// not translated where it adds text of its own.

import Link from 'next/link';
import { useMemo } from 'react';
import { useT } from '@/hooks/useT';
import { CubeColourMark } from '@/components/CubeColourMark';
import { SolveRow, TimerBadge, useMovesSummary, useRecordedAt } from '@/components/SolveRecords';
import { RecogRing, RecogShare, STAGE_COLOUR } from '@/components/SolveStages';
import { CARD, ChevronIcon, StarIcon } from '@/components/ui';
import type { StageResult } from '@/lib/solve/cfop-split';
import { FACE_COLOUR } from '@/lib/smart-cube/holding';
import type { CubeColour } from '@/lib/smart-cube/holding';
import { modeRecordStages, readModeRecord } from '@/lib/solve/mode-record';
import { recogExec, type RecogExec } from '@/lib/solve/recog-exec';
import { parseSolveRecord, type SolveRecord } from '@/lib/solve/solve-record';
import { formatInspection, formatRecordTime, formatSolveTime } from '@/lib/solve/solve-stats';
import samples from './samples.json';

/** What a row can show beyond today's: each known or null. */
interface RowView {
  record: SolveRecord;
  stages: StageResult[] | null;
  recog: RecogExec | null;
  cross: CubeColour | null;
  inspectionMs: number | undefined;
}

type Tweak = 'none' | 'noInspection' | 'lbl' | 'dnf' | 'noRecog' | 'favorite';

function merge(stage: 'layer1' | 'layer2', parts: StageResult[]): StageResult {
  const sum = (key: 'ms' | 'recognitionMs' | 'executionMs' | 'moves') => parts.reduce((n, p) => n + p[key], 0);
  return { stage, ms: sum('ms'), recognitionMs: parts[0].recognitionMs, executionMs: sum('ms') - parts[0].recognitionMs, moves: sum('moves'), tps: null, skipped: false, notation: '' };
}

function viewOf(raw: unknown, tweak: Tweak): RowView {
  let record = parseSolveRecord(raw)!;
  let stages = modeRecordStages(record);
  if (tweak === 'noInspection') record = { ...record, inspectionMs: undefined };
  if (tweak === 'favorite') record = { ...record, favorite: true };
  if (tweak === 'dnf' && stages) {
    record = { ...record, penalty: 'dnf' };
    stages = stages.slice(0, 4);
  }
  if (tweak === 'lbl' && stages) {
    const [cross, a, b, c, d, oll, pll] = stages;
    stages = [cross, merge('layer1', [a, b]), merge('layer2', [c, d]), oll, pll];
  }
  if (tweak === 'noRecog' && stages) stages = stages.map((s) => ({ ...s, recognitionMs: 0, executionMs: s.ms }));
  const reading = readModeRecord(record);
  return {
    record,
    stages,
    recog: record.penalty === 'dnf' || !stages ? null : recogExec(stages),
    cross: record.event === 'll' || !reading ? null : FACE_COLOUR[reading.split.cross],
    inspectionMs: record.inspectionMs,
  };
}

// Newest first: cube, cube without inspection, LBL, hand without inspection,
// cube (the best), cube DNF stopped in F2L, cube with no recognition, hand +2.
const PLAN: [number, Tweak][] = [[12, 'favorite'], [11, 'noInspection'], [10, 'lbl'], [9, 'noInspection'], [8, 'none'], [7, 'dnf'], [6, 'noRecog'], [4, 'none']];

/**
 * The stages' times as one thin bar, each in its colour, a hairline apart
 * (so the four green pairs read as four). `of` the whole it is measured
 * against (a DNF: the time recorded, the rest left as the track); `scale`
 * the share of the width it takes (C: against the slowest in the list).
 */
function StageBar({ stages, of, scale = 1, className = '' }: { stages: StageResult[]; of?: number; scale?: number; className?: string }) {
  const total = stages.reduce((n, s) => n + s.ms, 0);
  const whole = Math.max(total, of ?? 0);
  return (
    <span data-ui="StageBar" aria-hidden className={`flex h-1 min-w-0 ${className}`}>
      <span className="flex h-full gap-px overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" style={{ width: `${scale * 100}%` }}>
        {stages.filter((s) => !s.skipped && s.ms > 0).map((s) => (
          <span key={s.stage} className="h-full" style={{ width: `${(s.ms / whole) * 100}%`, backgroundColor: STAGE_COLOUR[s.stage] }} />
        ))}
      </span>
    </span>
  );
}

const MUTED = 'text-zinc-500 dark:text-zinc-400';
const LABEL = `text-[11px] ${MUTED}`;
const VALUE = 'font-mono text-[11px] font-semibold tabular-nums text-zinc-600 dark:text-zinc-300';

function Inspection({ ms }: { ms: number }) {
  const { t } = useT();
  return <span className="inline-flex items-baseline gap-1 whitespace-nowrap"><span className={LABEL}>{t('solve.inspection')}</span><span className={VALUE}>{formatInspection(ms)}</span></span>;
}

function Cross({ colour, label = true }: { colour: CubeColour; label?: boolean }) {
  const { t } = useT();
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {label && <span className={LABEL}>{t('solve.stage.cross')}</span>}
      <CubeColourMark colour={colour} className="size-2.5" />
    </span>
  );
}

function Time({ record }: { record: SolveRecord }) {
  return (
    <span className="block font-mono text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
      {formatRecordTime(record)}
      {record.penalty === 'dnf' && <span className="ml-1.5 text-[11px] font-normal text-zinc-500 dark:text-zinc-400">({formatSolveTime(record.ms)})</span>}
    </span>
  );
}

function When({ record }: { record: SolveRecord }) {
  const { t } = useT();
  const when = useRecordedAt(record);
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
      {record.favorite && (
        <span role="img" aria-label={t('solve.favorite.mark')} className="text-amber-500 dark:text-amber-400"><StarIcon filled className="size-3" /></span>
      )}
      {when}
      <TimerBadge record={record} />
    </span>
  );
}

const LINK = '-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60';

/**
 * A: today's two lines, Inspection and Cross at the right of the moves'
 * line, and a third line under both: the bar across the row and Recog at
 * its end. A hand-timed solve: two lines (Inspection where the moves were).
 */
function RowA({ view }: { view: RowView }) {
  const { record, stages, recog, cross, inspectionMs } = view;
  const summary = useMovesSummary(record);
  const extras = (inspectionMs !== undefined || cross) && (
    <span className="flex shrink-0 items-center gap-2">
      {inspectionMs !== undefined && <Inspection ms={inspectionMs} />}
      {cross && <Cross colour={cross} />}
    </span>
  );
  return (
    <li data-ui="SolveRow">
      <Link href="#" className={LINK}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-3"><Time record={record} /><When record={record} /></span>
          {(summary || extras) && (
            <span className="flex items-center justify-between gap-2">
              {summary ? <span className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">{summary}</span> : <span />}
              {extras}
            </span>
          )}
          {stages && (
            <span className="mt-1.5 flex h-5 items-center gap-3">
              <StageBar stages={stages} of={record.penalty === 'dnf' ? record.ms : undefined} className="flex-1" />
              <span className="flex w-[5.25rem] shrink-0 justify-end">{recog && <RecogShare split={recog} className="h-5" ring="size-4" />}</span>
            </span>
          )}
        </span>
        <ChevronIcon className="size-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
      </Link>
    </li>
  );
}

/**
 * B: the bar under the time's digits (as wide as the time's column), a
 * Recog ring at the right end down the row, Inspection and Cross after
 * moves and TPS on the second line (the cross's colour without its name).
 */
function RowB({ view }: { view: RowView }) {
  const { record, stages, recog, cross, inspectionMs } = view;
  const summary = useMovesSummary(record);
  const { t } = useT();
  return (
    <li data-ui="SolveRow">
      <Link href="#" className={LINK}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-3">
            <span className="inline-flex flex-col">
              <Time record={record} />
            </span>
            <When record={record} />
          </span>
          {stages && <StageBar stages={stages} of={record.penalty === 'dnf' ? record.ms : undefined} className="mb-1 mt-0.5 w-[4.5rem]" />}
          {(summary || inspectionMs !== undefined || cross) && (
            <span className="flex min-w-0 items-center gap-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              {summary && <span className="truncate">{summary}</span>}
              {summary && inspectionMs !== undefined && <span aria-hidden>·</span>}
              {inspectionMs !== undefined && <span className="whitespace-nowrap font-sans">{t('solve.inspection')} <span className="font-mono">{formatInspection(inspectionMs)}</span></span>}
              {cross && <CubeColourMark colour={cross} className="ml-1 size-2.5" />}
            </span>
          )}
        </span>
        <span className="-mr-1 flex w-7 shrink-0 flex-col items-center gap-0.5">
          {recog && <>
            <RecogRing pct={recog.recognitionPct} className="size-4" />
            <span className="font-mono text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">{recog.recognitionPct}%</span>
          </>}
        </span>
        <ChevronIcon className="size-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
      </Link>
    </li>
  );
}


/**
 * C: a timeline under the time: the cross's colour as its start, then the
 * bar, as long as the solve against the slowest in the list (so the bars
 * compare down the list), Recog at the right; the moves' line gains
 * Inspection. Hand-timed: the time and its line only.
 */
function RowC({ view, slowest }: { view: RowView; slowest: number }) {
  const { record, stages, recog, cross, inspectionMs } = view;
  const summary = useMovesSummary(record);
  return (
    <li data-ui="SolveRow">
      <Link href="#" className={LINK}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-3"><Time record={record} /><When record={record} /></span>
          {stages && (
            <span className="my-1 flex h-4 items-center gap-1.5">
              {cross && <CubeColourMark colour={cross} className="size-2.5" />}
              <StageBar stages={stages} of={record.penalty === 'dnf' ? record.ms : undefined} scale={Math.min(1, record.ms / slowest)} className="flex-1" />
              <span className="w-[4.75rem] shrink-0">{recog && <RecogShare split={recog} className="h-4 justify-end" ring="size-3.5" />}</span>
            </span>
          )}
          {(summary || inspectionMs !== undefined) && (
            <span className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              {summary && <span className="truncate">{summary}</span>}
              {summary && inspectionMs !== undefined && <span aria-hidden>·</span>}
              {inspectionMs !== undefined && <Inspection ms={inspectionMs} />}
            </span>
          )}
        </span>
        <ChevronIcon className="size-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
      </Link>
    </li>
  );
}

const LIST = 'divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800';

export function RecordsRows() {
  const views = useMemo(() => PLAN.map(([i, tweak]) => viewOf((samples as unknown[])[i], tweak)), []);
  const slowest = Math.max(...views.filter((v) => v.stages).map((v) => v.record.ms));
  const variants: [string, (v: RowView) => React.ReactNode][] = [
    ['Now', (v) => <SolveRow key={v.record.id} record={v.record} href="#" />],
    ['A — third line: bar + Recog; Inspection, Cross right of moves', (v) => <RowA key={v.record.id} view={v} />],
    ['B — bar under the time, Recog ring at the right end', (v) => <RowB key={v.record.id} view={v} />],
    ['C — timeline: cross colour, bar scaled to the slowest, Recog', (v) => <RowC key={v.record.id} view={v} slowest={slowest} />],
  ];
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      {variants.map(([name, row]) => (
        <section key={name} data-variant={name[0]} className={`${CARD} p-4`}>
          <h2 className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">{name}</h2>
          <ol className={`mt-3 ${LIST}`}>{views.map(row)}</ol>
        </section>
      ))}
    </div>
  );
}
