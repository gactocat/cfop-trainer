'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useSolves } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { deleteSolve } from '@/lib/solve-store';
import type { SolveMode } from '@/lib/solve/solve-modes';
import { RECORD_PARAM, solveRecordsPath } from '@/lib/solve/solve-pages';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { goUp } from './HeaderTitle';
import { PenaltyButtons } from './SolvePenalty';
import { TimerBadge, useRecordedAt } from './SolveRecords';
import { SolveResult } from './SolveScreens';
import { buttonClass } from './ui';

function RecordView({ mode, record }: { mode: SolveMode; record: SolveRecord }) {
  const { t } = useT();
  const router = useRouter();
  const when = useRecordedAt(record, 'long');
  const remove = () => {
    if (!window.confirm(t('solve.history.confirmDelete'))) return;
    void deleteSolve(mode, record.id).catch(() => {});
    goUp(router, solveRecordsPath(mode));
  };
  return (
    <SolveResult
      record={record}
      label={t('solve.detail.name')}
      from="record"
      lead={(
        <div className="flex flex-col items-start gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="tabular-nums">{when}</span>
          <TimerBadge record={record} />
        </div>
      )}
      corner={(
        <>
          <PenaltyButtons record={record} />
          <button type="button" onClick={remove} className={buttonClass('danger', 'sm')}>{t('common.delete')}</button>
        </>
      )}
    />
  );
}

function RecordById({ mode }: { mode: SolveMode }) {
  const { t } = useT();
  const id = useSearchParams().get(RECORD_PARAM);
  const { solves, status } = useSolves(mode);
  const record = solves.find((s) => s.id === id);
  if (record) return <RecordView mode={mode} record={record} />;
  return (
    <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
      {t(status === 'loading' ? 'common.loading' : 'solve.detail.missing')}
    </p>
  );
}

// One solve of a kind's records, a page under them
// (/solve/cfop/records/detail?id=…): the solve as its result showed it
// (SolveResult: the time, its figures, the scramble and, with a smart cube,
// its stages, each opening its own page), with when it was recorded and
// how it was timed, +2, DNF and delete. The solve is named in the query,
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
