'use client';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { getSupabase, isAuthConfigured } from '@/lib/supabase';
import { finishRecovery, getCallbackError, getRecoveryServerSnapshot, getRecoverySnapshot, signOutAccount, subscribeRecovery } from '@/lib/account-session';
import { initializeAccount, reloadAccount } from '@/lib/persistence';
import { StorageStatus } from './AccountBoundary';
import { authRedirectUrl } from '@/lib/native';
import { AccountDeletionError, deleteCurrentAccount } from '@/lib/delete-account';
import { track } from '@/lib/analytics';
import { PublicLinks } from './PublicLinks';
import { closeAppDialog } from '@/lib/app-dialog';
import { BusyLabel, buttonClass, CARD, INPUT, LINK, LoaderArea } from './ui';

type Mode = 'signIn' | 'signUp' | 'reset';
const button = buttonClass('secondary', 'sm');
const input = `${INPUT} mt-1 font-normal`;
const textAction = `${LINK} text-xs`;
function authError(error: unknown): MessageKey {
  // A paused or failing server, a timeout or no network: say so, not "try again".
  if (isAuthRetryableFetchError(error)) return 'account.serverUnavailable';
  const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
  const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
  if (code === 'invalid_credentials') return 'account.invalidCredentials';
  if (code === 'signup_disabled' || code === 'email_provider_disabled') return 'account.signupDisabled';
  if (code === 'email_address_invalid' || code === 'email_address_not_authorized' || code === 'validation_failed') return 'account.emailInvalid';
  if (code === 'user_already_exists' || code === 'email_exists') return 'account.alreadyRegistered';
  if (code === 'email_not_confirmed') return 'account.unconfirmed';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') return 'account.rateLimited';
  if (code === 'weak_password' || code === 'same_password') return 'account.passwordRejected';
  // Includes a confirmation email the server could not send (500).
  if (typeof status === 'number' && (status === 0 || status >= 500)) return 'account.serverUnavailable';
  return 'account.authFailed';
}
export function AccountPanel() {
  const { t } = useT();
  const state = usePersistence();
  const recovery = useSyncExternalStore(subscribeRecovery, getRecoverySnapshot, getRecoveryServerSnapshot);
  const callbackError = useSyncExternalStore(subscribeRecovery, getCallbackError, getRecoveryServerSnapshot);
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  // The address a confirmation email went to: its page replaces the form.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const confirmDelete = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !state.userId || !state.online) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await deleteCurrentAccount(deletePassword, state.userId);
      track('account_deleted', {});
    }
    catch (error) { setError(error instanceof AccountDeletionError ? error.messageKey : 'account.deleteFailed'); }
    finally { setBusy(false); setDeletePassword(''); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const client = getSupabase();
    if (!client || busy) return;
    setError(null); setNotice(null);
    if ((mode === 'signUp' || recovery) && password !== confirmPassword) {
      setError('account.passwordMismatch'); return;
    }
    setBusy(true);
    try {
      const redirectTo = authRedirectUrl();
      if (recovery) {
        const result = await client.auth.updateUser({ password });
        if (result.error) throw result.error;
        finishRecovery(); setNotice('account.passwordUpdated');
      } else if (mode === 'signIn') {
        const result = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (result.error?.code === 'email_not_confirmed') {
          // Lead to the confirmation page, where the email can be sent again.
          setSentTo(email.trim()); setPassword(''); setError('account.unconfirmed'); return;
        }
        if (result.error) throw result.error;
        track('account_signed_in', {});
      } else if (mode === 'signUp') {
        const result = await client.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: redirectTo } });
        if (result.error) throw result.error;
        if (result.data.user && result.data.user.identities?.length === 0) {
          // Supabase answers an address that already has an account with a
          // user without identities and sends nothing: say so instead of
          // leaving someone to wait for an email.
          setMode('signIn'); setError('account.alreadyRegistered');
        } else {
          track('account_signed_up', {});
          if (!result.data.session) setSentTo(email.trim());
        }
      } else {
        const result = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo });
        if (result.error) throw result.error;
        setNotice('account.resetSent');
      }
      setPassword(''); setConfirmPassword('');
    } catch (error) { setError(authError(error)); }
    finally { setBusy(false); }
  };
  const resend = async () => {
    const client = getSupabase();
    if (!client || busy || !sentTo) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await client.auth.resend({ type: 'signup', email: sentTo, options: { emailRedirectTo: authRedirectUrl() } });
      if (result.error) throw result.error;
      setNotice('account.checkEmail.resent');
    } catch (error) { setError(authError(error)); }
    finally { setBusy(false); }
  };
  const leaveSent = (next: Mode) => {
    if (next === 'signUp') setEmail('');
    setMode(next); setSentTo(null); setError(null); setNotice(null);
  };
  const signOut = async () => {
    if (state.dirty && !window.confirm(t('account.discardWarning'))) return;
    setBusy(true); setError(null); setNotice(null); setSentTo(null);
    try { await signOutAccount(); }
    catch { setError('account.authFailed'); }
    finally { setBusy(false); }
  };
  const signedIn = !!state.userId && state.mode !== 'boot';
  return <div data-ui="AccountPanel" className="space-y-4">
    <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">{t('account.description')}</p>
    <StorageStatus />
    <div className={`${CARD} space-y-4 p-4`}>
    {!isAuthConfigured ? <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('account.unavailable')}</p> : <>
      {state.mode === 'boot' && !state.error && !recovery ? (
        // The session is not known yet: neither the sign-in form nor the account.
        <LoaderArea className="min-h-48" loader="size-6 text-[#43bd89]" delayed />
      ) : signedIn && !recovery ? <div className="space-y-3">
        <p className="break-all text-sm font-medium">{state.email}</p>
        {state.mode === 'choice' && <section className="space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <h3 className="text-sm font-medium">{t('account.firstLogin')}</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('account.importDescription')}</p>
          <div className="flex flex-wrap gap-2">
            <button className={button} disabled={busy || state.saving || state.dirty || !state.online} onClick={() => { void initializeAccount(true); }}>{t('account.importGuest')}</button>
            <button className={button} disabled={busy || state.saving || state.dirty || !state.online} onClick={() => { void initializeAccount(false); }}>{t('account.startFresh')}</button>
          </div>
        </section>}
        {/* Kept while the account loads, its words giving way to the Loader. */}
        {(state.mode === 'account' || state.mode === 'loading') && <button className={textAction} disabled={busy || !state.online || state.saving || state.mode === 'loading'} onClick={() => {
          if (!state.dirty || window.confirm(t('account.discardWarning'))) void reloadAccount();
        }}><BusyLabel busy={state.mode === 'loading' && !state.error}>{t('account.reload')}</BusyLabel></button>}
        <div><button className={button} disabled={busy || state.saving} onClick={() => { void signOut(); }}>{t('account.signOut')}</button></div>
        <section className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
          {deleting ? <form onSubmit={(event) => { void confirmDelete(event); }} className="space-y-3">
            <h3 className="text-sm font-medium">{t('account.delete')}</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('account.deleteWarning')}</p>
            <label className="block text-sm font-medium">{t('account.deletePassword')}
              <input type="password" autoComplete="current-password" required maxLength={1024} disabled={busy}
                value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} className={input} />
            </label>
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={busy || !state.online || !deletePassword} className={buttonClass('danger', 'sm')}><BusyLabel busy={busy}>{t('account.deleteConfirm')}</BusyLabel></button>
              <button type="button" className={textAction} disabled={busy} onClick={() => { setDeleting(false); setDeletePassword(''); setError(null); }}>{t('common.cancel')}</button>
            </div>
          </form> : <button type="button" disabled={busy || !state.online} className={buttonClass('danger', 'sm')} onClick={() => { setDeleting(true); setError(null); setNotice(null); }}>{t('account.delete')}</button>}
        </section>
      </div> : sentTo && !recovery ? <section data-ui="AccountPanel.checkEmail" className="space-y-3">
        <h3 className="text-sm font-medium">{t('account.checkEmail.title')}</h3>
        <p className="break-words text-sm">{t('account.checkEmail.sent', { email: sentTo })}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('account.checkEmail.open')}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('account.checkEmail.missing')}</p>
        <button type="button" className={button} disabled={busy || !state.online} onClick={() => { void resend(); }}><BusyLabel busy={busy}>{t('account.checkEmail.resend')}</BusyLabel></button>
        <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <button type="button" disabled={busy} className={textAction} onClick={() => leaveSent('signIn')}>{t('account.signIn')}</button>
          <button type="button" disabled={busy} className={textAction} onClick={() => leaveSent('signUp')}>{t('account.checkEmail.otherAddress')}</button>
        </div>
      </section> : <>
        {(recovery || mode !== 'signIn') && <h3 className="text-sm font-medium">{t(recovery ? 'account.newPassword' : `account.${mode}`)}</h3>}
        <form onSubmit={(event) => { void submit(event); }} className="space-y-3">
          {!recovery && <label className="block text-sm font-medium">{t('account.email')}
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className={input} />
          </label>}
          {(mode !== 'reset' || recovery) && <label className="block text-sm font-medium">{t('account.password')}
            <input type="password" autoComplete={mode === 'signIn' && !recovery ? 'current-password' : 'new-password'} minLength={mode === 'signIn' && !recovery ? undefined : 8} required value={password} onChange={(event) => setPassword(event.target.value)} className={input} />
          </label>}
          {(mode === 'signUp' || recovery) && <>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('account.passwordHint')}</p>
            <label className="block text-sm font-medium">{t('account.confirmPassword')}
              <input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className={input} />
            </label>
          </>}
          <button className={buttonClass('primary')} disabled={busy || !state.online || (state.mode === 'boot' && !state.error)}><BusyLabel busy={busy}>{t(recovery ? 'account.updatePassword' : `account.${mode}`)}</BusyLabel></button>
        </form>
        {!recovery && <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          {(['signIn', 'signUp', 'reset'] as const).filter((item) => item !== mode).map((item) => <button key={item} disabled={busy} className={textAction} onClick={() => {
            setMode(item); setPassword(''); setConfirmPassword(''); setError(null); setNotice(null);
          }}>{t(`account.${item}`)}</button>)}
        </div>}
        {(recovery || state.error === 'session') && <button className={textAction} disabled={busy} onClick={() => { void signOut(); }}>{t('account.signOut')}</button>}
      </>}
      {notice && <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400">{t(notice)}</p>}
      {(error || callbackError) && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{t(error ?? 'account.linkFailed')}</p>}
    </>}
    </div>
    <div className="px-1"><PublicLinks onNavigate={closeAppDialog} /></div>
  </div>;
}
