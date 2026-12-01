'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { BrandStack } from '@/components/BrandName';
import { SolveFigures, ScramblePanel, ScrambleMoves } from '@/components/SolveScreens';
import { SolveStages, StageBar, STAGE_LABEL, StageMark } from '@/components/SolveStages';
import { TimerBadge, useRecordedAt } from '@/components/SolveRecords';
import { TimerDigits } from '@/components/TimerDigits';
import { VirtualCube } from '@/components/VirtualCube';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { holdingFrame } from '@/lib/smart-cube/holding';
import { modeRecordStages, recordScrambled } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatStageTime, formatTimerTime } from '@/lib/solve/solve-stats';
import sample from './sample.json';

// Mock-ups of a solve's result as one image to share (X and the like), each
// drawn at a fixed size in CSS pixels and captured at `scale` to its image
// size. /dev/share-image?v=a&s=cube&theme=dark shows one; no `v`, them all.

const CUBE_SOLVE = sample.cube as SolveRecord;
const HAND_SOLVE = sample.hand as SolveRecord;

type Variant = 'a' | 'b' | 'c' | 'd';
/** Each mock-up's size in CSS pixels and the image's (width x scale). */
const SIZE: Record<Variant, { w: number; h: number; image: string }> = {
  a: { w: 680, h: 850, image: '1080x1350' },
  b: { w: 1200, h: 675, image: '1200x675' },
  c: { w: 640, h: 640, image: '1080x1080' },
  d: { w: 600, h: 337.5, image: '1200x675' },
};

/** The header's logo: the icon and CFOP over Trainer, `h` tall. */
function Brand({ h }: { h: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5" style={{ '--h': `${h}px` } as CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.svg" alt="" className="h-[var(--h)] w-auto shrink-0" />
      <BrandStack label="CFOP Trainer" />
    </span>
  );
}

/** Where the app is, quiet. */
function Site({ className = '' }: { className?: string }) {
  return <span className={`font-mono text-xs font-medium tracking-wide text-zinc-500 dark:text-zinc-400 ${className}`}>cfop.app</span>;
}

/** When and how the solve was timed, as the solve's page leads with it. */
function Lead({ record, align = 'start' }: { record: SolveRecord; align?: 'start' | 'end' }) {
  const when = useRecordedAt(record, 'long');
  return (
    <div className={`flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400 ${align === 'end' ? 'items-end' : 'items-start'}`}>
      <span className="tabular-nums">{when}</span>
      <TimerBadge record={record} />
    </div>
  );
}

/** The cube as scrambled, still: no buttons, no panel behind it. */
function StillCube({ record, className }: { record: SolveRecord; className: string }) {
  const scrambled = useMemo(() => recordScrambled(record, holdingFrame('white-green')), [record]);
  if (!scrambled) return null;
  return (
    <div className={`shrink-0 overflow-hidden rounded-xl ${className}`}>
      <VirtualCube practice={null} holding={null} guide={{ state: scrambled.state, move: { frame: scrambled.frame, alg: '' } }} className="h-full w-full" />
    </div>
  );
}

/** The result's time as SolveResult draws it: +2 as 15.872+, DNF with the time measured under it. */
function Time({ record, align = 'center', className = '' }: { record: SolveRecord; align?: 'center' | 'start'; className?: string }) {
  return (
    <div data-ui="ShareTime" className={`flex flex-col gap-1 ${align === 'start' ? 'items-start' : 'items-center'} ${className}`}>
      {record.penalty === 'dnf' ? <TimerDigits text="DNF" />
        : <TimerDigits ms={record.penalty === 'plus2' ? record.ms + 2000 : record.ms} suffix={record.penalty === 'plus2' ? '+' : undefined} />}
      {record.penalty === 'dnf' && <span className="font-mono text-sm tabular-nums text-zinc-500 dark:text-zinc-400">({formatTimerTime(record.ms)})</span>}
    </div>
  );
}

