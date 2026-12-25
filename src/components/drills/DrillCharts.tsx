'use client';

import { useT } from '@/hooks/useT';
import type { LookaheadAttempt } from '@/lib/drills/drill-store';
import type { DrillMove, LookaheadReading, MetronomeReading } from '@/lib/drills/lookahead';
import type { DrillPart } from '@/lib/drills/lookahead-moves';
import { STAGE_LABEL } from '../SolveStages';

// The F2L lookahead drill's pictures: one attempt on a line in time (the
// beats as ticks, each move a dot on or off its beat, the stops shaded, the
// pairs named over it as the moves under it are, DrillMoves),
// and the session's attempts side by side.

const isMetronome = (r: LookaheadReading): r is MetronomeReading => 'beats' in r;

/** A beat without a move, as a bar. */
export const MISSED_BEAT = 'bg-rose-500 dark:bg-rose-400';

/** A move's mark: a green dot on its beat, an amber ring off it, told apart by shape too. */
export function BeatDot({ on, className = '' }: { on: boolean; className?: string }) {
  return (
    <span aria-hidden className={`block shrink-0 rounded-full ${on ? 'bg-emerald-600 dark:bg-emerald-400'
      : 'border-2 border-amber-500 bg-surface dark:border-amber-400'} ${className}`} />
  );
}

const W = 1000;
const H = 80;
const MID = 40;

/** Whole seconds along the line: every 1, 2, 5 or 10 s, as fits. */
function secondTicks(ms: number): number[] {
  const step = [1, 2, 5, 10, 20].find((s) => ms / 1000 / s <= 8) ?? 30;
  return Array.from({ length: Math.floor(ms / 1000 / step) + 1 }, (_, i) => i * step);
}

