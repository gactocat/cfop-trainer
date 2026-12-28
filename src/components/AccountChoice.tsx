'use client';

import { useEffect } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import { ACCOUNT_CHOICE_ATTRIBUTE } from '@/lib/account-choice';
import { openAccountDialog } from '@/lib/app-dialog';
import { ACCOUNT_ICON } from './HomeSettings';
import { CARD, ChevronIcon } from './ui';

/**
 * The line atop every page while a new account's start is not chosen (its
 * dialog was closed): the page works on this device's data until then
 * (persistence.ts), and pressing this opens the dialog again. The head script
 * keeps its place from the first paint (display-init-script.ts), so nothing
 * moves once the account is known (two lines of words on a phone); it steps aside while timing.
 */
export function AccountChoice() {
  const { t } = useT();
  const mounted = useMounted();
  const { mode, dirty, error } = usePersistence();
  const known = !!error || (mode !== 'boot' && mode !== 'loading');
  const open = mode === 'choice';
  useEffect(() => {
    if (known) document.documentElement.toggleAttribute(ACCOUNT_CHOICE_ATTRIBUTE, open);
  }, [known, open]);
  return (
    <div data-timer-hide="" className="account-choice -mt-part mb-area justify-center">
      <button type="button" data-ui="AccountChoice" onClick={(event) => {
        // A press by pointer leaves no focus behind, so Space goes on to the timer as before.
        if (event.detail > 0) event.currentTarget.blur();
        openAccountDialog();
      }}
        // Chosen, and on its way to the server: nothing to press any more.
        className={`${CARD} press-shrink flex min-h-15 w-full items-center gap-part px-surface py-item text-left text-read text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:min-h-row sm:w-fit ${open && !dirty ? '' : 'invisible'}`}>
        <span className="shrink-0 text-faint">{ACCOUNT_ICON}</span>
        <span className="min-w-0 flex-1">{mounted && t('account.choose')}</span>
        <ChevronIcon className="size-4 shrink-0 text-faint" />
      </button>
    </div>
  );
}
