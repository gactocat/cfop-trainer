'use client';

import { useT } from '@/hooks/useT';
import type { SlotAttempt } from '@/lib/drills/drill-store';
import { isBackSlot, placeFigures } from '@/lib/drills/f2l-slots';
import { formatSolveTime } from '@/lib/solve/solve-stats';

// The F2L four-slot drill's pictures: each slot's mean beside the others
// (one measure, on a scale), and the session's attempts side by side.

const FRONT = 'bg-sky-500 dark:bg-sky-400';
const BACK = 'bg-violet-500 dark:bg-violet-400';
const WRONG = 'bg-rose-500 dark:bg-rose-400';

export type SlotMeasure = 'ms' | 'moves' | 'stops';

/** A round top for a scale: 1, 2 or 5 times a power of ten. */
function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5, 10].find((m) => m * power >= value) ?? 10) * power;
}

function Key({ area, label }: { area: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-3 w-3 rounded-sm ${area}`} />
      {label}
    </span>
  );
}

/**
 * Each slot's mean over the attempts whose pair went there, a bar a slot
 * on one scale (seconds, moves or stops), the front slots in one colour and
 * the back in another.
 */
export function SlotCompare({ attempts, measure }: { attempts: readonly SlotAttempt[]; measure: SlotMeasure }) {
  const { t } = useT();
  const figures = placeFigures(attempts);
  const value = (f: (typeof figures)[number]) => (measure === 'ms' ? (f.ms === null ? null : f.ms / 1000) : measure === 'moves' ? f.moves : f.stops);
  const top = niceMax(Math.max(0, ...figures.map((f) => value(f) ?? 0)));
  const unit = measure === 'ms' ? 's' : measure === 'moves' ? 'moves' : 'stops';
  const text = (v: number) => (measure === 'ms' ? formatSolveTime(v * 1000, { average: true }) : v.toFixed(1));
  const ticks = [0, top / 2, top];
  return (
    <figure data-ui="SlotCompare" className="w-full">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className="font-medium text-zinc-600 dark:text-zinc-300">{t(`drills.slots.compare.${measure}`)}</span>
        <span className="flex gap-3 text-zinc-500 dark:text-zinc-400">
          <Key area={FRONT} label={t('drills.slots.front')} />
          <Key area={BACK} label={t('drills.slots.back')} />
        </span>
      </figcaption>
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_3.5rem] items-center gap-x-2 gap-y-1.5">
        {figures.map((f) => {
          const v = value(f);
          return (
            <div key={f.place} data-ui="SlotCompare.row" data-place={f.place} className="contents">
              <span translate="no" className="font-mono text-xs font-semibold text-zinc-700 dark:text-zinc-300">{f.place}</span>
              <div className="h-5 rounded-md bg-zinc-100 dark:bg-zinc-800/70">
                {v !== null && (
                  <div className={`h-full rounded-md ${isBackSlot(f.place) ? BACK : FRONT}`} style={{ width: v > 0 ? `${Math.max(2, (v / top) * 100)}%` : '3px' }} />
                )}
              </div>
              <span translate="no" className="text-right font-mono text-xs tabular-nums text-zinc-700 dark:text-zinc-300">{v === null ? '–' : text(v)}</span>
            </div>
          );
        })}
        {/* The scale under the bars, with its unit. */}
        <span />
        <div className="relative h-4 font-mono text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400" aria-hidden>
          {ticks.map((tick, i) => (
            <span key={i} className={`absolute ${i === 0 ? '' : i === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: `${(tick / top) * 100}%` }}>
              {measure === 'ms' ? tick : Number.isInteger(tick) ? tick : tick.toFixed(1)}
            </span>
          ))}
        </div>
        <span className="text-right text-[10px] text-zinc-500 dark:text-zinc-400">{unit}</span>
      </div>
    </figure>
  );
}

/**
 * The session's attempts side by side, `total` places kept, numbered 1 to
 * `total`, each one's time as a bar on one scale (seconds over it), its slot
 * under its number: front and back in their colours, a pair put into the
 * wrong slot red.
 */
export function SlotTrend({ attempts, total }: { attempts: readonly SlotAttempt[]; total: number }) {
  const { t } = useT();
  const places = Math.max(total, attempts.length);
  const top = Math.max(1, ...attempts.map((a) => a.ms));
  const anyWrong = attempts.some((a) => !a.correct);
  return (
    <figure data-ui="SlotTrend" className="w-full">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className="font-medium text-zinc-600 dark:text-zinc-300">{t('drills.slots.trend')}</span>
        <span className="flex gap-3 text-zinc-500 dark:text-zinc-400">
          <Key area={FRONT} label={t('drills.slots.front')} />
          <Key area={BACK} label={t('drills.slots.back')} />
          {anyWrong && <Key area={WRONG} label={t('drills.slots.wrongKey')} />}
        </span>
      </figcaption>
      <div className="grid w-full gap-1" style={{ gridTemplateColumns: `repeat(${places}, minmax(0, 1fr))` }}>
        {Array.from({ length: places }, (_, i) => {
          const a = attempts[i];
          return (
            <div key={i} data-ui="SlotTrend.place" className="flex min-w-0 flex-col items-center gap-1">
              <span translate="no" className="h-4 font-mono text-[10px] tabular-nums text-zinc-700 dark:text-zinc-300">{a ? (a.ms / 1000).toFixed(1) : ''}</span>
              <div className="flex h-16 w-full items-end rounded-md bg-zinc-100 dark:bg-zinc-800/70">
                {a && (
                  <div className={`w-full rounded-md ${!a.correct ? WRONG : isBackSlot(a.place) ? BACK : FRONT}`}
                    style={{ height: `${Math.max(6, (a.ms / top) * 100)}%` }} />
                )}
              </div>
              <span className="h-4 font-mono text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">{i + 1}</span>
              <span translate="no" className="h-3 font-mono text-[9px] leading-3 text-zinc-500 dark:text-zinc-400">{a?.place ?? ''}</span>
            </div>
          );
        })}
      </div>
    </figure>
  );
}