/** One attempt on a line in time, the first move at its left; with `parts`, each pair's stretch over it, a stop before its first move included. */
export function DrillTimeline({ moves, reading, parts }: { moves: readonly DrillMove[]; reading: LookaheadReading; parts?: readonly DrillPart[] | null }) {
  const { t } = useT();
  if (moves.length === 0) return null;
  const start = moves[0].at;
  const metronome = isMetronome(reading) ? reading : null;
  const pad = metronome ? metronome.toleranceMs + 100 : 300;
  const from = Math.min(start, metronome?.beats[0] ?? start) - pad;
  const to = Math.max(moves[moves.length - 1].end, metronome?.beats[metronome.beats.length - 1] ?? 0) + pad;
  const x = (time: number) => ((time - from) / (to - from)) * W;
  const ticks = secondTicks(to - start);
  return (
    <figure data-ui="DrillTimeline" className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-20 w-full" role="img" aria-label={t('drills.lookahead.timeline')}>
        {reading.stops.map((stop) => (
          <rect key={stop.from} x={x(stop.from)} y={MID - 24} width={Math.max(2, x(stop.to) - x(stop.from))} height={48}
            className="fill-rose-500/15 dark:fill-rose-400/20" />
        ))}
        <line x1={0} x2={W} y1={MID} y2={MID} className="stroke-zinc-300 dark:stroke-zinc-700" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {metronome?.beats.map((beat, i) => (
          <line key={beat} x1={x(beat)} x2={x(beat)} y1={MID - 18} y2={MID + 18} vectorEffect="non-scaling-stroke"
            strokeWidth={metronome.missed[i] ? 2 : 1}
            className={metronome.missed[i] ? 'stroke-rose-500 dark:stroke-rose-400' : 'stroke-zinc-400 dark:stroke-zinc-500'} />
        ))}
      </svg>
      {/* The dots over the line, round whatever the line's width. */}
      <div className="relative isolate -mt-20 h-20 w-full" aria-hidden>
        {moves.map((move, i) => {
          const on = metronome ? metronome.onBeat[i] : true;
          return (
            // Those off the beat over the others, where a narrow line crowds them.
            <span key={move.at} className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-surface sm:ring-2 ${on ? '' : 'z-[1]'}`}
              style={{ left: `${(x(move.at) / W) * 100}%`, top: `${(MID / H) * 100}%` }}><BeatDot on={on} className="size-2 sm:size-2.5" /></span>
          );
        })}
        {parts?.map((part) => part.to > part.from && (
          <PairSpan key={part.stage} part={part} left={(x(part.from) / W) * 100} width={((x(part.to) - x(part.from)) / W) * 100} />
        ))}
      </div>
      {/* Seconds from the first move, under the line. */}
      <div className="relative h-4 w-full font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400" aria-hidden>
        {ticks.map((sec) => (
          <span key={sec} className="absolute -translate-x-1/2" style={{ left: `${(x(start + sec * 1000) / W) * 100}%` }}>{`${sec}s`}</span>
        ))}
      </div>
      <figcaption className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
        <Key dot="on" label={t(metronome ? 'drills.lookahead.legend.on' : 'drills.lookahead.timeline')} />
        {metronome && <Key dot="off" label={t('drills.lookahead.legend.off')} />}
        {metronome && <Key bar={MISSED_BEAT} label={t('drills.lookahead.legend.missed')} />}
        <Key area="bg-rose-500/15 dark:bg-rose-400/20" label={t('drills.lookahead.legend.stop')} />
      </figcaption>
    </figure>
  );
}

/** A pair's stretch: a line at the chart's top with its name under it, its number alone where the name does not fit. */
function PairSpan({ part, left, width }: { part: DrillPart; left: number; width: number }) {
  const { t } = useT();
  const name = t(STAGE_LABEL[part.stage]);
  return (
    <span data-ui="DrillTimeline.pair" translate="no" className="@container absolute top-0 px-px text-center text-[10px] leading-3 text-zinc-500 dark:text-zinc-400"
      style={{ left: `${left}%`, width: `${width}%` }}>
      <span className="block h-0.5 rounded-full bg-zinc-300 dark:bg-zinc-600" />
      <span className="hidden @min-[2.5rem]:inline">{name}</span>
      <span className="hidden @min-[0.5rem]:inline @min-[2.5rem]:hidden">{name.slice(-1)}</span>
    </span>
  );
}

function Key({ dot, bar, area, label }: { dot?: 'on' | 'off'; bar?: string; area?: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {dot && <BeatDot on={dot === 'on'} className="size-2" />}
      {bar && <span className={`h-3 w-0.5 ${bar}`} />}
      {area && <span className={`h-3 w-3 rounded-sm ${area}`} />}
      {label}
    </span>
  );
}

/**
 * The session's attempts side by side, `total` places kept, numbered 1 to
 * `total` under them; one measure per chart, named over it. With a
 * metronome, each one's share of moves on the beat (green when passed); an
 * attempt at another tempo than the session's first names it under its
 * number. Without, its stops: the bar grows with them, so lower is better,
 * and none is a green mark at the foot.
 */
export function DrillTrend({ attempts, total }: { attempts: readonly LookaheadAttempt[]; total: number }) {
  const { t } = useT();
  const places = Math.max(total, attempts.length);
  const metronome = attempts[0]?.mode !== 'flow';
  const tempo = attempts[0]?.bpm;
  const maxStops = Math.max(3, ...attempts.map((a) => a.stops));
  const otherTempo = metronome && attempts.some((a) => a.bpm !== tempo);
  return (
    <figure data-ui="DrillTrend" className="w-full">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className="font-medium text-zinc-600 dark:text-zinc-300">{t(metronome ? 'drills.trend.onBeat' : 'drills.trend.stops')}</span>
        {/* What a bar's colour says: passed (or no stop) or not. */}
        <span className="flex gap-3 text-zinc-500 dark:text-zinc-400">
          <Key area="bg-emerald-600 dark:bg-emerald-500" label={t(metronome ? 'drills.trend.passed' : 'drills.trend.clean')} />
          <Key area="bg-amber-500 dark:bg-amber-400" label={t(metronome ? 'drills.trend.notPassed' : 'drills.trend.stopped')} />
        </span>
      </figcaption>
      <div className="grid w-full gap-1.5" style={{ gridTemplateColumns: `repeat(${places}, minmax(0, 1fr))` }}>
        {Array.from({ length: places }, (_, i) => {
          const a = attempts[i];
          const height = !a ? 0 : metronome ? a.onBeatShare ?? 0 : a.stops / maxStops;
          const good = a && (metronome ? a.passed : a.stops === 0);
          return (
            <div key={i} data-ui="DrillTrend.place" className="flex min-w-0 flex-col items-center gap-1">
              <span className="h-4 font-mono text-[11px] tabular-nums text-zinc-700 dark:text-zinc-300">
                {a ? (metronome ? `${Math.round((a.onBeatShare ?? 0) * 100)}%` : a.stops) : ''}
              </span>
              <div className="flex h-16 w-full items-end rounded-md bg-zinc-100 dark:bg-zinc-800/70">
                {a && (
                  <div className={`w-full rounded-md ${good ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-amber-500 dark:bg-amber-400'}`}
                    style={{ height: height > 0 ? `${Math.max(6, height * 100)}%` : '4px' }} />
                )}
              </div>
              <span className="h-4 font-mono text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">{i + 1}</span>
              {otherTempo && (
                <span title={a && a.bpm !== tempo ? `${a.bpm} BPM` : undefined} className="h-3 truncate font-mono text-[9px] leading-3 tabular-nums text-zinc-500 dark:text-zinc-400">
                  {a && a.bpm !== tempo ? a.bpm : ''}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </figure>
  );
}
