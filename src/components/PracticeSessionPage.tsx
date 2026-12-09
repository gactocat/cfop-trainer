'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useSyncExternalStore } from 'react';
import { usePracticeHolding } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import type { PracticeResult } from '@/lib/practice-log';
import { practicePageOf, type PracticePage } from '@/lib/practice-pages';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { usePracticeSession } from './KeptScreen';
import { PracticeResultView } from './PracticeResult';
import { SessionStats } from './SessionStats';
import { SolveFrame } from './SolveScreens';
import { SolveScale } from './SolveScale';
import { PracticeShareButton } from './SolveShare';
import { StripPortal, useSideStrip } from './SideStrip';
import { CARD, ChevronIcon, LABEL } from './ui';
import { formatTps } from '@/lib/shown-time';

/** The query key naming the attempt opened from the session (its key in the session's log). */
export const ATTEMPT_PARAM = 'attempt';

/**
 * This session's attempts, the latest first, a row each (the case, the
 * time and TPS) that opens it as its result
 * (`?attempt=`).
 */
function SessionAttempts({ results }: { results: readonly PracticeResult[] }) {
  const { t } = useT();
  const pathname = usePathname();
  const query = useSearchParams();
  if (results.length === 0) return null;
  const hrefOf = (key: number) => {
    const params = new URLSearchParams(query.toString());
    params.set(ATTEMPT_PARAM, String(key));
    return `${pathname}?${params.toString()}`;
  };
  return (
    <section data-ui="SessionAttempts" aria-label={t('practice.session.attempts')} className={`w-full ${CARD} p-4 text-sm`}>
      <h3 className={`mb-2 ${LABEL}`}>{t('practice.session.attempts')}</h3>
      <ol className="-mx-2 divide-y divide-zinc-100 dark:divide-zinc-800">
        {results.map((result) => (
          <li key={result.key}>
            <Link href={hrefOf(result.key)} data-ui="SessionAttempts.row"
              className="flex min-h-11 items-center gap-3 rounded-md px-2 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
              <span className="min-w-0 flex-1 truncate text-zinc-700 dark:text-zinc-200">{result.name}</span>
              <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">{formatTimerTime(result.seconds * 1000)}</span>
              <span className="w-[9ch] shrink-0 whitespace-nowrap text-right font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{result.tps == null ? '-' : `${formatTps(result.tps)} TPS`}</span>
              <ChevronIcon className="size-4 shrink-0 text-zinc-400" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** One attempt of the session as its result showed it, Share at the top right over the algorithm's panel. */
function SessionAttempt({ page, result }: { page: PracticePage; result: PracticeResult }) {
  const { t } = useT();
  const holding = usePracticeHolding(page.practice);
  // Share at the top right, or down iPhone Duo's side strip.
  const strip = useSideStrip();
  useEffect(() => {
    track('practice_attempt_viewed', { practice: page.practice, scope: page.kind });
  }, [page.practice, page.kind]);
  return (
    <SolveScale value>
      {strip && (
        <StripPortal order="share">
          <PracticeShareButton result={result} practice={page.practice} holding={holding} from="session" size="icon" />
        </StripPortal>
      )}
      <SolveFrame label={t('practice.screen.result')} className="wide:max-w-6xl" cube={null} cubeSize="hidden"
        head={<PracticeResultView practice={page.practice} holding={holding} result={result}
          corner={strip ? undefined : <PracticeShareButton result={result} practice={page.practice} holding={holding} from="session" size="sm" />} />} />
    </SolveScale>
  );
}

function SessionBody({ page, results }: { page: PracticePage | null; results: readonly PracticeResult[] }) {
  const key = useSearchParams().get(ATTEMPT_PARAM);
  const opened = key === null ? undefined : results.find((r) => String(r.key) === key);
  if (page && opened) return <SessionAttempt page={page} result={opened} />;
  return (
    // Grown on a large window as the practice's screens are (globals.css, --solve-zoom).
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 large:[zoom:var(--solve-zoom)]">
      <SessionStats results={results} heading={false} />
      <SessionAttempts results={results} />
    </div>
  );
}

// A practice's session, a page under it (/pll/random/session): this
// session's figures and each case's, then its attempts, read from the
// practice kept behind it (KeptScreen). The figures are this session's only;
// every attempt is also recorded to its algorithm's times.
// An attempt opened (?attempt=<key>) is shown as its result was, with Share.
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
    <Suspense fallback={null}>
      <SessionBody page={page} results={snapshot?.results ?? []} />
    </Suspense>
  );
}
