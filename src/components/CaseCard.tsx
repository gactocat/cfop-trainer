'use client';

import type { ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import type { CaseLabel } from '@/lib/case-labels';
import { selectionHaptic } from '@/lib/haptics';
import { CaseCardStats } from './CaseCardStats';
import { CaseLabelMarks } from './CaseLabelMarks';

const CARD_CLASS =
  'press-shrink group flex flex-col h-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-surface p-2 sm:p-3 hover:border-zinc-400 dark:hover:border-zinc-600 transition-colors';

/**
 * A case in its list (F2L, OLL, PLL), as a list item: its name, its labels'
 * icons, its figure and its starred algorithm's best and ao5. A link to the
 * case's page; while a label's cases are chosen, the whole card is the toggle
 * (a checkbox alone is too small a target on a phone), so it stops being a
 * link until that is done.
 */
export function CaseCard({ ui, caseId, name, href, labels, choosing, picked, onToggle, figure, best, ao5 }: {
  /** Its list's mark (`PllGrid.case`). */
  ui: string;
  caseId: string;
  name: string;
  href: string;
  /** The list's labels; null until this device's data is read. */
  labels: readonly CaseLabel[] | null;
  choosing: boolean;
  picked: boolean;
  onToggle: () => void;
  /** The case's picture, 144 px. */
  figure: ReactNode;
  best: number | null;
  ao5: number | null;
}) {
  const card = (
    <>
      <div className="flex h-5 items-center justify-between gap-1 mb-2">
        <span className="flex items-center gap-1.5 min-w-0">
          {choosing && (
            <span
              aria-hidden
              className={`h-5 w-5 shrink-0 rounded border flex items-center justify-center text-xs font-bold ${
                picked
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'border-zinc-400 dark:border-zinc-600'
              }`}
            >
              {picked ? '✓' : ''}
            </span>
          )}
          <span className="font-medium text-sm">{name}</span>
        </span>
        {labels && <CaseLabelMarks labels={labels} caseId={caseId} />}
      </div>
      <div className="flex justify-center mb-2">{figure}</div>
      <CaseCardStats best={best} ao5={ao5} />
    </>
  );
  return (
    <li data-ui={ui} data-case={caseId}>
      {choosing ? (
        <div
          role="checkbox"
          aria-checked={picked}
          aria-label={name}
          tabIndex={0}
          onClick={() => { selectionHaptic(); onToggle(); }}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              selectionHaptic();
              onToggle();
            }
          }}
          className={`${CARD_CLASS} cursor-pointer select-none ${
            picked
              ? 'border-emerald-500 dark:border-emerald-500 ring-1 ring-emerald-500'
              : ''
          }`}
        >
          {card}
        </div>
      ) : (
        <Link href={href} className={CARD_CLASS}>
          {card}
        </Link>
      )}
    </li>
  );
}
