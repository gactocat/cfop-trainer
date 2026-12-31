'use client';

import type { ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { openAccountDialog } from '@/lib/app-dialog';
import { WithSupportEmail } from './SupportEmail';
import { buttonClass } from './ui';

const NATIVE = process.env.NEXT_PUBLIC_NATIVE_APP === '1';
const DELETED = ['gone.account', 'gone.data', 'gone.messages', 'gone.device'] as const;
const KEPT = ['stays.backups', 'stays.links', 'stays.messages', 'stays.logs', 'stays.device', 'stays.others'] as const;

/**
 * How to delete an account, what goes with it and what stays: the page Google
 * Play names for it, for someone without the app too. In the look of the
 * support page (PublicPage), which leads here, as the policy does. The buttons
 * are named by their own words. What it says is what the code does
 * (docs/accounts.md, Account deletion).
 */
export function DeleteAccountPage() {
  const { t } = useT();
  const words = (key: string) => t(`deleteAccount.${key}` as MessageKey, {
    settings: t('landing.group.settings'), account: t('account.title'), delete: t('account.delete'),
    confirm: t('account.deleteConfirm'), reset: t('account.reset'),
  });
  // On the website it opens the account there, in the app the app's.
  const open = <button type="button" onClick={openAccountDialog} className={buttonClass('secondary')}>{t('account.open')}</button>;
  const steps = (first: string) => <ol className="ml-pair list-decimal space-y-pair pl-area marker:text-faint">
    {[first, 'step.delete', 'step.confirm', 'step.final'].map((key) => <li key={key}>{words(key)}</li>)}
  </ol>;
  const list = (keys: readonly string[]) => <ul className="list-disc space-y-pair pl-area marker:text-faint">
    {keys.map((key) => <li key={key}>{words(key)}</li>)}
  </ul>;
  const section = (name: string, children: ReactNode) => <section data-ui={`DeleteAccountPage.${name}`} className="space-y-item">
    <h2 className="text-lead font-semibold text-body">{words(`${name}.title`)}</h2>
    {children}
  </section>;
  return <article data-ui="DeleteAccountPage" className="mx-auto max-w-2xl space-y-group text-read leading-7 text-secondary">
    <h1 className="text-hero font-semibold text-body">{words('title')}</h1>
    <p>{words('intro')}</p>
    {section('app', <>{steps('step.settings')}<p>{words('app.apple')}</p>{NATIVE && open}</>)}
    {section('web', <>{steps('step.signIn')}{!NATIVE && open}</>)}
    {section('gone', list(DELETED))}
    {section('stays', list(KEPT))}
    {section('help', <p><WithSupportEmail text={words('help.body')} /></p>)}
  </article>;
}
