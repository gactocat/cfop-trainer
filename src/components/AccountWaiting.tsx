'use client';

import { useState, useSyncExternalStore } from 'react';
import { useT } from '@/hooks/useT';
import {
  closeWaitingNotice, getWaitingNotice, getWaitingNoticeServerSnapshot, sayGone, settleNotice, subscribeWaitingNotice,
} from '@/lib/account-waiting';
import { openAccountDialog } from '@/lib/app-dialog';
import { AppModal } from './AppModal';
import { BusyLabel, buttonClass } from './ui';

/** Changes left on this device by a user the server signed out, or whose account is gone (account-waiting.ts). */
export function AccountWaiting() {
  const { t } = useT();
  const notice = useSyncExternalStore(subscribeWaitingNotice, getWaitingNotice, getWaitingNoticeServerSnapshot);
  const [busy, setBusy] = useState<'keep' | 'drop' | null>(null);
  const [failed, setFailed] = useState(false);
  if (!notice) return null;
  const settle = async (how: 'keep' | 'drop') => {
    setBusy(how); setFailed(false);
    try { await settleNotice(how); } catch { setFailed(true); }
    finally { setBusy(null); }
  };
  return (
    <AppModal title={t('account.waiting.title')} onClose={closeWaitingNotice}>
      <div data-ui="AccountWaiting">
        <p className="text-sm text-zinc-600 dark:text-zinc-300">{t(notice.gone ? 'account.waiting.gone' : 'account.waiting.refused')}</p>
        {failed && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{t('account.waiting.failed')}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {notice.gone ? <>
            <button type="button" data-ui="AccountWaiting.drop" disabled={!!busy} className={buttonClass('secondary')} onClick={() => { void settle('drop'); }}><BusyLabel busy={busy === 'drop'}>{t('account.waiting.drop')}</BusyLabel></button>
            <button type="button" data-ui="AccountWaiting.keep" disabled={!!busy} className={buttonClass('primary')} onClick={() => { void settle('keep'); }}><BusyLabel busy={busy === 'keep'}>{t('account.waiting.keep')}</BusyLabel></button>
          </> : <>
            <button type="button" data-ui="AccountWaiting.deleted" className={buttonClass('secondary')} onClick={sayGone}>{t('account.waiting.deleted')}</button>
            <button type="button" data-ui="AccountWaiting.signIn" className={buttonClass('primary')} onClick={() => { closeWaitingNotice(); openAccountDialog(); }}>{t('account.signIn')}</button>
          </>}
        </div>
      </div>
    </AppModal>
  );
}
