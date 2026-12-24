'use client';

import { useT } from '@/hooks/useT';
import type { DrillItem, DrillPart } from '@/lib/drills/lookahead-moves';
import type { StageColours } from '@/lib/solve/stage-colours';
import { isTwoLayerStage } from '@/lib/solve/cfop-split';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { ColourUnderline } from '../CubeColourMark';
import { STAGE_LABEL } from '../SolveStages';
import { MarkChip } from '../ui';
import { BeatDot, MISSED_BEAT } from './DrillCharts';

// The F2L lookahead drill's moves in notation under its line in time
// (DrillTimeline), whose marks they wear: a row a pair, each move over its
// dot (green on the beat, an amber ring off it), a red bar for a beat
// without a move, and a stop as its seconds on the line's shade, before the
// move it kept waiting. The line's key names them all.

/** The pairs that a slot's colours are known for: the solve's stages' names and colours. */
const slotOf = (colours: StageColours, part: DrillPart) => (isTwoLayerStage(part.stage) ? colours[part.stage] : undefined);

export function DrillMoves({ parts, colours }: { parts: readonly DrillPart[]; colours: StageColours }) {
  const { t } = useT();
  return (
    <ol data-ui="DrillMoves" className="grid w-full grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-2.5 sm:gap-x-5 sm:gap-y-3">
      {parts.map((part) => {
        const slot = slotOf(colours, part);
        return (
          <li key={part.stage} data-ui="DrillMoves.pair" data-stage={part.stage} className="col-span-full grid grid-cols-subgrid">
            <span translate="no" className="text-sm leading-5 font-medium text-zinc-700 sm:leading-6 dark:text-zinc-200">
              <span className="relative inline-block leading-5">{t(STAGE_LABEL[part.stage])}{slot && <ColourUnderline colours={slot} />}</span>
            </span>
            {part.items.length === 0 ? <span className="flex h-5 items-center sm:h-6"><MarkChip>{t('solve.stage.skip')}</MarkChip></span> : (
              <span translate="no" className="flex min-w-0 flex-wrap items-start gap-x-0.5 gap-y-1.5 sm:gap-x-1.5">
                {part.items.map((item, i) => <Item key={i} item={item} />)}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Item({ item }: { item: DrillItem }) {
  const { t } = useT();
  if (item.kind === 'stop') {
    const label = t('drills.lookahead.legend.stop');
    return (
      <span data-ui="DrillMoves.stop" title={label} className="inline-flex h-5 items-center rounded-sm bg-rose-500/15 px-1 font-mono text-xs sm:h-6 sm:px-1.5 sm:text-sm font-semibold tabular-nums text-rose-700 dark:bg-rose-400/20 dark:text-rose-300">
        <span className="sr-only">{label} </span>{formatSolveTime(item.ms)}s
      </span>
    );
  }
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
