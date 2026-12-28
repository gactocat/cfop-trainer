'use client';

import { useEffect } from 'react';
import { usePathname } from '@/hooks/useAppNavigation';
import { isGoogleReturn, noteSignedInPage } from '@/lib/google-return';
import { LandingPage } from './LandingPage';
import { LoaderArea } from './ui';

/**
 * Back from Google's sign-in on the web (lib/google-return.ts): the Loader
 * while the session is made (lib/account-session.ts), then /account's page
 * in its place. The address is /account by then, also when this entry of the
 * history is come back to.
 */
export function GoogleReturn() {
  const working = isGoogleReturn(usePathname());
  useEffect(() => { if (!working) noteSignedInPage(); }, [working]);
  return working ? <LoaderArea page loader="size-6 text-[#43bd89]" delayed /> : <LandingPage />;
}
