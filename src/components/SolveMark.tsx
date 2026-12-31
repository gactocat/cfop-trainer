'use client';

import { useContext, useMemo, useSyncExternalStore } from 'react';
import { modeRecordStages } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import type { SolveEvaluation } from '@/lib/solve/solve-evaluation';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { ReplayClock, ReplayClockContext } from './ReplayClock';
import { JudgedTime } from './SolveEvaluation';
import { TimerDigits } from './TimerDigits';
import { OutlineFill, OutlineParts, OutlineWhole, type OutlinePart } from './TimerOutline';

// SAMPLE, this branch only: a finished solve in the timer's ring. A smart cube's solve cuts the ring where each
// stage ended, all of it in one colour: the stages' own colours are for
// straight bars and tables alone, as in a circle they read as somebody's logo.

/** A solve's stages over its whole time (a DNF stopped on the way: the rest stays the bare track); null for one timed by hand, whose ring is whole. */
function solveParts(record: SolveRecord): { whole: number; parts: OutlinePart[] } | null {
  const stages = modeRecordStages(record);
  if (!stages?.length) return null;
  const whole = Math.max(stages.reduce((ms, stage) => ms + stage.ms, 0), record.penalty === 'dnf' ? record.ms : 0);
  if (whole <= 0) return null;
  let at = 0;
  const parts: OutlinePart[] = [];
  for (const { stage, ms } of stages) {
    const from = at / whole;
    at += ms;
    const to = Math.min(1, at / whole);
    // The pairs are one stretch, the F2L.
    const key = stage.replace(/^(f2l)\d$/, '$1');
    if (ms > 0 && parts.at(-1)?.key === key) parts[parts.length - 1].to = to;
    else if (ms > 0) parts.push({ key, from, to });
  }
  return { whole, parts };
}

const noPlace = () => null;
const noChange = () => () => {};

/** A finished solve's ring. While its replay is used it fills again, as the solve did, the rest of it faint. */
export function SolveMeter({ record, lapMs }: { record: SolveRecord; lapMs: number }) {
  const solve = useMemo(() => solveParts(record), [record]);
  const mode = useContext(ReplayClockContext) ?? { kind: 'final' as const };
  const place = mode.kind === 'final' ? null : mode.held;
  const held = useSyncExternalStore(place?.subscribe ?? noChange, place?.get ?? noPlace, noPlace);
  if (!solve) return record.ms > 0 ? <OutlineFill ms={lapMs} at={record.ms} className="to-solved" /> : null;
  if (mode.kind === 'final') return <OutlineWhole key="whole" parts={solve.parts} className="to-solved" />;
  const speed = mode.kind === 'run' ? mode.speed : 1;
  return (
    <>
      <OutlineWhole parts={solve.parts} className="to-behind" />
      <OutlineFill ms={solve.whole / speed} since={mode.kind === 'run' ? mode.origin : undefined} at={mode.kind === 'at' ? held ?? mode.ms : undefined} steps={60} className="to-solved"
        drawing={<OutlineParts parts={solve.parts} />} />
    </>
  );
}

/** What a finished solve has in its ring: its time, a DNF's own time over it. */
export function SolveInside({ record, evaluation, fresh }: { record: SolveRecord; evaluation: SolveEvaluation | null | undefined; fresh: boolean }) {
  return (
    <>
      <div className="tc-over">
        {record.penalty === 'dnf' && record.ms > 0 && <span className="font-mono text-note tabular-nums text-faint">({formatTimerTime(record.ms)})</span>}
      </div>
      <div className="tc-digits" data-ui="TimerSample.last">
        <JudgedTime judgement={evaluation?.time ?? null} fresh={fresh}>
          {record.penalty === 'dnf' ? <TimerDigits size="inherit" text="DNF" />
            : record.penalty === 'plus2' ? <TimerDigits size="inherit" ms={record.ms + 2000} suffix="+" />
              : <ReplayClock size="inherit" ms={record.ms} />}
        </JudgedTime>
      </div>
    </>
  );
}