/** A result's Scramble panel as wide as the place given it. */
function Scramble({ record }: { record: SolveRecord }) {
  return <div className="w-full [&>section]:max-w-none"><ScramblePanel scramble={record.scramble} /></div>;
}

/** The stages' times in one line under their bar: each stage's mark, name and time. */
function StageStrip({ record }: { record: SolveRecord }) {
  const { t } = useT();
  const stages = useMemo(() => modeRecordStages(record) ?? [], [record]);
  if (stages.length === 0) return null;
  return (
    <div data-ui="StageStrip" className="w-full">
      <StageBar stages={stages} />
      <div className="grid grid-cols-7 gap-1">
        {stages.map((stage) => (
          <div key={stage.stage} className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-1 truncate text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
              <StageMark stage={stage.stage} className="h-2.5" />
              {t(STAGE_LABEL[stage.stage])}
            </span>
            <span className="pl-2 font-mono text-[13px] font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">{formatStageTime(stage.ms)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A: the result as the solve's page has it, one column, the time beside the cube so the stages fit. */
function VariantA({ record }: { record: SolveRecord }) {
  const cube = record.timer === 'cube';
  return (
    <div className={`flex h-full flex-col p-6 ${cube ? 'gap-3' : 'gap-4'}`}>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <Brand h={28} />
          <span className="h-6 w-px bg-zinc-200 dark:bg-zinc-700" />
          <Site />
        </div>
        <Lead record={record} align="end" />
      </div>
      <Scramble record={record} />
      {cube ? (
        <div className="flex items-center gap-6">
          <StillCube record={record} className="size-44" />
          <div className="flex min-w-0 flex-1 flex-col items-center gap-5">
            <Time record={record} />
            <SolveFigures record={record} />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-6">
          <StillCube record={record} className="size-[22rem]" />
          <Time record={record} />
          <SolveFigures record={record} />
        </div>
      )}
      {cube && <div className="[&>section]:max-w-none"><SolveStages record={record} /></div>}
    </div>
  );
}

/**
 * B: the wide window's layout C as a landscape image: the cube on the left
 * with the time under it, the scramble and the stages on the right (the
 * time moves under the cube so the stages fit the height).
 */
function VariantB({ record }: { record: SolveRecord }) {
  const cube = record.timer === 'cube';
  const head = (
    <div className="flex items-start justify-between gap-4">
      <Brand h={28} />
      <Lead record={record} align="end" />
    </div>
  );
  if (!cube) {
    return (
      <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] gap-x-10 p-8">
        <div className="flex flex-col">
          {head}
          <div className="flex flex-1 items-center justify-center"><StillCube record={record} className="size-[25rem]" /></div>
          <Site className="self-center" />
        </div>
        <div className="flex flex-col justify-center gap-8">
          <Scramble record={record} />
          <div className="flex flex-col items-center gap-5">
            <Time record={record} className="[&_[data-ui=TimerDigits]>span]:text-[7.5rem]" />
            <SolveFigures record={record} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="grid h-full grid-cols-[22rem_minmax(0,1fr)] gap-x-10 px-8 py-7">
      <div className="flex flex-col">
        {head}
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <StillCube record={record} className="size-64" />
          <Time record={record} />
          <div className="mt-2 w-full"><SolveFigures record={record} /></div>
        </div>
        <Site className="self-center" />
      </div>
      <div className="flex flex-col gap-4">
        <Scramble record={record} />
        <div className="[&>section]:max-w-none"><SolveStages record={record} /></div>
      </div>
    </div>
  );
}

/** C: the time as the subject, large; the cube and the stages (their times, no moves) small under it. */
function VariantC({ record }: { record: SolveRecord }) {
  const cube = record.timer === 'cube';
  return (
    <div className="flex h-full flex-col px-7 py-6">
      <div className="flex items-start justify-between">
        <Brand h={26} />
        <Lead record={record} align="end" />
      </div>
      <div className={`flex flex-col items-center gap-5 ${cube ? 'pb-4' : 'flex-1 justify-center pb-4'}`}>
        <Time record={record} className={`${cube ? '[&_[data-ui=TimerDigits]>span]:text-[7.5rem]' : '[&_[data-ui=TimerDigits]>span]:text-[8.5rem]'}`} />
        <div className="w-full max-w-md"><SolveFigures record={record} /></div>
      </div>
      {cube ? (
        <div className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] items-start gap-5">
          <div className="flex w-48 flex-col items-center gap-3">
            <StillCube record={record} className="size-44" />
            <p className="text-center font-mono text-[11px] leading-4 text-zinc-500 dark:text-zinc-400">{record.scramble}</p>
          </div>
          {/* The table as on the result, without each stage's moves. */}
          <div className="[&>section]:max-w-none [&_[data-ui='SolveStages.moves']]:hidden [&_[role=row]]:min-h-8 [&_[role=row]]:py-1"><SolveStages record={record} /></div>
        </div>
      ) : (
        <div className="flex items-center gap-6">
          <StillCube record={record} className="size-48" />
          <div className="min-w-0 flex-1"><Scramble record={record} /></div>
        </div>
      )}
      <div className="mt-3 flex justify-center"><Site /></div>
    </div>
  );
}

/** D: a card with what a timeline needs: the cube, the time, its figures and the stages' times in a line. */
function VariantD({ record }: { record: SolveRecord }) {
  const cube = record.timer === 'cube';
  return (
    <div className="grid h-full grid-cols-[auto_minmax(0,1fr)]">
      <div className="flex w-[13.5rem] items-center justify-center bg-zinc-100/70 dark:bg-zinc-950/40">
        <StillCube record={record} className="size-48" />
      </div>
      <div className="flex min-w-0 flex-col px-6 pt-5 pb-4">
        <div className="flex items-start justify-between">
          <Brand h={20} />
          <Site className="text-[11px]" />
        </div>
        <div className="flex flex-1 flex-col justify-center gap-3.5">
          <Time record={record} align="start" className="[&_[data-ui=TimerDigits]>span]:text-[4.25rem]" />
          <div className="[&>dl]:max-w-none [&>dl]:justify-start"><SolveFigures record={record} /></div>
          {cube ? <StageStrip record={record} /> : (
            <div className="[&_p]:text-left [&_p]:text-[11px] [&_p]:leading-4 [&_p]:font-medium [&_p]:text-zinc-500 dark:[&_p]:text-zinc-400"><ScrambleMoves tokens={record.scramble.split(' ')} /></div>
          )}
        </div>
      </div>
    </div>
  );
}

const VARIANT: Record<Variant, (props: { record: SolveRecord }) => ReactNode> = { a: VariantA, b: VariantB, c: VariantC, d: VariantD };

function Canvas({ v, record, theme }: { v: Variant; record: SolveRecord; theme: 'dark' | 'light' }) {
  const { w, h, image } = SIZE[v];
  const Body = VARIANT[v];
  return (
    <div data-share={`${v}-${record.timer}-${theme}`} data-image={image} data-theme={theme} style={{ width: w, height: h }}
      className="relative shrink-0 overflow-hidden bg-white font-sans text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
      <Body record={record} />
    </div>
  );
}

export function ShareImages() {
  const params = useSearchParams();
  const mounted = useMounted();
  if (!mounted) return null;
  const v = params.get('v') as Variant | null;
  const record = params.get('s') === 'hand' ? HAND_SOLVE : CUBE_SOLVE;
  const theme = params.get('theme') === 'light' ? 'light' : 'dark';
  if (v && v in SIZE) {
    return <div className="flex justify-center p-6"><Canvas v={v} record={record} theme={theme} /></div>;
  }
  return (
    <div className="flex flex-wrap gap-6 p-6">
      {(Object.keys(SIZE) as Variant[]).flatMap((key) => [CUBE_SOLVE, HAND_SOLVE].map((r) => (
        <Canvas key={`${key}-${r.timer}`} v={key} record={r} theme={key === 'd' ? 'light' : 'dark'} />
      )))}
    </div>
  );
}
