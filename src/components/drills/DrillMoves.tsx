'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '@/hooks/useT';
import type { DrillItem, DrillPart, StopScene } from '@/lib/drills/lookahead-moves';
import type { StageColours } from '@/lib/solve/stage-colours';
import { isTwoLayerStage } from '@/lib/solve/cfop-split';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { ColourUnderline } from '../CubeColourMark';
import { STAGE_LABEL } from '../SolveStages';
import { ChevronIcon, MarkChip, TOUCH_TARGET } from '../ui';
import { BeatDot, MISSED_BEAT } from './DrillCharts';
import { StopCube } from './StopCube';

// The F2L lookahead drill's moves in notation under its line in time
// (DrillTimeline), whose marks they wear: a row a pair, each move over its
// dot (green on the beat, an amber ring off it), a red bar for a beat
// without a move, and a stop as its seconds on the line's shade, before the
// move it kept waiting. The line's key names them all. A stop pressed shows
// the cube as it stood then under the rows, the pair that went in next
// marked on it (StopCube).

/** The pairs that a slot's colours are known for: the solve's stages' names and colours. */
const slotOf = (colours: StageColours, part: DrillPart) => (isTwoLayerStage(part.stage) ? colours[part.stage] : undefined);

export function DrillMoves({ parts, colours, sceneOf }: {
  parts: readonly DrillPart[];
  colours: StageColours;
  /** The cube at the stop before a move; null when it cannot be told, and its stops are then not pressed. */
  sceneOf: ((before: number, stage: DrillPart['stage']) => StopScene | null) | null;
}) {
  const { t } = useT();
  const id = useId();
  // The stop whose cube is shown, by the move after it.
  const [open, setOpen] = useState<number | null>(null);
  const part = open === null ? undefined : parts.find((p) => p.items.some((item) => item.kind === 'stop' && item.before === open));
  const stop = part?.items.find((item) => item.kind === 'stop' && item.before === open);
  const scene = open !== null && part && sceneOf ? sceneOf(open, part.stage) : null;
  const box = useRef<HTMLDivElement | null>(null);
  // Opened below the window's foot: the page goes on just as far as shows it.
  const shown = scene !== null;
  useEffect(() => {
    if (shown) box.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [shown]);
  return (
    <div className="w-full">
      <ol data-ui="DrillMoves" className="grid w-full grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-2.5 sm:gap-x-5 sm:gap-y-3">
        {parts.map((part) => (
          <li key={part.stage} data-ui="DrillMoves.pair" data-stage={part.stage} className="col-span-full grid grid-cols-subgrid">
            <PairName part={part} colours={colours} />
            {part.items.length === 0 ? <span className="flex h-5 items-center sm:h-6"><MarkChip>{t('solve.stage.skip')}</MarkChip></span> : (
              <span translate="no" className="flex min-w-0 flex-wrap items-start gap-x-0.5 gap-y-1.5 sm:gap-x-1.5">
                {part.items.map((item, i) => (item.kind === 'stop'
                  ? <Stop key={i} ms={item.ms} open={open === item.before} controls={id} onPress={sceneOf && (() => setOpen(open === item.before ? null : item.before))} />
                  : <Item key={i} item={item} />))}
              </span>
            )}
          </li>
        ))}
      </ol>
      {/* Under all the rows, not between them, so no stop moves as one is opened, changed or closed. */}
      <div id={id} role="region" aria-live="polite" aria-label={t('drills.lookahead.stop.cube')} hidden={!shown}>
        {scene && part && stop?.kind === 'stop' && (
          <div ref={box} data-ui="DrillMoves.scene" className="mt-4 scroll-my-4 rounded-xl bg-surface-inset p-3 sm:p-4">
            <p translate="no" className="mb-2 flex items-center justify-center gap-2.5">
              <PairName part={part} colours={colours} />
              <span className={STOP}>{formatSolveTime(stop.ms)}s</span>
            </p>
            <StopCube scene={scene} />
          </div>
        )}
      </div>
    </div>
  );
}

/** A pair's name over its slot's two colours, as the solve's stages show it. */
function PairName({ part, colours }: { part: DrillPart; colours: StageColours }) {
  const { t } = useT();
  const slot = slotOf(colours, part);
  return (
    <span translate="no" className="text-sm leading-5 font-medium text-zinc-700 sm:leading-6 dark:text-zinc-200">
      <span className="relative inline-block leading-5">{t(STAGE_LABEL[part.stage])}{slot && <ColourUnderline colours={slot} />}</span>
    </span>
  );
}

/** A stop's seconds on the line's shade. */
const STOP = 'inline-flex h-5 items-center rounded-sm bg-rose-500/15 px-1 font-mono text-xs font-semibold tabular-nums text-rose-700 sm:h-6 sm:px-1.5 sm:text-sm dark:bg-rose-400/20 dark:text-rose-300';

/** A stop among the moves: a button that shows its cube, told by its chevron, turned up while it does. */
function Stop({ ms, open, controls, onPress }: { ms: number; open: boolean; controls: string; onPress: (() => void) | null }) {
  const { t } = useT();
  const label = t('drills.lookahead.legend.stop');
  const text = <><span className="sr-only">{label} </span>{formatSolveTime(ms)}s</>;
  if (!onPress) return <span data-ui="DrillMoves.stop" title={label} className={STOP}>{text}</span>;
  return (
    <button type="button" data-ui="DrillMoves.stop" data-own-space aria-expanded={open} aria-controls={controls}
      onClick={(event) => {
        onPress();
        // A press by pointer leaves no focus behind, so Space goes on to the next attempt as before.
        if (event.detail > 0) event.currentTarget.blur();
      }}
      className={`${STOP} ${TOUCH_TARGET} gap-0.5 transition-colors hover:bg-rose-500/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:hover:bg-rose-400/30 ${open ? 'ring-2 ring-inset ring-rose-500 dark:ring-rose-400' : ''}`}>
      {text}
      <ChevronIcon className={`size-3 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? '-rotate-90' : 'rotate-90'}`} />
    </button>
  );
}

function Item({ item }: { item: Exclude<DrillItem, { kind: 'stop' }> }) {
  const { t } = useT();
  if (item.kind === 'missed') {
    const label = t('drills.lookahead.legend.missed');
    return <span data-ui="DrillMoves.missed" role="img" aria-label={label} title={label} className={`mx-0.5 h-5 w-0.5 sm:mx-1 sm:h-6 ${MISSED_BEAT}`} />;
  }
  const off = item.onBeat === false;
  return (
    <span data-ui="DrillMoves.move" data-beat={item.onBeat === null ? undefined : off ? 'off' : 'on'} title={off ? t('drills.lookahead.legend.off') : undefined}
      className="inline-flex min-w-6 flex-col items-center font-mono text-sm sm:min-w-7 sm:text-base text-zinc-900 dark:text-zinc-50">
      <span className="leading-5 whitespace-nowrap sm:leading-6">{item.text}</span>
      {item.onBeat !== null && <BeatDot on={item.onBeat} className="size-2" />}
      {off && <span className="sr-only"> {t('drills.lookahead.legend.off')}</span>}
    </span>
  );
}
