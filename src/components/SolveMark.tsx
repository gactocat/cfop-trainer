'use client';

import { useContext, useMemo, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { OutlineShape } from '@/lib/outline';
import type { StageResult } from '@/lib/solve/cfop-split';
import { modeRecordStages } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import type { SolveEvaluation } from '@/lib/solve/solve-evaluation';
import { formatStageTime, formatTimerTime } from '@/lib/solve/solve-stats';
import { ReplayClock, ReplayClockContext } from './ReplayClock';
import { AverageLine, JudgedTime } from './SolveEvaluation';
import { STAGE_COLOUR, STAGE_LABEL } from './SolveStages';
import { TimerDigits } from './TimerDigits';
import { OutlineFill, OutlineParts, OutlineStretches, type OutlinePart } from './TimerOutline';

// SAMPLE, this branch only: the one way a solve's time is shown. A time
// stands in an outline, and the outline is that solve: in its stages' colours
// with a smart cube, one quiet line timed by hand. Large where a solve is
// timed, just stopped or opened from the records; small at the start of its
// row there (SolveBadge).

/** Where each stage lies on a line `whole` ms long, in its colour; what is past the line's end is left out. */
export function stageParts(stages: readonly StageResult[], whole: number): OutlinePart[] {
  let at = 0;
  return stages.flatMap(({ stage, ms }) => {
    const from = at / whole;
    at += ms;
    return ms <= 0 || from >= 1 ? [] : [{ key: stage, colour: STAGE_COLOUR[stage], from, to: Math.min(1, at / whole) }];
  });
}

/** A solve's stages over its whole time (a DNF stopped on the way: the rest stays the bare line); null for one timed by hand. */
function solveParts(record: SolveRecord) {
  const stages = modeRecordStages(record);
  if (!stages?.length) return null;
  const sum = stages.reduce((ms, stage) => ms + stage.ms, 0);
  const whole = Math.max(sum, record.penalty === 'dnf' ? record.ms : 0);
  return whole > 0 ? { stages, whole, parts: stageParts(stages, whole) } : null;
}

const noPlace = () => null;
const noChange = () => () => {};

/**
 * A finished solve's line. While its replay is used it fills again, as the
 * solve did, the rest of it faint. Just stopped (`lapMs`, how long the lap
 * was), its stages spread from where they stood over the whole of it.
 */
export function SolveMeter({ record, shape, lapMs }: { record: SolveRecord; shape: OutlineShape; lapMs?: number }) {
  const solve = useMemo(() => solveParts(record), [record]);
  const mode = useContext(ReplayClockContext) ?? { kind: 'final' as const };
  const place = mode.kind === 'final' ? null : mode.held;
  const held = useSyncExternalStore(place?.subscribe ?? noChange, place?.get ?? noPlace, noPlace);
  const spread = useMemo(() => solve && lapMs ? stageParts(solve.stages, lapMs) : undefined, [solve, lapMs]);
  if (!solve) return null;
  const drawing = <OutlineParts shape={shape} parts={solve.parts} />;
  if (mode.kind === 'final') return <OutlineStretches key="whole" shape={shape} parts={solve.parts} spread={spread} />;
  const speed = mode.kind === 'run' ? mode.speed : 1;
  return (
    <>
      <OutlineStretches shape={shape} parts={solve.parts} className="to-behind" />
      <OutlineFill shape={shape} ms={solve.whole / speed} since={mode.kind === 'run' ? mode.origin : undefined} at={mode.kind === 'at' ? held ?? mode.ms : undefined} steps={60} className="" drawing={drawing} />
    </>
  );
}

/** What a finished solve has in its outline: its averages over its time, a DNF's own time under it, and `children`. */
export function SolveInside({ record, evaluation, fresh, children }: { record: SolveRecord; evaluation: SolveEvaluation | null | undefined; fresh: boolean; children?: ReactNode }) {
  return (
    <>
      <div className="ts-over">
        {evaluation && (evaluation.ao5 || evaluation.ao12) && <div data-ui="TimerSample.averages" className="ts-averages"><AverageLine ao5={evaluation.ao5} ao12={evaluation.ao12} /></div>}
      </div>
      <div className="ts-digits" data-ui="TimerSample.last">
        <JudgedTime judgement={evaluation?.time ?? null} fresh={fresh}>
          {record.penalty === 'dnf' ? <TimerDigits size="inherit" text="DNF" />
            : record.penalty === 'plus2' ? <TimerDigits size="inherit" ms={record.ms + 2000} suffix="+" />
              : <ReplayClock size="inherit" ms={record.ms} />}
        </JudgedTime>
      </div>
      <div className="ts-line">
        {record.penalty === 'dnf' && record.ms > 0 && <span className="ts-measured font-mono text-note tabular-nums text-faint">({formatTimerTime(record.ms)})</span>}
        {children}
      </div>
    </>
  );
}

/** The same mark at the start of a row in the records: the shape alone, the time beside it. Named stage by stage for screen readers. */
export function SolveBadge({ record, shape }: { record: SolveRecord; shape: OutlineShape }) {
  const { t } = useT();
  const solve = useMemo(() => solveParts(record), [record]);
  const label = solve?.stages.filter((s) => s.ms > 0).map((s) => `${t(STAGE_LABEL[s.stage])} ${formatStageTime(s.ms)}`).join(', ');
  return (
    <span data-ui="SolveBadge" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} title={label} className="sm-badge"
      style={{ '--sm-ratio': shape.height / shape.width } as CSSProperties}>
      <svg viewBox={`0 0 ${shape.width} ${shape.height}`} aria-hidden>
        <path d={shape.d} className={solve || record.penalty === 'dnf' ? 'sm-track' : 'sm-hand'} />
      </svg>
      {solve && <OutlineParts shape={shape} parts={solve.parts} gap={0.02} />}
    </span>
  );
}
