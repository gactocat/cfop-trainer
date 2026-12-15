'use client';

import type { ReactNode } from 'react';

// The cross drills' pictures: each one quantity, named over it with its
// unit, its scale marked, and a key for its colours. A column chart puts a
// session's attempts side by side, numbered under them (a place kept for
// each attempt still to come); a row chart puts things side by side to
// compare (the fewest moves and yours, the six colours).

export interface Segment { value: number; className: string }
export interface KeyItem { label: string; className: string }

const MUTED = 'text-zinc-500 dark:text-zinc-400';

/** Ticks from 0 to at least `max` in steps of 1, 2 or 5 (times a power of ten), at most five steps. */
export function scaleTicks(max: number): number[] {
  const top = Math.max(max, 1e-9);
  const power = 10 ** Math.floor(Math.log10(top / 5));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => top / s <= 5) ?? 10 * power;
  const ticks = [0];
  while (ticks[ticks.length - 1] < top - 1e-9) ticks.push(Number((ticks[ticks.length - 1] + step).toFixed(6)));
  return ticks;
}

const tickText = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

function Legend({ items }: { items: readonly KeyItem[] }) {
  if (items.length === 0) return null;
  return (
    <span className={`flex flex-wrap gap-x-3 gap-y-1 ${MUTED}`}>
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          {item.className && <span className={`size-2.5 rounded-sm ${item.className}`} />}
          {item.label}
        </span>
      ))}
    </span>
  );
}

function Caption({ title, legend }: { title: string; legend: readonly KeyItem[] }) {
  return (
    <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
      <span className="font-medium text-zinc-600 dark:text-zinc-300">{title}</span>
      <Legend items={legend} />
    </figcaption>
  );
}

/**
 * A session's attempts as columns, `places` of them numbered 1 to
 * `places`, each attempt's segments stacked from the foot, its `text`
 * over it (a cross, for one that has no value). The scale at the left.
 */
export function ColumnChart({ title, legend, places, columns, ui, max = 0 }: {
  title: string;
  legend: readonly KeyItem[];
  places: number;
  columns: readonly ({ segments: readonly Segment[]; text: string } | null)[];
  ui: string;
  /** The scale's least top. */
  max?: number;
}) {
  const count = Math.max(places, columns.length);
  const ticks = scaleTicks(Math.max(max, ...columns.map((c) => (c ? c.segments.reduce((sum, s) => sum + s.value, 0) : 0))));
  const top = ticks[ticks.length - 1];
  return (
    <figure data-ui={ui} className="w-full">
      <Caption title={title} legend={legend} />
      <div className="flex w-full gap-1.5">
        {/* The scale, its marks level with the lines across the columns. */}
        <div className={`relative mt-5 h-24 w-6 shrink-0 font-mono text-[10px] tabular-nums ${MUTED}`} aria-hidden>
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(tick / top) * 100}%` }}>{tickText(tick)}</span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="grid w-full gap-1.5" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
            {Array.from({ length: count }, (_, i) => {
              const column = columns[i];
              return (
                <div key={i} data-ui={`${ui}.place`} className="flex min-w-0 flex-col items-center gap-1">
                  <span translate="no" className="h-4 truncate font-mono text-[11px] tabular-nums text-zinc-700 dark:text-zinc-300">{column?.text ?? ''}</span>
                  <div className="relative h-24 w-full overflow-hidden rounded-md bg-zinc-100 dark:bg-zinc-800/70">
                    {ticks.slice(1, -1).map((tick) => (
                      <span key={tick} className="absolute inset-x-0 border-t border-zinc-200 dark:border-zinc-700/70" style={{ bottom: `${(tick / top) * 100}%` }} />
                    ))}
                    {column && (
                      <div data-ui={`${ui}.bar`} className="absolute inset-x-0 bottom-0 flex flex-col-reverse">
                        {column.segments.map((segment, k) => (
                          <div key={k} className={`w-full ${segment.className} ${k === column.segments.length - 1 ? 'rounded-t-md' : ''}`}
                            style={{ height: `${(segment.value / top) * 6}rem` }} />
                        ))}
                      </div>
                    )}
                  </div>
                  <span className={`h-4 font-mono text-[10px] tabular-nums ${MUTED}`}>{i + 1}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </figure>
  );
}

export interface Row {
  key: string;
  label: ReactNode;
  segments: readonly Segment[];
  /** The figure at the row's end. */
  text: string;
  /** Marked (the colour turned, the shortest). */
  strong?: boolean;
}

/** Rows of bars against one scale, marked under them with `unit`. */
export function RowChart({ title, legend, rows, unit, ui, max }: {
  title: string;
  legend: readonly KeyItem[];
  rows: readonly Row[];
  unit: string;
  ui: string;
  /** The scale's least top. */
  max?: number;
}) {
  const ticks = scaleTicks(Math.max(max ?? 0, ...rows.map((r) => r.segments.reduce((sum, s) => sum + s.value, 0))));
  const top = ticks[ticks.length - 1];
  return (
    <figure data-ui={ui} className="w-full">
      <Caption title={title} legend={legend} />
      <div className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5">
        {rows.map((row) => (
          <div key={row.key} data-ui={`${ui}.row`} className="col-span-full grid grid-cols-subgrid items-center">
            <span className={`flex items-center gap-1.5 text-xs ${row.strong ? 'font-semibold text-zinc-800 dark:text-zinc-100' : 'text-zinc-600 dark:text-zinc-300'}`}>{row.label}</span>
            <div className="relative h-4 w-full overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800/70">
              {ticks.slice(1, -1).map((tick) => (
                <span key={tick} className="absolute inset-y-0 border-l border-zinc-200 dark:border-zinc-700/70" style={{ left: `${(tick / top) * 100}%` }} />
              ))}
              <div className="absolute inset-y-0 left-0 flex w-full">
                {row.segments.map((segment, k) => (
                  <div key={k} className={`h-full ${segment.className} ${k === row.segments.length - 1 ? 'rounded-r' : ''}`} style={{ width: `${(segment.value / top) * 100}%` }} />
                ))}
              </div>
            </div>
            <span translate="no" className={`min-w-8 text-right font-mono text-xs tabular-nums ${row.strong ? 'font-semibold text-zinc-800 dark:text-zinc-100' : 'text-zinc-700 dark:text-zinc-300'}`}>{row.text}</span>
          </div>
        ))}
        {/* The scale under the bars. */}
        <span />
        <div className={`relative h-4 w-full font-mono text-[10px] tabular-nums ${MUTED}`} aria-hidden>
          {ticks.map((tick, i) => (
            <span key={tick} className={`absolute top-0.5 whitespace-nowrap ${i === 0 ? '' : i === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: `${(tick / top) * 100}%` }}>
              {tickText(tick)}{i === ticks.length - 1 ? ` ${unit}` : ''}
            </span>
          ))}
        </div>
        <span />
      </div>
    </figure>
  );
}
