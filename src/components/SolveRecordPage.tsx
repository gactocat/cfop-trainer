'use client';

import Link from '@/components/LocaleLink';
import { useSearchParams } from 'next/navigation';
import { useRedirect } from '@/hooks/useAppNavigation';
import { Suspense, useEffect, useState } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useMounted } from '@/hooks/useMounted';
import { useModeScrambleSpec } from '@/hooks/useScramble';
import { usePastSolves } from '@/hooks/usePastSolves';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import { scrambleFeed } from '@/lib/solve/scramble-client';
import { SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import { isSampleId } from '@/lib/dev-mode/dev-mode-settings';
import { deleteSolve } from '@/lib/solve-store';
import { RECORD_PARAM, solveRecordsPath } from '@/lib/solve/solve-pages';
import { statsBehind } from '@/lib/stats-behind';
import { caseSolvesIn, caseSolvesPath, statsOrderIn, type CaseSolvesPage } from '@/lib/stats-pages';
import type { SolveRecordsOrder } from '@/lib/solve-records-view-store';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { AppModal } from './AppModal';
import { useGoUp } from './AppHeader';
import { HeaderPageLink } from './HeaderPageLink';
import { SampleSwitch } from './SampleSwitch';
import { RecordLead, SolveNeighbours } from './SolveRecords';
import { SolveResult } from './SolveScreens';
import { ShareButton } from './SolveShare';
import { buttonClass, DeleteIcon, GUIDE, iconButtonClass, LoaderArea } from './ui';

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
      }} className={buttonClass('secondary')}>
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
function DeleteSolve({ mode, record, onDelete }: { mode: SolveMode; record: SolveRecord; onDelete: () => void }) {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button data-ui="SolveRecordPage.delete" type="button" disabled={isSampleId(record.id)} onClick={() => setAsking(true)}
        aria-label={t('common.delete')} title={t('common.delete')} className={iconButtonClass()}>
        <DeleteIcon />
      </button>
      {asking && (
        <AppModal title={t('solve.detail.deleteTitle')} onClose={() => setAsking(false)}>
          <p className="text-read text-secondary">{t('solve.detail.deleteBody')}</p>
          <div className="mt-area flex justify-end gap-item">
            <button type="button" onClick={() => setAsking(false)} className={buttonClass('secondary')}>{t('common.cancel')}</button>
            <button data-ui="SolveRecordPage.deleteConfirm" type="button" className={buttonClass('danger')}
              onClick={() => {
                setAsking(false);
                onDelete();
                void deleteSolve(mode, record.id).catch(() => {});
              }}>
              {t('common.delete')}
            </button>
          </div>
        </AppModal>
      )}
    </>
  );
}

function RecordView({ mode, record, history, from, order, onDelete }: { mode: SolveMode; record: SolveRecord; history: readonly SolveRecord[]; from: CaseSolvesPage | null; order: SolveRecordsOrder | null; onDelete: () => void }) {
  const { t } = useT();
  return (
    <SolveResult
      record={record}
      history={history}
      label={t('solve.detail.name')}
      scrambleAction={<TryAgain mode={mode} record={record} />}
      corner={(
        <div className="flex items-center gap-pair">
          <ShareButton record={record} from="record" />
          <DeleteSolve mode={mode} record={record} onDelete={onDelete} />
        </div>
      )}
      lead={<RecordLead record={record} />}
      nav={<SolveNeighbours mode={mode} id={record.id} solves={history} from={from} fromStats={order} />}
    />
  );
}

function RecordById({ mode }: { mode: SolveMode }) {
  const { t } = useT();
  const query = useSearchParams();
  const id = query.get(RECORD_PARAM);
  // Opened from the solves a case came up in: deleted, it leads back there.
  const met = caseSolvesIn(query);
  const { solves, status } = usePastSolves(mode, id ?? undefined);
  const { active } = useDevMode();
  // Opened from Stats' card of solves, in this order: back leads to Stats.
  const order = met ? null : statsOrderIn(query);
  const up = met ? caseSolvesPath(met) : order ? statsBehind(order) : solveRecordsPath(mode);
  const goUp = useGoUp(up);
  // A solve being deleted, or a sample's as the sample is switched off,
  // stays on screen as it was until the records are.
  const [leaving, setLeaving] = useState<{ record: SolveRecord; solves: readonly SolveRecord[] } | null>(null);
  const found = solves.find((s) => s.id === id);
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
  useRedirect(gone, order ? up : solveRecordsPath(mode));
  if (record) {
    return (
      <>
        {sampled && <HeaderPageLink label="" icon={null} href="/" show={false} lead={<SampleSwitch onChoose={() => setLeaving({ record, solves })} />} />}
        <RecordView mode={mode} record={record} history={held?.solves ?? solves} from={met} order={order} onDelete={() => { setLeaving({ record, solves }); goUp(); }} />
      </>
    );
  }
  if (status === 'loading' || gone) return <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  return <p className={`py-group text-center ${GUIDE}`}>{t('solve.detail.missing')}</p>;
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
