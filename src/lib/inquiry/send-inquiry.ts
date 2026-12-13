// Sends the contact form to the website's /api/inquiry (the iOS app has no
// server of its own), with the account's access token when signed in so
// the database can tell which account sent it. The form is shown only once
// NEXT_PUBLIC_INQUIRY_FORM is 1 (after the database has its table); until
// then the contact entry leads to the support page's email address.

import type { InquiryRequest } from '@/lib/inquiry/inquiry';
import { getPersistenceSnapshot } from '@/lib/persistence';
import { getSupabase } from '@/lib/supabase';

export const INQUIRY_FORM_ON = process.env.NEXT_PUBLIC_INQUIRY_FORM === '1';
/** Where the settings' Contact row leads. */
export const CONTACT_PATH = INQUIRY_FORM_ON ? '/contact' : '/support';
export const SUPPORT_EMAIL = 'gactocat@gmail.com';

// NEXT_PUBLIC_INQUIRY_ENDPOINT points a local build (the iOS simulator's) at a local server.
const ENDPOINT = process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT
  || (process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? 'https://cfop.app/api/inquiry' : '/api/inquiry');

export type SendResult = 'sent' | 'limit' | 'offline' | 'failed';

async function accessToken(refresh = false): Promise<string | null> {
  if (!getPersistenceSnapshot().userId) return null;
  const auth = getSupabase()?.auth;
  if (!auth) return null;
  const { data } = refresh ? await auth.refreshSession() : await auth.getSession();
  return data.session?.access_token ?? null;
}

export async function sendInquiry(inquiry: InquiryRequest): Promise<SendResult> {
  const post = async (token: string | null) => fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(inquiry),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  try {
    const token = await accessToken().catch(() => null);
    let response = await post(token);
    // An expired session: once more with a fresh one.
    if (response.status === 401 && token) response = await post(await accessToken(true).catch(() => null));
    if (response.ok) return 'sent';
    if (response.status === 429) return 'limit';
    return 'failed';
  } catch {
    return typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed';
  }
}
