'use client';

import Link from '@/components/LocaleLink';
import type { ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { CaseKind, CaseSummary } from '@/lib/solve/solve-analysis';
import { formatSplit } from '@/lib/solve/solve-stats';
import { stageCaseName, type PagedCase } from '@/lib/solve/stage-case';
import { CasePicture } from './CasePicture';
import { ChevronIcon, EXECUTION_FILL, RECOGNITION_FILL } from './ui';

/** A case of a kind by its id; F2L's of any pair, named the same. */
export const caseOf = (kind: CaseKind, id: string) => ({ stage: kind === 'f2l' ? 'f2l4' : kind, id }) as PagedCase;

/** A part of the bar as a small square before its name, so the bar needs no key of its own. */
const Mark = ({ fill }: { fill: string }) => <span data-ui="CaseRows.mark" aria-hidden className={`mr-pair inline-block size-2 rounded-mark ${fill}`} />;

/** A case's mean time as a bar as long as its share of `of` (ms, the slowest's), split into recognition and execution. */
export function SplitBar({ ms, recognitionMs, of, className = '' }: { ms: number; recognitionMs: number; of: number; className?: string }) {
  if (ms <= 0 || of <= 0) return null;
  return (
    <span data-ui="SplitBar" aria-hidden className={`flex h-2 gap-px overflow-hidden rounded-full ${className}`} style={{ width: `${Math.min(1, ms / of) * 100}%` }}>
      {recognitionMs > 0 && <span className={RECOGNITION_FILL} style={{ width: `${(recognitionMs / ms) * 100}%` }} />}
      <span className={`flex-1 ${EXECUTION_FILL}`} />
    </span>
  );
}

// In a narrow place a row's figures stand round its bar, each with its name
// (closer still on the narrowest phones); from 28rem in one line under the
// table's head.
const GRID = `grid items-center gap-x-item grid-cols-[2.5rem_auto_minmax(0,1fr)_auto_1rem] [grid-template-areas:'pic_name_count_time_go'_'pic_bar_bar_bar_go'_'pic_split_split_split_go']
  @max-[17rem]:gap-x-pair @max-[17rem]:grid-cols-[2rem_auto_minmax(0,1fr)_auto_0.75rem]
  @md:gap-x-part @md:grid-cols-[2.5rem_4.25rem_2.5rem_minmax(0,1fr)_4rem_3.5rem_3.5rem_1rem] @md:[grid-template-areas:'pic_name_count_bar_time_recog_exec_go']`;
const FIGURE = 'whitespace-nowrap font-mono text-note tabular-nums text-faint';
/** A figure's name before it where the row has no head over it; screen readers hear it everywhere. */
const Name = ({ mark, children }: { mark?: string; children: ReactNode }) => <span className="mr-pair font-sans @md:sr-only">{mark && <Mark fill={mark} />}{children}</span>;

/**
 * The cases met of a kind, slowest first: each its picture as in the lists,
 * its name, how often it came, its mean time with the recognition and
 * execution that make it, and a bar of them. The bars share one scale,
 * `slowest`'s mean (of every case met, also where only some are listed). A
 * row opens the solves the case came up in.
 */
export function CaseRows({ kind, cases, slowest, label, action, hrefOf }: {
  kind: CaseKind;
  cases: readonly CaseSummary[];
  slowest: number;
  label: string;
  /** At the label's right (the way to every case, where some are listed): the columns' names then have the line under them. */
  action?: ReactNode;
  hrefOf: (id: string) => string;
}) {
  const { t } = useT();
  const head = 'hidden text-right @md:block';
  return (
    <div data-ui="CaseRows" className="@container">
      {action && (
        <div className="flex min-h-control items-center justify-between gap-item text-note font-medium text-faint pointer-coarse:mb-pair">
          {label}
          {action}
        </div>
      )}
      <div className={`${GRID} border-b border-zinc-200 pb-pair text-note font-medium text-faint dark:border-zinc-800`}>
        {!action && <span className="col-span-full row-start-1 @md:col-end-3">{label}</span>}
        <span aria-hidden className={`${head} [grid-area:count]`}>{t('stats.count')}</span>
        <span aria-hidden className={`${head} [grid-area:time]`}>{t('solve.time')}</span>
        <span aria-hidden className={`${head} [grid-area:recog]`}><Mark fill={RECOGNITION_FILL} />{t('solve.stage.recognition')}</span>
        <span aria-hidden className={`${head} [grid-area:exec]`}><Mark fill={EXECUTION_FILL} />{t('solve.stage.execution')}</span>
      </div>
      <ol aria-label={label} className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {cases.map((met) => {
          const { time, recognition, execution } = formatSplit(met);
          return (
            <li key={met.id} data-ui="CaseRows.case" data-case={met.id}>
              <Link href={hrefOf(met.id)}
                className={`press-shrink ${GRID} -mx-item rounded-control px-item py-item transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-zinc-800/60`}>
                <CasePicture kind={kind} id={met.id} size={40} className="[grid-area:pic] @max-[17rem]:-mx-pair" />
                <span translate="no" className="whitespace-nowrap text-read font-medium text-body [grid-area:name]">{stageCaseName(caseOf(kind, met.id))}</span>
                <span className={`${FIGURE} [grid-area:count] @md:text-right`}><Name>{t('stats.count')}</Name>{met.count}</span>
                <span className="whitespace-nowrap text-right font-mono text-read font-semibold tabular-nums text-body [grid-area:time]"><span className="sr-only">{t('solve.time')} </span>{time}</span>
                <span className="py-pair [grid-area:bar]"><SplitBar ms={met.ms} recognitionMs={met.recognitionMs} of={slowest} /></span>
                <span className="flex flex-wrap justify-between gap-x-item [grid-area:split] @md:contents">
                  <span className={`${FIGURE} @md:text-right @md:[grid-area:recog]`}><Name mark={RECOGNITION_FILL}>{t('solve.stage.recognition')}</Name>{recognition}</span>
                  <span className={`${FIGURE} @md:text-right @md:[grid-area:exec]`}><Name mark={EXECUTION_FILL}>{t('solve.stage.execution')}</Name>{execution}</span>
                </span>
                <ChevronIcon className="size-4 text-faint [grid-area:go] @max-[17rem]:mx-0" />
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
