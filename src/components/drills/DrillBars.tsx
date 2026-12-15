'use client';

import type { ReactNode } from 'react';

// A session's attempts side by side as the lookahead drill's trend draws
// them (DrillTrend): `total` places kept, numbered 1 to `total` under them,
// one measure a chart, named over it with what its two colours mean and
// its unit; each bar's value written over it. Lower bars are better when
// the measure is a time or a count.

export interface DrillBar {
  /** Null for a place with nothing to measure (a skipped question): no bar, a dash. */
  value: number | null;
  good: boolean;
  /** The value as written over the bar. */
  text: string;
}

export function DrillBars({ title, bars, total, good, bad, max }: {
  /** The measure and its unit ("Time (s)"). */
  title: string;
  bars: readonly DrillBar[];
  total: number;
  /** What green and amber mean. */
  good: string;
  bad: string;
  /** The value a full bar stands for (the largest at least). */
  max?: number;
}) {
  const places = Math.max(total, bars.length);
  const top = Math.max(max ?? 0, ...bars.map((b) => b.value ?? 0)) || 1;
  return (
    <figure data-ui="DrillBars" className="w-full">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className="font-medium text-zinc-600 dark:text-zinc-300">{title}</span>
        <span className="flex gap-3 text-zinc-500 dark:text-zinc-400">
          <Swatch className="bg-emerald-600 dark:bg-emerald-500">{good}</Swatch>
          <Swatch className="bg-amber-500 dark:bg-amber-400">{bad}</Swatch>
        </span>
      </figcaption>
      <div className="grid w-full gap-1.5" style={{ gridTemplateColumns: `repeat(${places}, minmax(0, 1fr))` }}>
        {Array.from({ length: places }, (_, i) => {
          const bar = bars[i];
          const height = bar?.value == null ? 0 : bar.value / top;
          return (
            <div key={i} data-ui="DrillBars.place" className="flex min-w-0 flex-col items-center gap-1">
              <span translate="no" className="h-4 truncate font-mono text-[11px] tabular-nums text-zinc-700 dark:text-zinc-300">{bar ? bar.text : ''}</span>
              <div className="flex h-16 w-full items-end rounded-md bg-zinc-100 dark:bg-zinc-800/70">
                {bar && bar.value !== null && (
                  <div className={`w-full rounded-md ${bar.good ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-amber-500 dark:bg-amber-400'}`}
                    style={{ height: height > 0 ? `${Math.max(6, height * 100)}%` : '4px' }} />
                )}
              </div>
              <span className="h-4 font-mono text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">{i + 1}</span>
            </div>
          );
        })}
      </div>
    </figure>
  );
}

export function Swatch({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-3 w-3 rounded-sm ${className}`} />
      {children}
    </span>
  );
}
