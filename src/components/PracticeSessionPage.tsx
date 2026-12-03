'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { track } from '@/lib/analytics';
import { practicePageOf } from '@/lib/practice-pages';
import { usePracticeSession } from './KeptScreen';
import { SessionStats } from './SessionStats';

// A practice's session, a page under it (/pll/random/session): this
// session's figures and each case's, read from the practice kept behind it
// (KeptScreen). Random practice keeps them for the session only; a case's
// practice also records its times to the algorithm.
export function PracticeSessionPage() {
  const session = usePracticeSession();
  const page = practicePageOf(usePathname() ?? '');
  const practice = page?.practice;
  const scope = page?.kind;
  useEffect(() => {
    if (practice && scope) track('practice_session_viewed', { practice, scope });
  }, [practice, scope]);
  const log = session?.log;
  const snapshot = useSyncExternalStore(
    (listener) => log?.subscribe(listener) ?? (() => {}),
    () => log?.getSnapshot() ?? null,
    () => null,
  );
  return (
    <SessionStats
      results={snapshot?.results ?? []}
      heading={false}
      // Grown on a large window as the practice's screens are (globals.css, --solve-zoom).
      className="mx-auto max-w-2xl large:[zoom:var(--solve-zoom)]"
    />
  );
}
