'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useCaseAttempts, type CaseAttempt } from '@/hooks/useCaseAttempts';
import { useMounted } from '@/hooks/useMounted';
import { usePracticeHolding } from '@/hooks/usePracticeSettings';
import { deleteAttemptCube } from '@/hooks/useSmartCubeTrainer';
import { useT } from '@/hooks/useT';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { track } from '@/lib/analytics';
import { prefixAuf } from '@/lib/f2l-auf';
import { solutionMoves } from '@/lib/move-count';
import { caseTimePath, caseTimesPath, TIME_PARAM } from '@/lib/practice-pages';
import { practiceResultOf } from '@/lib/practice-solve';
import type { Practice } from '@/types/practice';
import { useGoUp } from './AppHeader';
import { PracticeResultPage } from './PracticeTimer';
import { DeleteRecord, RecordLine } from './RecordLine';
import { PracticeShareButton } from './SolveShare';
import { GUIDE, LoaderArea } from './ui';
import { RecordNeighbours, type NeighbourRecord } from './RecordNeighbours';
import { formatSeconds } from '@/lib/stats';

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
    <PracticeResultPage label={t('practice.screen.result')} nav={nav} practice={practice} holding={holding} result={result} named
      line={(
        <RecordLine at={time.recordedAt} by={cube ? 'cube' : 'hand'} share={<PracticeShareButton result={result} practice={practice} holding={holding} from="record" />}
          // The time goes from the algorithm's times (onDelete), and the cube's record of it with it.
          remove={<DeleteRecord what="time" onDelete={() => { onDelete(); deleteAttemptCube(practice, time.id); }} />} />
      )} />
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
  return <p className={`py-group text-center ${GUIDE}`}>{t('detail.time.missing')}</p>;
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
// attempt as the practice's result showed it (PracticeResultPage: the
// algorithm, the cube through the attempt, the big time, Moves, TPS and
// Recog), with when it was recorded and how it was timed. Timed by a smart
// cube, its moves are replayed at the pace they were made; timed by hand
// (or from before the cube's record was kept beside the time), the
// algorithm's moves are spread over the time, as the result does. When it
// was recorded, Share and Delete are about the attempt, so they are a line over the
// algorithm's panel (RecordLine), as on a solve's page; Delete asks first;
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
