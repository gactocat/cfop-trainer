'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';
import { useEffect } from 'react';
import { usePathname } from '@/hooks/useAppNavigation';
import { startAnalytics } from '@/lib/analytics';
import { isGoogleReturn } from '@/lib/google-return';
import { isSharedPage, SHARED_PAGE, withoutShareLinkIds } from '@/lib/share-link/share-link';

// Page views only, reported as origin and path. The query and hash are
// dropped: the account page receives sign-in tokens in its hash, and the
// script otherwise sends location.href as it is. A short share link's page
// is /s, as the long one's is. Google's return is not a page of its own: it
// goes on to /account, which is counted.
function pageViewWithoutQuery(event: BeforeSendEvent): BeforeSendEvent | null {
  if (event.type !== 'pageview') return null;
  const url = new URL(event.url);
  if (isGoogleReturn(url.pathname)) return null;
  url.search = '';
  url.hash = '';
  return { ...event, url: withoutShareLinkIds(url.href) };
}

// Vercel Web Analytics for the website: cookie-less page views. The iOS
// export leaves it out, so the app's privacy declaration stays as it is.
// In development the library logs page views to the console instead of
// sending them. PostHog (lib/analytics.ts) starts here too, on the website
// only, and decides itself whether it may send.
export function WebAnalytics() {
  // Its page and route as the long link's: the library sends the route (/s/[id]) beside the address.
  const shared = isSharedPage(usePathname());
  if (process.env.NEXT_PUBLIC_NATIVE_APP === '1') return null;
  return <><Analytics beforeSend={pageViewWithoutQuery} {...(shared ? { route: SHARED_PAGE, path: SHARED_PAGE } : {})} /><ProductAnalytics /></>;
}

function ProductAnalytics() {
  useEffect(() => { startAnalytics(); }, []);
  return null;
}
