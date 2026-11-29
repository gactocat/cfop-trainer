'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useSolves } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { RECORD_PARAM } from '@/lib/solve/solve-pages';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { TimerBadge, useRecordedAt } from './SolveRecords';
import { SolveResult } from './SolveScreens';

function RecordView({ record }: { record: SolveRecord }) {
  const { t } = useT();
  const when = useRecordedAt(record, 'long');
  return (
    <SolveResult
      record={record}
      label={t('solve.detail.name')}
      lead={(
        <div className="flex flex-col items-start gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="tabular-nums">{when}</span>
          <TimerBadge record={record} />
        </div>
      )}
    />
  );
}

function RecordById({ mode }: { mode: SolveMode }) {
  const { t } = useT();
  const id = useSearchParams().get(RECORD_PARAM);
  const { solves, status } = useSolves(mode);
  const record = solves.find((s) => s.id === id);
  if (record) return <RecordView record={record} />;
  return (
    <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
      {t(status === 'loading' ? 'common.loading' : 'solve.detail.missing')}
    </p>
  );
}

// One solve of a kind's records, a page under them
// (/solve/cfop/records/detail?id=…): the solve as its result showed it
// (SolveResult: the scramble, the cube through the solve, the time, its
// figures and, with a smart cube, its stages), with when it was recorded
// and how it was timed. It is there to be looked at: +2, DNF and Undo are
// the result's, right after the solve. The solve is named in the query,
// which is only known in the browser.
export function SolveRecordPage({ mode }: { mode: SolveMode }) {
  const mounted = useMounted();
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <RecordById mode={mode} />
    </Suspense>
  );
}
