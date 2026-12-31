'use client';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { getSupabase, isAuthConfigured } from '@/lib/supabase';
import {
  finishRecovery, getAccountProviders, getAccountProvidersServerSnapshot, getCallbackError, getCallbackErrorServerSnapshot,
  getReauth, getReauthServerSnapshot, getRecoveryServerSnapshot, getRecoverySnapshot, setReauth, signOutAccount, subscribeRecovery,
} from '@/lib/account-session';
import { appleElsewhere, deletionMethod, OAuthCanceled, OAuthImpossible, oauthProviders, providerFailed, signInWithProvider, type OAuthProvider } from '@/lib/oauth';
import { OAuthButtons } from './OAuthButtons';
import { initializeAccount, reloadAccount, wouldLose } from '@/lib/persistence';
import { StorageStatus } from './AccountBoundary';
import { authRedirectUrl, isAndroidApp } from '@/lib/native';
import { SITE_URL } from '@/lib/site-metadata';
import { AccountDeletionError, deleteCurrentAccount } from '@/lib/delete-account';
import { track } from '@/lib/analytics';
import { PublicLinks } from './PublicLinks';
import { closeAppDialog } from '@/lib/app-dialog';
import { BusyLabel, buttonClass, CARD, ERROR_TEXT, GOOD_TEXT, GUIDE, INPUT_ROW, LoaderArea, TOUCH_TARGET } from './ui';

type Mode = 'signIn' | 'signUp' | 'reset';
const button = buttonClass('secondary');
const input = `${INPUT_ROW} mt-pair font-normal`;
/** Words for an action that should not draw the eye (Delete account). */
const quietAction = `${TOUCH_TARGET} press-dim text-read text-faint underline underline-offset-4 hover:text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-500 disabled:opacity-50`;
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
/** In the Android app what is said below a long form comes into view: Google's sheet closes over its top, and the words may be under the fold. */
const reveal = (words: HTMLElement | null) => { if (words && isAndroidApp()) words.scrollIntoView({ block: 'nearest' }); };

