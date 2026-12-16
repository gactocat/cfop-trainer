'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useCaseAttempts, type CaseAttempt } from '@/hooks/useCaseAttempts';
import { useMounted } from '@/hooks/useMounted';
import { usePracticeHolding } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { track } from '@/lib/analytics';
import { prefixAuf } from '@/lib/f2l-auf';
import { solutionMoves } from '@/lib/move-count';
import { caseTimePath, caseTimesPath, TIME_PARAM } from '@/lib/practice-pages';
import { practiceEvent, practiceResultOf } from '@/lib/practice-solve';
import { deleteSmartSolve } from '@/lib/smart-solve-store';
import { deletePracticeSolve } from '@/lib/solve-store';
import type { Practice } from '@/types/practice';
import { AppModal } from './AppModal';
import { useGoUp } from './AppHeader';
import { PracticeResultView } from './PracticeResult';
import { TimerBadge } from './SolveRecords';
import { SolveFrame } from './SolveScreens';
import { SolveScale } from './SolveScale';
import { PracticeShareButton } from './SolveShare';
import { buttonClass, DeleteIcon, iconButtonClass, LoaderArea } from './ui';
import { RecordNeighbours, type NeighbourRecord } from './RecordNeighbours';
import { formatSeconds } from '@/lib/stats';

/**
 * Delete, a bin beside Share (as on a solve's page), asked again in a
 * dialog. Deleted, the time goes from the algorithm's times, and the cube's
 * record of it with it (beside the time and among the device's smart cube
 * solves); the page goes back to the times.
 */
function DeleteTime({ practice, attempt, onDelete }: { practice: Practice; attempt: CaseAttempt; onDelete: () => void }) {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button data-ui="CaseTimePage.delete" type="button" onClick={() => setAsking(true)}
        aria-label={t('common.delete')} title={t('common.delete')} className={iconButtonClass('ghost', false, 'sm')}>
        <DeleteIcon />
      </button>
      {asking && (
        <AppModal title={t('detail.time.deleteTitle')} onClose={() => setAsking(false)}>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('detail.time.deleteBody')}</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setAsking(false)} className={buttonClass('secondary')}>{t('common.cancel')}</button>
            <button data-ui="CaseTimePage.deleteConfirm" type="button" className={buttonClass('danger')}
              onClick={() => {
                setAsking(false);
                onDelete();
                void deletePracticeSolve(practiceEvent(practice), attempt.time.id).catch(() => {});
                void deleteSmartSolve(attempt.time.id).catch(() => {});
              }}>
              {t('common.delete')}
            </button>
          </div>
        </AppModal>
      )}
    </>
  );
}

/** When the time was recorded and how it was timed, at the top left as a solve's page has it (RecordLead). */
function Recorded({ attempt }: { attempt: CaseAttempt }) {
  const { intl } = useT();
  const when = new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(attempt.time.recordedAt));
  return (
    <p data-ui="CaseTimePage.recorded" className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
      <span className="tabular-nums">{when}</span>
      <TimerBadge record={{ timer: attempt.cube ? 'cube' : 'hand' }} />
    </p>
  );
}

function TimeView({ practice, caseId, name, attempt, onDelete, nav }: { practice: Practice; caseId: string; name: string; attempt: CaseAttempt; onDelete: () => void; nav?: ReactNode }) {
  const { t } = useT();
  const holding = usePracticeHolding(practice);
  const { time, record, cube } = attempt;
  const result = useMemo(() => practiceResultOf({
    name,
    caseId,
    solution: cube?.solution ?? prefixAuf(record.auf, record.algorithm),
    seconds: time.seconds,
    recordedAt: time.recordedAt,
    cube,
    handMoves: solutionMoves(record.auf, record.algorithm),
  }), [name, caseId, time, record, cube]);
  return (
    <SolveScale value>
      <SolveFrame label={t('practice.screen.result')} className="wide:max-w-6xl" cube={null} cubeSize="hidden"
        head={<PracticeResultView nav={nav} practice={practice} holding={holding} result={result}
          corner={(
            <div className="flex items-center gap-1">
              <PracticeShareButton result={result} practice={practice} holding={holding} from="record" size="sm" />
              <DeleteTime practice={practice} attempt={attempt} onDelete={onDelete} />
            </div>
          )}
          lead={<Recorded attempt={attempt} />} />} />
    </SolveScale>
  );
}

function TimeById<R extends CaseAlgorithm>({ practice, caseId, name, ready, records, onRemove }: CaseTimePageProps<R>) {
  const { t } = useT();
  const id = useSearchParams().get(TIME_PARAM);
  const attempts = useCaseAttempts(practice, caseId, ready, records);
  const goUp = useGoUp(caseTimesPath(practice, caseId));
  // The time being deleted stays on screen until the page has gone up.
  const [deleted, setDeleted] = useState<CaseAttempt | null>(null);
  const attempt = attempts?.find((a) => a.time.id === id) ?? (deleted?.time.id === id ? deleted : undefined);
  const shown = attempt?.time.id ?? null;
  const cube = attempt ? attempt.cube !== null : false;
  useEffect(() => {
    if (shown) track('practice_time_viewed', { practice, cube });
  }, [shown, practice, cube]);
  const { intl } = useT();
  if (attempt) {
    // The times beside this one in the case's list (newest first), older at the left, newer at the right.
    const i = attempts?.findIndex((a) => a.time.id === attempt.time.id) ?? -1;
    const at = (a: CaseAttempt<R> | undefined): NeighbourRecord | null => a ? {
      href: caseTimePath(practice, caseId, a.time.id),
      time: `${formatSeconds(a.time.seconds)}s`,
      when: new Intl.DateTimeFormat(intl, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(a.time.recordedAt)),
    } : null;
    const neighbours = attempts && i >= 0 && (
      <RecordNeighbours older={at(attempts[i + 1])} newer={at(attempts[i - 1])} />
    );
    return (
      <TimeView practice={practice} caseId={caseId} name={name} attempt={attempt}
        nav={neighbours}
        onDelete={() => { setDeleted(attempt); onRemove(attempt.record.id, attempt.time.id); goUp(); }} />
    );
  }
  if (attempts === null) return <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  return <p className="py-16 text-center text-sm leading-5 text-zinc-500 dark:text-zinc-400">{t('detail.time.missing')}</p>;
}

interface CaseTimePageProps<R extends CaseAlgorithm> {
  practice: Practice;
  caseId: string;
  name: string;
  ready: boolean;
  records: R[];
  onRemove: (algorithmId: string, timeId: string) => void;
}

// One of a case's times, a page under them (/pll/T/times/detail?id=…): the
// attempt as the practice's result showed it (PracticeResultView: the
// algorithm, the cube through the attempt, the big time, Moves, TPS and
// Recog), with when it was recorded and how it was timed. Timed by a smart
// cube, its moves are replayed at the pace they were made; timed by hand
// (or from before the cube's record was kept beside the time), the
// algorithm's moves are spread over the time, as the result does. Share
// and Delete act on the attempt, so they sit at the top right over the
// algorithm's panel (not in it), when it was recorded at the left, as a
// solve's page has them; Delete asks first;
// there is no Retry or Next. The time is named in the query, which is only
// known in the browser.
export function CaseTimePage<R extends CaseAlgorithm>(props: CaseTimePageProps<R>) {
  const mounted = useMounted();
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <TimeById {...props} />
    </Suspense>
  );
}
