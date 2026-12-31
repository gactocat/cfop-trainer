'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';
import { useEffect } from 'react';
import { usePathname } from '@/hooks/useAppNavigation';
import { startAnalytics } from '@/lib/analytics';
import { isGoogleReturn } from '@/lib/google-return';
import { countedPage } from '@/lib/counted-page';
import { isSharedPage, SHARED_PAGE } from '@/lib/share-link/share-link';
import { SOLVE_STATS_PATH } from '@/lib/solve/solve-pages';

// Page views only, reported as origin and path. The query and hash are
// dropped: the account page receives sign-in tokens in its hash, and the
// script otherwise sends location.href as it is. A short share link's page
// is /s, as the long one's is, and Stats under Full Solve /stats. Google's return is not a page of its own: it
// goes on to /account, which is counted.
function pageViewWithoutQuery(event: BeforeSendEvent): BeforeSendEvent | null {
  if (event.type !== 'pageview') return null;
  const url = new URL(event.url);
  if (isGoogleReturn(url.pathname)) return null;
  url.search = '';
  url.hash = '';
  return { ...event, url: countedPage(url.href) };
}

// Vercel Web Analytics for the website: cookie-less page views. The iOS
// export leaves it out, so the app's privacy declaration stays as it is.
// In development the library logs page views to the console instead of
// sending them. PostHog (lib/analytics.ts) starts here too, on the website
// only, and decides itself whether it may send.
export function WebAnalytics() {
  // A short link's page and route as the long link's, and Stats' under Full Solve as Stats': the library sends the route (/s/[id]) beside the address.
  const pathname = usePathname();
  const page = isSharedPage(pathname) ? SHARED_PAGE : pathname === SOLVE_STATS_PATH ? '/stats' : null;
  if (process.env.NEXT_PUBLIC_NATIVE_APP === '1') return null;
  return <><Analytics beforeSend={pageViewWithoutQuery} {...(page ? { route: page, path: page } : {})} /><ProductAnalytics /></>;
}

function ProductAnalytics() {
  useEffect(() => { startAnalytics(); }, []);
  return null;
}