export function AccountPanel() {
  const { t } = useT();
  const state = usePersistence();
  const recovery = useSyncExternalStore(subscribeRecovery, getRecoverySnapshot, getRecoveryServerSnapshot);
  const callbackError = useSyncExternalStore(subscribeRecovery, getCallbackError, getCallbackErrorServerSnapshot);
  const accountProviders = useSyncExternalStore(subscribeRecovery, getAccountProviders, getAccountProvidersServerSnapshot);
  const reauthState = useSyncExternalStore(subscribeRecovery, getReauth, getReauthServerSnapshot);
  const [mode, setMode] = useState<Mode>('signIn');
  // The address, kept across the form's modes and the confirmation page.
  // The fields themselves are uncontrolled and read on submit, so a value
  // a password manager fills without a typing event is the one sent.
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  // The address a confirmation email went to: its page replaces the form.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [deletingChosen, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  // The provider whose sheet or page is open.
  const [pending, setPending] = useState<OAuthProvider | null>(null);
  const providers = oauthProviders();
  // A Google or Apple account confirms its deletion by signing in again.
  const deleteWith = deletionMethod(accountProviders);
  const reauth = reauthState && reauthState.userId === state.userId && reauthState.provider === deleteWith ? reauthState : null;
  // Back from that sign-in, the deletion is where it was left.
  const deleting = deletingChosen || !!reauth;
  const cancelDelete = () => { setDeleting(false); setDeletePassword(''); setError(null); setReauth(null); };
  const confirmDelete = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !state.userId || !state.online) return;
    if (deleteWith === 'website' || (deleteWith !== 'password' && !reauth)) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await deleteCurrentAccount(deleteWith === 'password' ? { password: deletePassword } : { provider: deleteWith, appleCode: reauth?.appleCode }, state.userId);
      setReauth(null);
      track('account_deleted', {});
    }
    catch (error) {
      const key = error instanceof AccountDeletionError ? error.messageKey : 'account.deleteFailed';
      if (key === 'account.deleteReauthExpired') setReauth(null);
      setError(key);
    }
    finally { setBusy(false); setDeletePassword(''); }
  };
  const withProvider = async (provider: OAuthProvider, purpose: 'signIn' | 'delete') => {
    if (busy) return;
    setBusy(true); setPending(provider); setError(null); setNotice(null);
    try {
      const userId = purpose === 'delete' ? state.userId : null;
      // On the web the page leaves here, and this does not return.
      const result = await signInWithProvider(provider, purpose, userId);
      if (purpose === 'signIn') track('account_signed_in', { method: provider });
      else if (result.session.user.id !== userId) setError('account.deleteSession');
      else setReauth({ provider, userId: result.session.user.id, at: Date.now(), appleCode: result.appleCode });
    } catch (error) {
      if (error instanceof OAuthCanceled) {
        // iOS asks first, in words of its own, and is closed on purpose; Android's sheet also goes by a touch beside it.
        if (isAndroidApp()) setNotice('account.googleClosed');
      } else if (error instanceof OAuthImpossible) setError(error.messageKey);
      else setError(isAuthRetryableFetchError(error) ? 'account.serverUnavailable' : providerFailed());
    } finally { setBusy(false); setPending(null); }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const client = getSupabase();
    if (!client || busy) return;
    const form = event.currentTarget;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
    const email = (field('email')?.value ?? '').trim();
    const password = field('password')?.value ?? '';
    const confirmPassword = field('confirm-password')?.value ?? '';
    if (field('email')) setEmail(email);
    const clearPasswords = () => {
      for (const name of ['password', 'confirm-password']) { const input = field(name); if (input) input.value = ''; }
    };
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
        const result = await client.auth.signInWithPassword({ email, password });
        if (result.error?.code === 'email_not_confirmed') {
          // Lead to the confirmation page, where the email can be sent again.
          setSentTo(email); setError('account.unconfirmed'); return;
        }
        if (result.error) throw result.error;
        track('account_signed_in', { method: 'password' });
      } else if (mode === 'signUp') {
        const result = await client.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
        if (result.error) throw result.error;
        if (result.data.user && result.data.user.identities?.length === 0) {
          // Supabase answers an address that already has an account with a
          // user without identities and sends nothing: say so instead of
          // leaving someone to wait for an email.
          setMode('signIn'); setError('account.alreadyRegistered');
        } else {
          track('account_signed_up', { method: 'password' });
          if (!result.data.session) setSentTo(email);
        }
      } else {
        const result = await client.auth.resetPasswordForEmail(email, { redirectTo });
        if (result.error) throw result.error;
        setNotice('account.resetSent');
      }
      clearPasswords();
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
    // What waits stays on this device under their id; without room for it, it would be lost.
    if (wouldLose() && !window.confirm(t('account.discardWarning'))) return;
    setBusy(true); setError(null); setNotice(null); setSentTo(null);
    try { await signOutAccount(); }
    catch { setError('account.authFailed'); }
    finally { setBusy(false); }
  };
  const signedIn = !!state.userId && state.mode !== 'boot';
  return <div data-ui="AccountPanel" className="space-y-area">
    <p className={`px-pair ${GUIDE}`}>{t('account.description')}</p>
    <StorageStatus />
    <div className={`${CARD} space-y-area p-surface`}>
    {!isAuthConfigured ? <p className="text-read text-secondary">{t('account.unavailable')}</p> : <>
      {state.mode === 'boot' && !state.error && !recovery ? (
        // The session is not known yet: neither the sign-in form nor the account.
        <LoaderArea className="min-h-48" loader="size-6 text-[#43bd89]" delayed />
      ) : signedIn && !recovery ? <div className="space-y-part">
        <p data-private className="break-all text-read font-medium">{state.email}</p>
        {state.mode === 'choice' && <section className="space-y-part border-t border-zinc-200 pt-part dark:border-zinc-800">
          <h3 className="text-read font-medium">{t('account.firstLogin')}</h3>
          <p className={GUIDE}>{t('account.importDescription')}</p>
          <div className="flex flex-wrap gap-item pointer-coarse:gap-y-part">
            <button className={button} disabled={busy || state.saving || state.dirty || !state.online} onClick={() => { void initializeAccount(true); }}>{t('account.importGuest')}</button>
            <button className={button} disabled={busy || state.saving || state.dirty || !state.online} onClick={() => { void initializeAccount(false); }}>{t('account.startFresh')}</button>
          </div>
        </section>}
        {/* Kept while the account loads, its words giving way to the Loader. */}
        <div className="flex flex-wrap gap-item pointer-coarse:gap-y-part">
        {(state.mode === 'account' || state.mode === 'loading') && <button className={button} disabled={busy || !state.online || state.saving || state.refreshing || (state.mode === 'loading' && !state.error)} onClick={() => { void reloadAccount(); }}><BusyLabel busy={state.refreshing || (state.mode === 'loading' && !state.error)}>{t('account.reload')}</BusyLabel></button>}
        <button className={button} disabled={busy || state.saving} onClick={() => { void signOut(); }}>{t('account.signOut')}</button>
        </div>
        {/* Deleting is kept apart from Sign out, below a wide gap, and asked
            for by quiet words; the danger colour waits for the confirmation. */}
        <section data-ui="AccountPanel.delete" className="mt-group border-t border-zinc-200 pt-part dark:border-zinc-800">
          {deleting ? <form onSubmit={(event) => { void confirmDelete(event); }} className="space-y-part">
            <h3 className="text-read font-medium">{t('account.delete')}</h3>
            {deleteWith === 'website' ? <p className="text-read text-secondary">{t('account.deleteOnWebsite')}</p> : <p className="text-read text-secondary">{t('account.deleteWarning')}</p>}
            {deleteWith === 'password' && state.email && <input type="email" name="email" autoComplete="username" value={state.email} readOnly hidden />}
            {deleteWith === 'website' ? null : deleteWith === 'password' ? <label className="block text-read font-medium">{t('account.deletePassword')}
              <input type="password" id="account-delete-password" name="password" autoComplete="current-password" required maxLength={1024} disabled={busy}
                value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} className={input} />
            </label> : reauth ? <p role="status" className={`text-read ${GOOD_TEXT}`}>{t('account.deleteReauthDone')}</p> : <>
              <p className={GUIDE}>{t('account.deleteReauth', { provider: deleteWith === 'google' ? 'Google' : 'Apple' })}</p>
              <OAuthButtons providers={[deleteWith]} busy={busy} pending={pending} disabled={!state.online} onSelect={(provider) => { void withProvider(provider, 'delete'); }} />
            </>}
            <div className="flex flex-wrap gap-part">
              {deleteWith === 'website' ? <a href={`${SITE_URL}/account`} target="_blank" rel="noreferrer" className={button}>{t('account.openWebsite')}</a>
                : <button type="submit" disabled={busy || !state.online || (deleteWith === 'password' ? !deletePassword : !reauth)} className={buttonClass('danger')}><BusyLabel busy={busy && !pending}>{t('account.deleteConfirm')}</BusyLabel></button>}
              <button type="button" className={button} disabled={busy} onClick={cancelDelete}>{t('common.cancel')}</button>
            </div>
          </form> : <button type="button" disabled={busy || !state.online} className={quietAction} onClick={() => { setDeleting(true); setError(null); setNotice(null); }}>{t('account.delete')}</button>}
        </section>
      </div> : sentTo && !recovery ? <section data-ui="AccountPanel.checkEmail" className="space-y-part">
        <h3 className="text-read font-medium">{t('account.checkEmail.title')}</h3>
        <p className="break-words text-read">{t('account.checkEmail.sent', { email: sentTo })}</p>
        <p className={GUIDE}>{t('account.checkEmail.open')}</p>
        <p className={GUIDE}>{t('account.checkEmail.missing')}</p>
        <button type="button" className={button} disabled={busy || !state.online} onClick={() => { void resend(); }}><BusyLabel busy={busy}>{t('account.checkEmail.resend')}</BusyLabel></button>
        <div className="flex flex-wrap gap-item pointer-coarse:gap-y-part border-t border-zinc-200 pt-part dark:border-zinc-800">
          <button type="button" disabled={busy} className={button} onClick={() => leaveSent('signIn')}>{t('account.signIn')}</button>
          <button type="button" disabled={busy} className={button} onClick={() => leaveSent('signUp')}>{t('account.checkEmail.otherAddress')}</button>
        </div>
      </section> : <>
        {(recovery || mode !== 'signIn') && <h3 className="text-read font-medium">{t(recovery ? 'account.newPassword' : `account.${mode}`)}</h3>}
        {!recovery && mode !== 'reset' && providers.length > 0 && <>
          <OAuthButtons providers={providers} busy={busy} pending={pending} disabled={!state.online || (state.mode === 'boot' && !state.error)}
            onSelect={(provider) => { void withProvider(provider, 'signIn'); }} />
          <div className="flex items-center gap-part text-note text-faint" aria-hidden="true">
            <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />{t('account.or')}<span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
          </div>
        </>}
        {/* Not disabled for lack of a connection: the browser can be wrong
            about that, and a press that gets no answer says so.
            One form per mode (its own key), so a password manager reads sign
            in, sign up, reset and a new password as different forms. The
            address is the login's username; a new password is saved under
            the signed-in address, given in a hidden field. */}
        <form key={recovery ? 'recovery' : mode} id={`account-${recovery ? 'recovery' : mode}`} onSubmit={(event) => { void submit(event); }} className="space-y-part">
          {!recovery ? <label className="block text-read font-medium">{t('account.email')}
            <input type="email" id="account-email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required defaultValue={email} onChange={(event) => setEmail(event.target.value)} className={input} />
          </label> : state.email && <input type="email" name="email" autoComplete="username" value={state.email} readOnly hidden />}
          {(mode !== 'reset' || recovery) && <label className="block text-read font-medium">{t('account.password')}
            <input type="password" id="account-password" name="password" autoComplete={mode === 'signIn' && !recovery ? 'current-password' : 'new-password'} minLength={mode === 'signIn' && !recovery ? undefined : 8} required className={input} />
          </label>}
          {(mode === 'signUp' || recovery) && <>
            <p className="text-read text-secondary">{t('account.passwordHint')}</p>
            <label className="block text-read font-medium">{t('account.confirmPassword')}
              <input type="password" id="account-confirm-password" name="confirm-password" autoComplete="new-password" minLength={8} required className={input} />
            </label>
          </>}
          <button className={`${buttonClass('primary', 'row')} w-full`} disabled={busy || (state.mode === 'boot' && !state.error)}><BusyLabel busy={busy && !pending}>{t(recovery ? 'account.updatePassword' : `account.${mode}`)}</BusyLabel></button>
        </form>
        {!recovery && mode !== 'reset' && appleElsewhere() && <p data-ui="AccountPanel.appleElsewhere" className="text-read text-secondary">{t('account.appleElsewhere', { reset: t('account.reset') })}</p>}
        {!recovery && <div className="flex flex-wrap gap-item pointer-coarse:gap-y-part border-t border-zinc-200 pt-part dark:border-zinc-800">
          {(['signIn', 'signUp', 'reset'] as const).filter((item) => item !== mode).map((item) => <button key={item} disabled={busy} className={button} onClick={() => {
            setMode(item); setError(null); setNotice(null);
          }}>{t(`account.${item}`)}</button>)}
        </div>}
        {(recovery || state.error === 'session') && <button className={button} disabled={busy} onClick={() => { void signOut(); }}>{t('account.signOut')}</button>}
      </>}
      {notice && <p key={notice} ref={reveal} role="status" className={`text-read ${notice === 'account.googleClosed' ? 'text-secondary' : GOOD_TEXT}`}>{t(notice)}</p>}
      {(error || callbackError) && <p key={error ?? callbackError} ref={reveal} role="alert" className={`text-read ${ERROR_TEXT}`}>{t(error ?? callbackError ?? 'account.linkFailed')}</p>}
    </>}
    </div>
    <div className="px-pair"><PublicLinks onNavigate={closeAppDialog} /></div>
  </div>;
}
