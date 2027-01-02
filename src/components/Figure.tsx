import { Children, type ReactNode } from 'react';

/** A figure's label with the rule under it; also names the inspection's count over the timer's digits. */
export const FIGURE_LABEL = 'truncate border-b border-zinc-200 px-pair pb-pair text-center text-note font-medium text-faint dark:border-zinc-800';

/**
 * Figures in a row, as a table of one row: the labels, a rule under them,
 * the values (moves, TPS, inspection, best, ao5...). The same wherever
 * figures are shown (a result, a solve's page and its stages, the records,
 * the session), and in the same style as the stage table's head, with no
 * fill or frame, so nothing reads as a button. Columns are of one width (as
 * wide as fits, up to a limit) and centred, so a row of three and a row of
 * five keep the same shape; `fill` spreads them over the width given
 * instead, so a result's figures span the column the stages below span: of
 * one width too, but for a figure that needs more, which takes it from the
 * others (Stats' "1:47.228" among four on a phone). A
 * lone figure is as wide as its label: WebKit does not grow the limit with the
 * zoom a large window draws a result at, and cut "Inspection" there.
 */
export function Figures({ children, fill = false, className = '' }: { children: ReactNode; fill?: boolean; className?: string }) {
  const columns = Children.count(children) === 1 ? 'auto-cols-[minmax(5.5rem,max-content)]' : 'auto-cols-[minmax(0,5.5rem)]';
  return (
    <dl data-ui="Figures" className={`grid grid-flow-col ${fill ? 'w-full auto-cols-[minmax(max-content,1fr)]' : `${columns} justify-center`} ${className}`}>
      {children}
    </dl>
  );
}

/** One figure in a row of them (Figures): its label, the rule, its value. */
export function Figure({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div data-ui="Figure" className="flex min-w-0 flex-col items-center">
      <dt className={`w-full ${FIGURE_LABEL}`}>{label}</dt>
      <dd className="flex max-w-full items-center px-pair pt-pair font-mono text-lead font-semibold tabular-nums text-body">{value}</dd>
    </div>
  );
}
