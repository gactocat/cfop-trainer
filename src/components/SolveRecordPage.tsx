'use client';

import Link from '@/components/LocaleLink';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/hooks/useAppNavigation';
import dynamic from 'next/dynamic';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useMounted } from '@/hooks/useMounted';
import { useModeScrambleSpec } from '@/hooks/useScramble';
import { usePastSolves } from '@/hooks/usePastSolves';
import { useVideoSolves, withVideoSolves } from '@/hooks/useVideoSolves';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import { scrambleFeed } from '@/lib/solve/scramble-client';
import { SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import { isSampleId } from '@/lib/dev-mode/dev-mode-settings';
import { deleteSolve } from '@/lib/solve-store';
import { RECORD_PARAM, solveRecordsPath } from '@/lib/solve/solve-pages';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { canBeCounted, countedId, isVideoSolve } from '@/lib/solve/video-solve';
import { AppModal } from './AppModal';
import { useGoUp } from './AppHeader';
import { HeaderPageLink } from './HeaderPageLink';
import { SampleSwitch } from './SampleSwitch';
import { RecordLead, SolveNeighbours } from './SolveRecords';
import { SolveResult } from './SolveScreens';
import { ShareButton } from './SolveShare';
import { buttonClass, DeleteIcon, iconButtonClass, LoaderArea } from './ui';

/**
 * Try again: the solve's own kind of solve, its screen (behind this page)
 * starting again from this scramble, guided on a smart cube as any other.
 * Solved, it is recorded as any other solve. From a shared solve's page
 * (`from` link), the viewer's own solve screen, with their own settings.
 */
export function TryAgain({ mode, record, from = 'record' }: { mode: SolveMode; record: SolveRecord; from?: 'record' | 'link' }) {
  const { t } = useT();
  const spec = useModeScrambleSpec(mode);
  return (
    <Link data-ui="SolveRecordPage.tryAgain" href={SOLVE_MODE[mode].href}
      onClick={() => {
        track('try_again', { mode, from });
        scrambleFeed(spec).give(record.scramble);
      }} className={buttonClass('secondary', 'sm')}>
      {t('solve.tryAgain')}
    </Link>
  );
}

/**
 * Delete, a bin beside Share at the top right (the app's other deletes are
 * the same quiet icon), asked again in a dialog so a stray press
 * deletes nothing. Deleted, the solve goes from the device or the account
 * (solve-store.ts) and the page goes back to the records. Off on one of
 * developer mode's sample solves.
 */
export function DeleteSolve({ mode, record, onDelete }: { mode: SolveMode; record: SolveRecord; onDelete: () => void }) {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button data-ui="SolveRecordPage.delete" type="button" disabled={isSampleId(record.id)} onClick={() => setAsking(true)}
        aria-label={t('common.delete')} title={t('common.delete')} className={iconButtonClass('ghost', false, 'sm')}>
        <DeleteIcon />
      </button>
      {asking && (
        <AppModal title={t('solve.detail.deleteTitle')} onClose={() => setAsking(false)}>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('solve.detail.deleteBody')}</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setAsking(false)} className={buttonClass('secondary')}>{t('common.cancel')}</button>
            <button data-ui="SolveRecordPage.deleteConfirm" type="button" className={buttonClass('danger')}
              onClick={() => {
                setAsking(false);
                onDelete();
                void deleteSolve(mode, record).catch(() => {});
              }}>
              {t('common.delete')}
            </button>
          </div>
        </AppModal>
      )}
    </>
  );
}

const CountCameraSolve = dynamic(() => import('./CountCameraSolve').then((module) => module.CountCameraSolve), { ssr: false });

function RecordView({ mode, record, history, onDelete }: { mode: SolveMode; record: SolveRecord; history: readonly SolveRecord[]; onDelete: () => void }) {
  const { t } = useT();
  const videos = useVideoSolves(mode);
  const listed = useMemo(() => withVideoSolves(history, videos), [history, videos]);
  return (
    <SolveResult
      record={record}
      // One read from a video is not counted, so it is not judged either.
      history={isVideoSolve(record) ? undefined : history}
      label={t('solve.detail.name')}
      scrambleAction={<TryAgain mode={mode} record={record} />}
      corner={(
        <div className="flex items-center gap-1">
          <ShareButton record={record} size="sm" from="record" />
          <DeleteSolve mode={mode} record={record} onDelete={onDelete} />
        </div>
      )}
      actions={canBeCounted(record) && <CountCameraSolve record={record} />}
      lead={<RecordLead record={record} />}
      nav={<SolveNeighbours mode={mode} id={record.id} solves={listed} />}
    />
  );
}

function RecordById({ mode }: { mode: SolveMode }) {
  const { t } = useT();
  const id = useSearchParams().get(RECORD_PARAM);
  const { solves, status } = usePastSolves(mode, id ?? undefined);
  const videos = useVideoSolves(mode);
  const { active, enabled, known } = useDevMode();
  const router = useRouter();
  const goUp = useGoUp(solveRecordsPath(mode));
  // A solve being deleted, or a sample's as the sample is switched off,
  // stays on screen as it was until the records are.
  const [leaving, setLeaving] = useState<{ record: SolveRecord; solves: readonly SolveRecord[] } | null>(null);
  // One counted after all (CountCameraSolve) has another id: this page goes on with it.
  const found = solves.find((s) => s.id === id) ?? videos.find((s) => s.id === id) ?? (id ? solves.find((s) => s.id === countedId(id)) : undefined);
  const held = !found && leaving?.record.id === id ? leaving : null;
  const record = found ?? held?.record;
  const shown = record?.id ?? null;
  useEffect(() => {
    if (shown) track('solve_record_viewed', { mode });
  }, [shown, mode]);
  // A sample's solve is not among what is shown now (switched off here, in
  // the console or before a step back to it): on to the records, in place of
  // this page, so going back never ends on an empty one.
  const sampled = active && mode === 'cfop' && id !== null && isSampleId(id);
  const gone = sampled && !found && status !== 'loading';
  useEffect(() => {
    if (gone) router.replace(solveRecordsPath(mode));
  }, [gone, mode, router]);
  if (record) {
    return (
      <>
        {sampled && <HeaderPageLink label="" icon={null} href="/" show={false} lead={<SampleSwitch onChoose={() => setLeaving({ record, solves })} />} />}
        <RecordView mode={mode} record={record} history={held?.solves ?? solves} onDelete={() => { setLeaving({ record, solves }); goUp(); }} />
      </>
    );
  }
  // Whether solves from a video are shown is not known yet.
  const waiting = enabled && !known;
  if (status === 'loading' || gone || waiting) return <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  return <p className="py-16 text-center text-sm leading-5 text-zinc-500 dark:text-zinc-400">{t('solve.detail.missing')}</p>;
}

// One solve of a kind's records, a page under them
// (/solve/cfop/records/detail?id=…): the solve as its result showed it
// (SolveResult: the scramble, the cube through the solve, the time, its
// figures and, with a smart cube, its stages), with when it was recorded
// and how it was timed. It is there to be looked at: +2, DNF and Undo are
// the result's, right after the solve; Share (the result as an image) and
// Delete sit quietly at the top right, Delete asking first. Try again, beside its scramble,
// takes it back to its solve's screen to solve that scramble again. The solve is named in the query,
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
