'use client';

import { useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { AppModal } from './AppModal';
import { TimerBadge } from './SolveRecords';
import { buttonClass, DeleteIcon, iconButtonClass } from './ui';

/**
 * What belongs to a record and not to its time or to what comes next, in one
 * line over its scramble or algorithm: at the left its star, when it was made and
 * what timed it, at the right Share and Delete. The same on a result just made and
 * on a record opened later. At the ends the star's and the bin's drawings, not their boxes, are in line with the panel.
 */
export function RecordLine({ at, by, star, share, remove }: {
  /** When it was recorded. */
  at: string | number;
  by: 'hand' | 'cube';
  star?: ReactNode;
  share?: ReactNode;
  remove?: ReactNode;
}) {
  const { intl } = useT();
  return (
    <div data-ui="RecordLine" className="flex w-full min-w-0 items-center justify-between gap-item">
      <div className={`flex min-w-0 items-center ${star ? '-ml-item' : ''}`}>
        {star}
        <p data-ui="RecordLine.when" className="flex min-w-0 items-center gap-pair text-note text-faint">
          <span className="tabular-nums">{new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}</span>
          <TimerBadge record={{ timer: by }} />
        </p>
      </div>
      <div className={`flex shrink-0 items-center gap-pair ${remove ? '-mr-item' : ''}`}>{share}{remove}</div>
    </div>
  );
}

const ASKED: Record<'solve' | 'time', { title: MessageKey; body: MessageKey }> = {
  solve: { title: 'solve.detail.deleteTitle', body: 'solve.detail.deleteBody' },
  time: { title: 'detail.time.deleteTitle', body: 'detail.time.deleteBody' },
};

/** Delete, a quiet bin as the app's other deletes, asked again in a dialog so a stray press deletes nothing. */
export function DeleteRecord({ what, disabled = false, onDelete }: { what: 'solve' | 'time'; disabled?: boolean; onDelete: () => void }) {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button data-ui="RecordLine.delete" type="button" disabled={disabled} onClick={() => setAsking(true)}
        aria-label={t('common.delete')} title={t('common.delete')} className={iconButtonClass()}>
        <DeleteIcon />
      </button>
      {asking && (
        <AppModal title={t(ASKED[what].title)} onClose={() => setAsking(false)}>
          <p className="text-read text-secondary">{t(ASKED[what].body)}</p>
          <div className="mt-area flex justify-end gap-item">
            <button type="button" onClick={() => setAsking(false)} className={buttonClass('secondary')}>{t('common.cancel')}</button>
            <button data-ui="RecordLine.deleteConfirm" type="button" className={buttonClass('danger')}
              onClick={() => { setAsking(false); onDelete(); }}>
              {t('common.delete')}
            </button>
          </div>
        </AppModal>
      )}
    </>
  );
}
