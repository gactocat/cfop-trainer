'use client';

import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { CubeColour } from '@/lib/smart-cube/holding';

/** A colour's name in the reader's language: a choice of colour (the scramble orientation). */
export const COLOUR_LABEL: Record<CubeColour, MessageKey> = {
  white: 'solve.colour.white',
  yellow: 'solve.colour.yellow',
  red: 'solve.colour.red',
  orange: 'solve.colour.orange',
  green: 'solve.colour.green',
  blue: 'solve.colour.blue',
};

/**
 * A colour's name as a solve's figures give it, in English in every
 * language (White), as the figures' own names are (Cross, Moves, TPS).
 */
export const COLOUR_NAME: Record<CubeColour, MessageKey> = {
  white: 'solve.colourName.white',
  yellow: 'solve.colourName.yellow',
  red: 'solve.colourName.red',
  orange: 'solve.colourName.orange',
  green: 'solve.colourName.green',
  blue: 'solve.colourName.blue',
};

// A small square of a cube colour, named (in English, COLOUR_NAME) for
// screen readers and on hover: the cross's colour in a solve's figures,
// the colours a stage was built in. `bare` leaves out its own frame and
// rounding, for squares joined into one shape that has them.
export function CubeColourMark({ colour, bare = false, className = 'size-2.5' }: { colour: CubeColour; bare?: boolean; className?: string }) {
  const { t } = useT();
  return (
    <span
      role="img"
      aria-label={t(COLOUR_NAME[colour])}
      title={t(COLOUR_NAME[colour])}
      className={`inline-block shrink-0 ${bare ? '' : 'rounded-sm ring-1 ring-zinc-300 dark:ring-zinc-600'} ${className}`}
      style={{ backgroundColor: STICKER_COLOURS[colour] }}
    />
  );
}

// The cross's colour (a solve's Cross, the records' rows, the drills) as
// the cross's five stickers, one solid plus with a grey outline: a square
// read as an empty checkbox for a white cross. Named for screen readers as
// `CubeColourMark` is, in its place and size.
export function CrossColourMark({ colour, className = 'size-2.5' }: { colour: CubeColour; className?: string }) {
  const { t } = useT();
  return (
    <svg role="img" aria-label={t(COLOUR_NAME[colour])} viewBox="0 0 18 18" data-ui="CrossColourMark"
      className={`inline-block shrink-0 text-zinc-500 dark:text-zinc-500 ${className}`}>
      <title>{t(COLOUR_NAME[colour])}</title>
      <path d="M6.5 1h5v5.5H17v5h-5.5V17h-5v-5.5H1v-5h5.5z" fill={STICKER_COLOURS[colour]}
        stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Colours joined into one rounded shape about as tall as a line's letters,
 * a straight edge between them: the colours a stage was built in, the
 * slot's colours the F2L list draws its pairs in.
 */
export function JoinedColours({ colours, ui, className = '' }: { colours: readonly CubeColour[]; ui?: string; className?: string }) {
  return (
    <span data-ui={ui} className={`flex w-fit overflow-hidden rounded-[3px] ring-1 ring-zinc-300 dark:ring-zinc-600 ${className}`}>
      {colours.map((colour, i) => <CubeColourMark key={i} colour={colour} bare className="size-3.5" />)}
    </span>
  );
}

/**
 * Two colours as a line under a word, left half and right half: the slot an
 * F2L pair went into, under the stage's name. 3 px in the squares' faint
 * frame, so white and yellow show on a light surface. Named for screen
 * readers as the squares are. Its parent is `relative` and as wide as the word.
 */
export function ColourUnderline({ colours, ui }: { colours: readonly CubeColour[]; ui?: string }) {
  const { t } = useT();
  const label = colours.map((colour) => t(COLOUR_NAME[colour])).join(', ');
  return (
    <span data-ui={ui} role="img" aria-label={label} title={label}
      className="pointer-events-none absolute inset-x-0 -bottom-px flex h-[3px] overflow-hidden rounded-[1px] ring-1 ring-zinc-300 dark:ring-zinc-600">
      {colours.map((colour, i) => <span key={i} className="flex-1" style={{ backgroundColor: STICKER_COLOURS[colour] }} />)}
    </span>
  );
}
