'use client';

import Link from '@/components/LocaleLink';
import { useT } from '@/hooks/useT';
import { NeighbourIcon } from './ui';

/** A record beside the one shown: where it opens, its time with its unit ("12.345s") and when it was recorded. */
export interface NeighbourRecord {
  href: string;
  time: string;
  when: string;
}

/**
 * Links to the records beside this one in its list, in a row of their own
 * at the top of the result, over when it was recorded: the one under it
 * (older, in the list's newest-first order) at the left and the one over
 * it (newer) at the right, each its time (with its unit) over when, small. They do not wrap
 * round: at an end there is only the one side, and the newest (a solve's
 * result) has only the older. Quiet text with NeighbourIcon, centred on
 * the two lines, not buttons, so they do not read as the result's Next (a new solve).
 */
export function RecordNeighbours({ older, newer }: {
  older: NeighbourRecord | null;
  newer: NeighbourRecord | null;
}) {
  const { t } = useT();
  if (!older && !newer) return null;
  const link = (record: NeighbourRecord, side: 'older' | 'newer') => (
    <Link href={record.href}
      aria-label={t(side === 'older' ? 'recordNav.older' : 'recordNav.newer', { time: record.time, when: record.when })}
      className={`press-dim inline-flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-zinc-500 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-zinc-400 dark:hover:text-zinc-100 ${side === 'newer' ? 'flex-row-reverse text-right' : ''}`}>
      <NeighbourIcon side={side === 'older' ? 'previous' : 'next'} />
      <span aria-hidden translate="no" className={`flex min-w-0 flex-col ${side === 'newer' ? 'items-end' : 'items-start'}`}>
        <span className="font-mono text-xs leading-4 font-semibold tabular-nums text-zinc-700 dark:text-zinc-300">{record.time}</span>
        <span className="max-w-full truncate text-[11px] leading-4 tabular-nums">{record.when}</span>
      </span>
    </Link>
  );
  return (
    <nav data-ui="RecordNeighbours" aria-label={t('recordNav.label')}
      className="flex w-full items-center justify-between gap-3 border-b border-zinc-100 pb-2 dark:border-zinc-800">
      {older ? link(older, 'older') : <span />}
      {newer ? link(newer, 'newer') : <span />}
    </nav>
  );
}
