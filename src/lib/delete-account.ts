import type { MessageKey } from '@/i18n/messages';
import { getSupabase } from '@/lib/supabase';
import { signOutAccount } from '@/lib/account-session';
import { forgetAccount, getPersistenceSnapshot, lockSession } from '@/lib/persistence';

export class AccountDeletionError extends Error {
  readonly messageKey: MessageKey;
  constructor(messageKey: MessageKey) { super(messageKey); this.messageKey = messageKey; }
}

// The password, or a fresh sign-in with Google or Apple (Apple's tokens are
// revoked: from the app, its authorization code; on the web, the tokens
// Supabase handed back with the session).
export type DeletionConfirmation = { password: string } | { provider: 'google' | 'apple'; appleCode?: string };

export async function deleteCurrentAccount(confirmation: DeletionConfirmation, expectedUserId: string) {
  const client = getSupabase();
  if (!client) throw new AccountDeletionError('account.unavailable');
  const { data, error } = await client.auth.getSession();
  if (error || !data.session || data.session.user.id !== expectedUserId || getPersistenceSnapshot().userId !== expectedUserId) {
    throw new AccountDeletionError('account.deleteSession');
  }
  const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/delete-account`, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(45000),
    headers: {
      'Content-Type': 'application/json', apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({ confirm: true, ...('password' in confirmation ? { password: confirmation.password } : confirmation.provider === 'apple' ? {
      apple: confirmation.appleCode ? { code: confirmation.appleCode }
        : data.session.provider_refresh_token ? { refreshToken: data.session.provider_refresh_token }
        : data.session.provider_token ? { accessToken: data.session.provider_token } : {},
    } : {}) }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    const key = result.code === 'password_invalid' ? 'account.deletePasswordWrong'
      : result.code === 'reauthentication_required' ? 'account.deleteReauthExpired'
      : response.status === 401 ? 'account.deleteSession'
      : response.status === 429 ? 'account.rateLimited' : 'account.deleteFailed';
    throw new AccountDeletionError(key);
  }
  if (getPersistenceSnapshot().userId !== expectedUserId) return;
  // Nothing of it stays on this device, waiting changes included.
  await forgetAccount();
  await import('@/lib/solve-store').then(({ settleWaitingSolves }) => settleWaitingSolves(expectedUserId, 'drop')).catch(() => {});
  try { await signOutAccount(); }
  catch {
    lockSession();
    throw new AccountDeletionError('account.deleteCleanup');
  }
}
