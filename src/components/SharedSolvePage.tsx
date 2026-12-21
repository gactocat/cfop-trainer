'use client';

import Link from '@/components/LocaleLink';
import { useEffect, useMemo } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import { decodePracticeLink, type SharedAttempt } from '@/lib/practice-link';
import { sharedResult, SHOWN_HOLDING } from '@/lib/practice-share';
import { decodeSolveLink } from '@/lib/solve/solve-link';
import { PracticeResultView } from './PracticeResult';
import { SolveFrame } from './SolveScreens';
import { SolveScale } from './SolveScale';
import { TryAgain } from './SolveRecordPage';
import { SolveResult } from './SolveScreens';
import { buttonClass } from './ui';

/**
 * A solve shared as a link (/s?d=…, solve-link.ts), for anyone to look at:
 * its result as its own screens show it (SolveResult), with nothing to
 * change (no +2, DNF, star or delete) and nothing read from any database.
 * Try again starts the viewer's own solve of its kind from its scramble.
 * A link that cannot be read says so, with the way to the top page.
 */
export function SharedSolvePage({ data }: { data: string | null }) {
  const { t } = useT();
  const mounted = useMounted();
  const record = useMemo(() => decodeSolveLink(data), [data]);
  const attempt = useMemo(() => (record ? null : decodePracticeLink(data)), [record, data]);
  const mode = record?.event ?? null;
  const practice = attempt?.practice ?? null;
  useEffect(() => {
    if (mode) track('solve_link_viewed', { mode });
    else if (practice) track('solve_link_viewed', { kind: 'practice', practice });
  }, [mode, practice]);
  // The viewer's settings (the cube held as theirs for a solve timed by hand) are known in the browser only.
  if (!mounted) return null;
  if (attempt) return <SharedPracticeAttempt attempt={attempt} />;
  if (!record) {
    return (
      <div data-ui="SharedSolvePage.broken" className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="max-w-sm text-sm leading-5 text-zinc-500 dark:text-zinc-400">{t('solve.link.broken')}</p>
        <Link href="/" className={buttonClass('secondary')}>{t('solve.link.home')}</Link>
      </div>
    );
  }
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
