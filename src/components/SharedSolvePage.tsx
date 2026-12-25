'use client';

import Link from '@/components/LocaleLink';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import { decodePracticeLink, type SharedAttempt } from '@/lib/practice-link';
import { sharedResult, SHOWN_HOLDING } from '@/lib/practice-share';
import { setOpenedLink } from '@/lib/share-link/opened-link';
import { decodeSolveLink } from '@/lib/solve/solve-link';
import { AccountGate } from './AccountBoundary';
import { PracticeResultView } from './PracticeResult';
import { SolveFrame } from './SolveScreens';
import { SolveScale } from './SolveScale';
import { TryAgain } from './SolveRecordPage';
import { SolveResult } from './SolveScreens';
import { buttonClass } from './ui';

/**
 * In place of a shared solve, with the way to the top page: `broken`, a link
 * that cannot be read or is not there; `unavailable`, a short link while the
 * database does not answer, to be tried again.
 */
export function SharedLinkNote({ kind }: { kind: 'broken' | 'unavailable' }) {
  const { t } = useT();
  return (
    <div data-ui={`SharedSolvePage.${kind}`} className="flex flex-col items-center gap-4 py-16 text-center">
      <p className="max-w-sm text-sm leading-5 text-zinc-500 dark:text-zinc-400">{t(kind === 'broken' ? 'solve.link.broken' : 'solve.link.unavailable')}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {kind === 'unavailable' && <button type="button" onClick={() => window.location.reload()} className={buttonClass('primary')}>{t('solve.link.reload')}</button>}
        <Link href="/" className={buttonClass('secondary')}>{t('solve.link.home')}</Link>
      </div>
    </div>
  );
}

/**
 * A solve shared as a link, for anyone to look at: /s?d=…, the solve in the
 * link itself (solve-link.ts), or a short one (`short`), read by its page
 * from the database (app/s/[id]). Its result as its own screens show it
 * (SolveResult), with nothing to change (no +2, DNF, star or delete).
 * Try again starts the viewer's own solve of its kind from its scramble.
 * A link that cannot be read says so, with the way to the top page.
 */
export function SharedSolvePage(props: { data: string | null; short?: boolean }) {
  // The viewer's settings are the account's when signed in.
  return <AccountGate><SharedSolve {...props} /></AccountGate>;
}

function SharedSolve({ data, short = false }: { data: string | null; short?: boolean }) {
  const { t } = useT();
  const mounted = useMounted();
  const record = useMemo(() => decodeSolveLink(data), [data]);
  const attempt = useMemo(() => (record ? null : decodePracticeLink(data)), [record, data]);
  const mode = record?.event ?? null;
  const practice = attempt?.practice ?? null;
  useEffect(() => {
    if (mode) track('solve_link_viewed', { mode, short_link: short });
    else if (practice) track('solve_link_viewed', { kind: 'practice', practice, short_link: short });
  }, [mode, practice, short]);
  // For the header's title, which a short link's address does not give.
  useLayoutEffect(() => {
    if (!short) return;
    setOpenedLink(data);
    return () => setOpenedLink(null);
  }, [short, data]);
  // The viewer's settings (the cube held as theirs for a solve timed by hand) are known in the browser only.
  if (!mounted) return null;
  if (attempt) return <SharedPracticeAttempt attempt={attempt} />;
  if (!record) return <SharedLinkNote kind="broken" />;
  return (
    <div data-ui="SharedSolvePage" className="contents">
      <SolveResult record={record} label={t('solve.link.name')} scrambleAction={<TryAgain mode={record.event} record={record} from="link" />} />
    </div>
  );
}

/**
 * A practice attempt shared as a link: its result as the practice showed
 * it, to look at only; under its figures, the way to practise the case
 * (its page, where Timer starts the viewer's own practice of it).
 */
function SharedPracticeAttempt({ attempt }: { attempt: SharedAttempt }) {
  const { t } = useT();
  const result = useMemo(() => sharedResult(attempt), [attempt]);
  return (
    <div data-ui="SharedPracticePage" className="contents">
      <SolveScale value>
        <SolveFrame label={t('practice.link.name')} className="wide:max-w-6xl" cube={null} cubeSize="hidden"
          head={<PracticeResultView practice={attempt.practice} holding={SHOWN_HOLDING} result={result}
            actions={<Link href={`/${attempt.practice}/${encodeURIComponent(attempt.caseId)}`} className={buttonClass('primary')}>{t('practice.link.practise')}</Link>} />} />
      </SolveScale>
    </div>
  );
}
