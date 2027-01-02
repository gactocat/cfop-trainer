'use client';

import Link from '@/components/LocaleLink';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { HelpId } from '@/i18n/help';
import { InfoTip } from './InfoTip';
import { selectionHaptic } from '@/lib/haptics';

// The app's controls, one of each kind, so every screen has the same sizes,
// corners, colours and spacing. A button is one of four kinds (BUTTON_KIND).
// Two heights: 32 px for a button and what stands in a line with other things
// (h-control), 44 for a row of a list or a menu and a form's box (h-row,
// min-h-row). A button is never stretched to its line to become a row. Two corners and round: rounded-control for what is
// pressed or typed into, rounded-surface for what holds other things,
// rounded-full for tags, bars and round buttons (globals.css; the catalog says
// which to take, and scripts/verify-shapes.mts fails on any other). On a touch
// screen each reaches past what is drawn (TOUCH), so a finger still finds it.
//
// Each part carries `data-ui` with its component's name, as the screens'
// main blocks do, so developer mode's notes can say what they point at.

/** A card: the top page's groups, a solve's screens, a list's cases. */
export const CARD = 'rounded-surface border border-zinc-200 bg-surface dark:border-zinc-800';
/** What floats over the page by the button that opens it: a menu, an (i)'s text, a list of choices, the pace's slider. */
export const FLOATING = 'rounded-surface border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900';

/** The small label above a figure or a block on a card. */
export const LABEL = 'text-note font-medium uppercase tracking-wider text-faint';

/**
 * Guiding text: what to do now or next, or what will be in a place still
 * empty (a list without records, a label without cases). Its place gives the
 * alignment: centred alone in an empty space, else from the left. Not for a
 * control's own hint, an error, a result or a guide with drawings. A sentence
 * to read, so in the grey of one.
 */
export const GUIDE = 'text-read text-secondary';

// Coloured words, by what the colour means; words take one of these names,
// never a colour of their own (scripts/verify-text-colours.mts lists the
// others with a reason: buttons and links, the timer, the star, words on a
// tinted surface).

/** Green: a figure that did well, or a line under a form that says it is done. */
export const GOOD_TEXT = 'text-emerald-600 dark:text-emerald-400';
/** The same meaning in words or a mark: a right answer, connected, copied, solved. A step darker. */
export const DONE_TEXT = 'text-emerald-700 dark:text-emerald-300';
/**
 * Red: what went wrong, or a wrong answer. It and the amber below read at
 * 4.5:1 or more on every surface (rose-600 does not on the page or a panel).
 */
export const ERROR_TEXT = 'text-rose-700 dark:text-rose-400';
/** Red too: moves wasted, or a wrong turn to take back, among other moves. */
export const SLIP_TEXT = 'text-rose-600 dark:text-rose-400';
/**
 * Amber: worth a look, and not a mistake: a warning, a hint, Slow, a figure
 * worse than before, moves not in the algorithm. One name for them all, not
 * a yellow and an orange beside it: the fewest groups of colour (the owner's
 * choice).
 */
export const NOTICE_TEXT = 'text-amber-700 dark:text-amber-300';
/**
 * A time's two parts where they are drawn of every stage at once, in greys
 * (globals.css): recognition, spent waiting, the fainter, and execution,
 * moving, the stronger. The marks of a key and the share ring's arcs; a
 * stage's own are two shades of its colour (stageFill in SolveStages.tsx). No
 * other for either, and none for their words, which take the grey of their role.
 */
export const RECOGNITION_FILL = 'bg-recog';
export const EXECUTION_FILL = 'bg-exec';
export const RECOGNITION_ARC = 'stroke-recog';
export const EXECUTION_ARC = 'stroke-exec';

/**
 * How far a control reaches past what is drawn on a touch screen, so a
 * finger has 44 by 44 pt at least (Apple's least touch target): an
 * invisible ::after over the gap around it, 8 px above and below (more
 * where the control is lower than 28 px, a switch) and to the sides only as far as a
 * control narrower than 44 px needs (a 32 px icon button is 44 by 48), so
 * it does not reach over its neighbours in a row. A percentage of the
 * inset is of the control's own size (it is `relative` for it), so 50%
 * less 22 px reaches to 44 px. Nothing is drawn, so nothing moves.
 */
const TOUCH_REACH = "pointer-coarse:after:absolute pointer-coarse:after:inset-y-[min(-0.5rem,calc(50%_-_1.375rem))] pointer-coarse:after:content-['']";
const TOUCH = `${TOUCH_REACH} pointer-coarse:after:inset-x-[min(0px,calc(50%_-_1.375rem))]`;
/** A segmented choice's options stand 2 px apart (on a touch screen each is 42 px wide at least), so they reach only up and down. */
const TOUCH_Y = `${TOUCH_REACH} pointer-coarse:after:inset-x-0`;
/** An option 40 px tall among lines of them 4 px apart: the 2 px to the middle of the gap, so a line's areas end where the next's begin. */
const TOUCH_PICKER = "pointer-coarse:after:absolute pointer-coarse:after:-inset-y-0.5 pointer-coarse:after:inset-x-0 pointer-coarse:after:content-['']";
/** The touch reach for a control styled in place (an (i)): `relative` and TOUCH. */
export const TOUCH_TARGET = `relative ${TOUCH}`;
/**
 * A 32 px icon button that a neighbour stands 4 px from (two icon buttons
 * with `gap-pair`, a toolbar's new scramble before its settings): the one before reaches
 * across that gap and 8 px the other way (`TOUCH_AFTER_GAP`), the one after
 * reaches 12 px away from it (`TOUCH_BEFORE_END`), so both are 44 px wide
 * and touch without overlapping.
 */
export const TOUCH_AFTER_GAP = 'pointer-coarse:after:left-[-0.5rem] pointer-coarse:after:right-[-0.25rem]';
export const TOUCH_BEFORE_END = 'pointer-coarse:after:left-0 pointer-coarse:after:right-[-0.75rem]';

const FIELD = 'min-w-0 rounded-control border border-zinc-300 bg-white text-body focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950';
/** A text box, as tall as a button in a line (16 px text on a phone, so it does not zoom). */
export const INPUT = `${FIELD} h-control w-full px-item text-lead`;
/** One that takes the whole width of a line, in a form. */
export const INPUT_ROW = `${FIELD} h-row w-full px-item text-lead`;
/** A box for a few lines of text, with an input's text and border. */
export const TEXTAREA = `${FIELD} block w-full resize-none px-item py-item text-lead`;

const BUTTON_BASE = `relative inline-flex shrink-0 items-center justify-center gap-pair whitespace-nowrap rounded-control px-part text-read font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:pointer-events-none disabled:opacity-50 ${TOUCH}`;
/** What a button by which something is on shares, with words or an icon alone: a grey fill and a line twice as thick, no wider. */
const ON = 'border border-zinc-600 bg-zinc-200 text-body ring-1 ring-inset ring-zinc-600 hover:bg-zinc-300 dark:border-zinc-300 dark:bg-zinc-700 dark:ring-zinc-300 dark:hover:bg-zinc-600/60';
/**
 * The four kinds of button. In doubt, ask in this order: does it delete, or
 * end something for good? danger. Is it the one thing to do here? primary.
 * Would a frame be noise (among others in a row, at a card's corner)? plain.
 * None of these? secondary.
 */
const BUTTON_KIND = {
  /** The one thing to do here: Next, Save, Connect. One per place. */
  primary: 'bg-emerald-600 text-white hover:bg-emerald-700 pressed:bg-emerald-700',
  /** Beside the primary, or an action of its own: Retry, Undo, Cancel. */
  secondary: 'border border-zinc-300 bg-white text-body hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800',
  /** An action among others in a row, or at a corner (Skip). */
  plain: 'text-body hover:bg-zinc-100 dark:hover:bg-zinc-800',
  /** Deletes or ends something for good. */
  danger: 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:bg-zinc-900 dark:text-rose-300 dark:hover:bg-rose-950/50',
} as const;
/** Not kinds of their own: how one is drawn while what it turns on is on, and two whose makers say how they look. */
const BUTTON_STATE = {
  /** What it turns on is on: a penalty set, a list showing less than every case, sample data shown. */
  on: ON,
  /** Sign in with Google, in Google's colours for its button (light and dark). */
  google: 'border border-[#747775] bg-white text-[#1f1f1f] hover:bg-[#f2f2f2] dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#2a2a2b]',
  /** Sign in with Apple: black on a light page, white on a dark one (Apple's HIG). */
  apple: 'bg-black text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200',
} as const;

export type ButtonKind = keyof typeof BUTTON_KIND | keyof typeof BUTTON_STATE;

/**
 * A button's (or a link's) classes: 32 px tall and as wide as its words,
 * never stretched to its line. Where it stands says what it is for: with the
 * name of what it acts on, at the end of the list it goes on with, or in the
 * middle for the screen's next step. What fills a line is a row (GROUP_ROW)
 * or a box to type in.
 */
export function buttonClass(kind: ButtonKind): string {
  return `${BUTTON_BASE} h-control ${{ ...BUTTON_KIND, ...BUTTON_STATE }[kind]}`;
}
/** The screen's next step, alone in the middle (Next, Start): with a primary's classes, 120 px wide at least, so one short word is no small button in an empty line. */
export const NEXT_STEP = 'min-w-30';
/**
 * The one exception: the ways to sign in and the button straight under a
 * sign-in form's boxes, as wide and as tall as the boxes (the owner's choice;
 * Google and Apple ask for theirs to be no smaller than the others).
 */
export function signInButtonClass(kind: 'primary' | 'google' | 'apple'): string {
  return `${BUTTON_BASE} h-row w-full ${{ ...BUTTON_KIND, ...BUTTON_STATE }[kind]}`;
}

/** A word that acts, in running text or under a setting: always underlined, so it is told from the words around it without its colour. */
export const LINK = 'press-dim font-medium text-emerald-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-50 dark:text-emerald-300';

const ICON_KIND = {
  /** In the app header, or alone beside other buttons: a frame. */
  secondary: BUTTON_KIND.secondary,
  /** In a card's corner, a dialog's title bar or a list's row: none. */
  plain: 'text-faint hover:bg-zinc-100 hover:text-body dark:hover:bg-zinc-800',
  /** A plain one that is on, in the star's own colour (a favourite solve's star). */
  starred: 'text-amber-500 hover:bg-zinc-100 hover:text-amber-600 dark:text-amber-400 dark:hover:bg-zinc-800 dark:hover:text-amber-300',
} as const;

/**
 * A button that is only an icon (its name in aria-label and title), square
 * at a button's height; `on` while what it turns on is on.
 */
export function iconButtonClass(kind: keyof typeof ICON_KIND = 'plain', on = false): string {
  return `relative ${TOUCH} inline-flex size-control shrink-0 items-center justify-center rounded-control transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:pointer-events-none disabled:opacity-40 ${on ? ON : ICON_KIND[kind]}`;
}

/**
 * A link to another screen in the app header (HeaderPageLink): an icon
 * button, and a secondary button with its words where the header has room for
 * them, which the row says for all of its links at once
 * (data-header-labels, HeaderLogo).
 */
export const HEADER_LINK = `${iconButtonClass('secondary')} gap-pair whitespace-nowrap text-read font-medium in-data-header-labels:w-auto in-data-header-labels:px-part`;

/** The round button that plays a result: as tall as what takes a line of its own. */
export const PLAY_BUTTON = `relative inline-flex size-row shrink-0 items-center justify-center rounded-full shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${BUTTON_KIND.primary}`;

/** A row of a SettingsGroup pressed as a whole: what opens something from the settings, or one of a few things to do (where to share). */
export const GROUP_ROW = 'flex min-h-row w-full items-center gap-part px-surface py-part text-left transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60';
/** A row of a list that leads to the record it is about, the whole of it pressed. */
export const RECORD_ROW = 'press-shrink flex min-h-row items-center gap-part rounded-control px-item transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-zinc-800/60';
/** A link to the item before or after this one, beside its NeighbourIcon: words, not a button, a finger's height. */
export const NEIGHBOUR_LINK = 'press-dim inline-flex min-h-row min-w-0 items-center gap-pair rounded-control px-item text-faint hover:text-body focus-visible:outline-2 focus-visible:outline-emerald-600';
/** One of a quiz's answers: as tall as what takes a line of its own, green when it was right, red when it was picked and wrong. */
export function answerClass(look: 'right' | 'wrong' | null): string {
  return `h-row rounded-control border text-read font-semibold transition-colors disabled:cursor-default ${look === 'right'
    ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-600'
    : look === 'wrong' ? 'border-rose-600 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-600'
      : 'border-zinc-200 bg-white text-body hover:border-emerald-600 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-emerald-500'}`;
}

/**
 * Icon buttons set together in one capsule (iPhone Duo's side strip): a
 * faint fill and no line, so it sits beside the status bar's bare glyphs;
 * each button is a STRIP_BUTTON circle inside it, a whole touch target. A
 * lone button makes the capsule a circle.
 */
export const ICON_GROUP = 'flex flex-col rounded-full bg-black/5 py-px has-[>:only-child]:py-0 dark:bg-white/8';
/**
 * The side strip's buttons: 46 px circles (icons 23 px, SideStrip.tsx), as
 * wide as the bar's clock and Wi-Fi ring read. Held, they take the common
 * tint (press-feedback.ts) and shrink a little.
 */
const STRIP_BUTTON = 'size-[46px] rounded-full transition-[color,background-color,opacity,scale] duration-150 ease-[cubic-bezier(0.2,0,0,1)] pressed:scale-[0.92] motion-reduce:pressed:scale-100';
/** A screen's primary button as an icon alone (its words in aria-label and title): a STRIP_BUTTON circle in the primary green (the side strip's foot). */
export function primaryIconButtonClass(): string {
  return `relative inline-flex ${STRIP_BUTTON} shrink-0 items-center justify-center overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:pointer-events-none disabled:opacity-50 ${BUTTON_KIND.primary}`;
}
/** A button in an ICON_GROUP; `on` while what it turns on is on. */
export function groupedIconButtonClass(on = false): string {
  return `relative inline-flex ${STRIP_BUTTON} shrink-0 items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 disabled:pointer-events-none disabled:opacity-40 ${on ? ON : 'text-body hover:bg-black/5 dark:hover:bg-white/8'}`;
}

/** The icons' common frame: 24 px drawing, 2 px strokes, drawn at 16 px unless told. */
export function Icon({ children, className = 'size-4' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" className={`shrink-0 ${className}`}>
      {children}
    </svg>
  );
}

export const CloseIcon = () => <Icon><path d="M18 6 6 18M6 6l12 12" /></Icon>;
/** A pencil: edit (a list item's). */
export const EditIcon = () => <Icon><path d="M12 20h9" /><path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></Icon>;
/** A bin: delete (a list item, or all of a list). */
export const DeleteIcon = () => <Icon><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></Icon>;

/** A star: an algorithm's starred one, a favourite solve; filled when it is one. */
export const StarIcon = ({ filled, className = 'size-4' }: { filled: boolean; className?: string }) => (
  <Icon className={`${className} ${filled ? 'fill-current' : ''}`}>
    <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z" />
  </Icon>
);

/** A stopwatch: solves, and a time shown (a case's best on its card, a solve timed by hand). */
export const StopwatchIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><circle cx="12" cy="13.5" r="7.5" /><path d="M12 13.5V10M10 2.5h4M18.5 6.5l1.5-1.5" /></Icon>
);
/** A numbered list: the algorithms (the top page's group, a case's list). */
export const AlgorithmsIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><path d="M10 6h10M10 12h10M10 18h10" /><path d="M4 5h1.5v3M4 8h3M4.5 14.5a1.2 1.2 0 0 1 2.3.4c0 .9-2.8 2-2.8 3.1h3" /></Icon>
);
/** A cube: a case (its figure's panel). The smart cube is SmartCubeIcon. */
export const CubeIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><path d="M12 2 21 7v10l-9 5-9-5V7z" /><path d="M3 7l9 5 9-5M12 12v10" /></Icon>
);
/**
 * The smart cube (its connection, its dialog, a solve it timed): a cube's
 * outline with the Bluetooth rune inside, as wide as it is tall. The rune is
 * drawn a little thinner so it stays open at 14 px (beside a date).
 */
export const SmartCubeIcon = ({ className }: { className?: string }) => (
  <Icon className={className}>
    <path d="M12 2 21 7v10l-9 5-9-5V7z" />
    <path d="M7.75 8.5 16.25 15.5 12 19V5l4.25 3.5L7.75 15.5" strokeWidth="1.5" />
  </Icon>
);

/**
 * Waiting (loading, a scramble being made, the cube connecting): a cube's
 * face whose stickers light up corner to corner, in the logo's green unless
 * a colour is given (`className`, e.g. a button's text colour). No words on
 * screen; screen readers hear `label` (Loading by default). `delayed` keeps
 * it hidden for a moment, so a short wait shows nothing at all. The caller
 * keeps its place, the size of what it stands in for (LoaderArea centres it there).
 */
export function Loader({ className = 'size-5 text-[#43bd89]', label, delayed = false }: { className?: string; label?: string; delayed?: boolean }) {
  const { t } = useT();
  return (
    <span data-ui="Loader" role="status" aria-label={label ?? t('common.loading')}
      className={`inline-block shrink-0 ${delayed ? 'loader-delayed' : ''} ${className}`}>
      <svg viewBox="0 0 24 24" className="block size-full fill-current" aria-hidden>
        {[0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => (
          <rect key={`${row}${col}`} x={1.5 + col * 7.5} y={1.5 + row * 7.5} width="6" height="6" rx="1.5"
            className="loader-sticker" style={{ '--i': row + col } as CSSProperties} />
        )))}
      </svg>
    </span>
  );
}

/**
 * The Loader in the middle of the room it keeps, across and down. `className`
 * sizes the room (a panel's, the scramble's: the size of what comes in its
 * place). `page`: a page's whole content waits, so the room runs to the
 * bottom of the screen (at least 12rem) and the Loader sits in the middle of
 * what is seen under the header and what is above it.
 */
export function LoaderArea({ page = false, className = '', loader, label, delayed }: {
  page?: boolean; className?: string; loader?: string; label?: string; delayed?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Measured before paint: where the room starts in the page, and the
  // padding and borders below it up to main's end (a card's, main's own).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!page || !el) return;
    let below = 0;
    for (let node = el.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      below += parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
      if (node.tagName === 'MAIN') break;
    }
    el.style.setProperty('--loader-top', `${el.getBoundingClientRect().top + window.scrollY}px`);
    el.style.setProperty('--loader-below', `${below}px`);
  });
  return (
    <div ref={ref} data-ui="LoaderArea" className={`flex w-full items-center justify-center ${page ? 'loader-page' : ''} ${className}`}>
      <Loader className={loader} label={label} delayed={delayed} />
    </div>
  );
}

/**
 * A control's words, or the Loader in their place while it waits (`busy`):
 * the words stay, unseen, so the control keeps its size.
 */
export function BusyLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <span className="relative inline-flex items-center justify-center">
      <span className={busy ? 'invisible' : undefined}>{children}</span>
      {busy && <span className="absolute inset-0 flex items-center justify-center"><Loader className="size-4" /></span>}
    </span>
  );
}

/** A tag beside words or figures: 18 px tall, its ends round. */
const TAG = 'inline-flex h-[18px] items-center whitespace-nowrap rounded-full px-pair text-note font-medium leading-none';
/** A tag on a tinted fill that says a state (a report's): `className` has its colours. */
export const STATUS_TAG = `${TAG} shrink-0`;

/**
 * The app's rule for what can be pressed (shape, not colour): a short name
 * that leads to another page (a case met in a solve's stages, a slow case in
 * Stats, a missed case in a drill) is an outline with no fill and a small
 * chevron at its end. Too low for a finger, it is taken over 44 px of height
 * on a touch screen: the lines or rows it stands in are as far apart there.
 */
export function LinkChip({ children, href, className = '' }: { children: ReactNode; href: string; className?: string }) {
  return (
    <Link data-ui="LinkChip" href={href}
      className={`relative ${TAG} gap-px border border-zinc-300 bg-transparent text-body transition-colors pointer-coarse:after:absolute pointer-coarse:after:inset-x-[min(0px,calc(50%_-_1.375rem))] pointer-coarse:after:-inset-y-[13px] pointer-coarse:after:content-[''] hover:border-zinc-500 dark:border-zinc-600 dark:hover:border-zinc-400 ${className}`}>
      {children}
      <ChevronIcon className="size-2.5 shrink-0 text-faint" />
    </Link>
  );
}

/**
 * A mark that is not a control (a pair that stood as no case, Stuck; a
 * stage's skip; an algorithm's AUF), beside the result's case chips: a dashed outline, no fill,
 * muted words, so it never reads as one of them.
 */
export function MarkChip({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span data-ui="MarkChip" className={`${TAG} border border-dashed border-zinc-300 text-faint dark:border-zinc-600 ${className}`}>
      {children}
    </span>
  );
}

export function GearIcon() {
  return (
    <Icon>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  );
}

/** A triangle: play (an algorithm on the cube, a solve's stage). */
export const PlayIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={`fill-current ${className}`}><path d="M7 4.5v15l12-7.5z" /></Icon>;
/** A square: stop what is playing. */
export const StopIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={`fill-current ${className}`}><rect x="6" y="6" width="12" height="12" rx="1.5" /></Icon>;
/** A slip, a face turned and turned back (U U'): a turn up and round that comes back down the way it went. */
export const SlipIcon = ({ className = 'size-4' }: { className?: string }) => (
  <Icon className={className}><path d="M7 20V10a5 5 0 0 1 10 0v7" /><path d="m13.5 13.5 3.5 3.5 3.5-3.5" /></Icon>
);
export const ChevronIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="m9 6 6 6-6 6" /></Icon>;
/** A chevron to a bar: to the end of moves (turned over, to the start). */
export const SkipIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="m7 6 6 6-6 6M17 6v12" /></Icon>;
/**
 * To the item beside this one (a record, a case, a day's report): a chevron
 * in a circle, the previous at the left and the next at the right. Only for
 * links between neighbours, so it is told from the header's back (a bare
 * chevron) and the step buttons (chevrons in square buttons).
 */
export const NeighbourIcon = ({ side, className = 'size-5' }: { side: 'previous' | 'next'; className?: string }) => (
  <Icon className={`${className} ${side === 'previous' ? 'rotate-180' : ''}`}><circle cx="12" cy="12" r="9" /><path d="m10.5 8 4 4-4 4" /></Icon>
);
/** Pause (moves playing). */
export const PauseIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={`fill-current ${className}`}><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></Icon>;
/** An arrow round to its start: play again from the beginning. */
/** An arrow ahead: Next. */
export const NextIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="M5 12h14M13 6l6 6-6 6" /></Icon>;
export const ReplayIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /></Icon>;

export const CopyIcon = ({ className = 'size-4' }: { className?: string }) => (
  <Icon className={className}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></Icon>
);
const CheckIcon = ({ className = 'size-4' }: { className?: string }) => <Icon className={className}><path d="M20 6 9 17l-5-5" /></Icon>;
/** How long a copy's check stays. */
const COPIED_MS = 1500;

/** Copies `text` to the clipboard; a check in its place for a moment says it went. Same size either way. */
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const name = copied ? t('common.copied') : label ?? t('common.copy');
  return (
    <button type="button" data-ui="CopyButton" aria-label={name} title={name} className={iconButtonClass()}
      onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), (error) => console.warn('Could not copy', error))}>
      {copied ? <CheckIcon className="size-4 text-[#43bd89]" /> : <CopyIcon />}
      <span role="status" className="sr-only">{copied ? t('common.copied') : ''}</span>
    </button>
  );
}

/**
 * Something to paste elsewhere (an address the site cannot open, a command,
 * a MAC), in monospace, wrapped where long, with its copy button. Selected
 * whole on a tap, so it can still be copied by hand.
 */
export function CopyText({ text, className = '' }: { text: string; className?: string }) {
  return (
    <div data-ui="CopyText" className={`flex min-h-control items-center gap-pair rounded-control border border-zinc-200 bg-white pl-item dark:border-zinc-800 dark:bg-zinc-950 ${className}`}>
      <code className="min-w-0 flex-1 select-all break-all font-mono text-note text-body">{text}</code>
      <CopyButton text={text} />
    </div>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  /** Shown; for an icon-only option, `name` gives its name. */
  label?: ReactNode;
  icon?: ReactNode;
  /** The option's name for screen readers and its tooltip, when the label is an icon or short. */
  name?: string;
  title?: string;
  disabled?: boolean;
  lang?: string;
}

/**
 * One choice among a few, side by side (theme, AUF, setup on or
 * off). The chosen one is a raised pill on the grey track, never the primary
 * buttons' green fill, so a choice does not read as the button that starts
 * something. `swatches` (options that are colours) rings the chosen colour
 * instead, as the solve settings' `Swatches` do. `value` null shows none
 * chosen (before the stored choice is known in the browser). `vertical`
 * stacks long options. The track is as tall as a button, an option what it
 * leaves inside its 2 px, its corner as far inside the track's. Where the
 * options do not fit on one line, a finger's areas on the next line are clear
 * of these (28 px and the gap: 44). `picker`
 * (a form's choice among colours or icons, on lines of its own) makes that a
 * row's height for a finger: its options are then about square and as far
 * apart down as across, however many lines they take.
 */
export function Segmented<T extends string>({ label, value, options, onChange, vertical = false, mono = false, swatches = false, picker = false, className = '' }: {
  /** The choice's name, for screen readers. */
  label: string;
  value: T | null;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  vertical?: boolean;
  mono?: boolean;
  swatches?: boolean;
  picker?: boolean;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} data-ui="Segmented"
      className={`${vertical ? 'flex w-full flex-col' : 'inline-flex max-w-full flex-wrap'} gap-0.5 rounded-control bg-zinc-100 p-0.5 dark:bg-zinc-800 ${picker ? 'pointer-coarse:gap-y-pair' : vertical ? '' : 'pointer-coarse:gap-y-area'} ${className}`}>
      {options.map((option) => {
        const active = option.value === value;
        const iconOnly = option.icon && option.label === undefined;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option.name}
            title={option.title ?? option.name}
            lang={option.lang}
            disabled={option.disabled}
            onClick={() => {
              if (option.value !== value) selectionHaptic();
              onChange(option.value);
            }}
            className={`relative ${picker ? TOUCH_PICKER : TOUCH_Y} inline-flex h-[calc(var(--spacing-control)-4px)] ${picker ? 'pointer-coarse:h-[calc(var(--spacing-row)-4px)]' : ''} items-center gap-pair rounded-[calc(var(--radius-control)-2px)] text-read font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-40 ${
              iconOnly ? 'w-9 justify-center pointer-coarse:w-10 pointer-coarse:min-[340px]:w-[2.625rem]' : vertical ? 'justify-start px-item' : 'justify-center px-item pointer-coarse:min-w-[2.625rem]'
            } ${mono ? 'font-mono' : ''} ${active && !swatches
              ? 'bg-white text-body shadow-sm ring-1 ring-zinc-900/10 dark:bg-zinc-600 dark:ring-white/10'
              : 'text-secondary hover:bg-white/70 hover:text-body dark:hover:bg-zinc-700/60'}`}
          >
            {swatches && active
              ? <span className="flex rounded-mark ring-2 ring-zinc-900 ring-offset-2 ring-offset-zinc-100 dark:ring-zinc-100 dark:ring-offset-zinc-800">{option.icon}</span>
              : option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  lang?: string;
}

/**
 * One value among a list too long to show side by side (language): the
 * chosen one's name and a chevron, as tall as a button; a tap opens the
 * system's list (a menu on iOS). The box is drawn by the span, so on a touch
 * screen the select in it can reach past it, 44 px tall. The width is fixed, so a choice, or the
 * stored choice arriving after hydration, never moves the row. `value` null
 * shows no name until the stored choice is known in the browser.
 */
export function Select<T extends string>({ label, value, options, onChange, placeholder, disabled = false, className = 'w-32' }: {
  /** The choice's name, for screen readers. */
  label: string;
  value: T | null;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  /** Shown, muted, while none is chosen (a saved set before one is picked). */
  placeholder?: string;
  disabled?: boolean;
  /** Its width; wide enough for the longest name. */
  className?: string;
}) {
  const chosen = options.find((option) => option.value === value);
  const empty = placeholder ? 'text-faint' : 'text-transparent dark:text-transparent';
  return (
    <span data-ui="Select" className={`${FIELD} relative inline-flex h-control shrink-0 has-focus:ring-2 has-focus:ring-emerald-500 ${disabled ? 'opacity-50' : ''} ${className}`}>
      <select
        aria-label={label}
        value={chosen ? chosen.value : ''}
        lang={chosen?.lang}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as T)}
        className={`absolute inset-x-0 inset-y-0 w-full cursor-pointer appearance-none truncate bg-transparent pr-8 pl-item text-lead font-medium outline-none disabled:cursor-default pointer-coarse:-inset-y-[7px] ${chosen ? '' : empty}`}
      >
        {!chosen && <option value="" disabled hidden>{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value} lang={option.lang}>{option.label}</option>
        ))}
      </select>
      <Icon className={`pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-faint`}><path d="m6 9 6 6 6-6" /></Icon>
    </span>
  );
}

/** On or off (inspection, the next case by itself). */
export function Switch({ checked, onChange, label, labelledBy, disabled = false }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Its name, unless `labelledBy` points at it. */
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} aria-labelledby={labelledBy} data-ui="Switch"
      disabled={disabled} onClick={() => { selectionHaptic(); onChange(!checked); }}
      className={`${TOUCH_TARGET} flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-emerald-600' : 'bg-zinc-300 dark:bg-zinc-600'}`}>
      <span className={`size-5 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-4' : ''}`} />
    </button>
  );
}

/**
 * One of a few values in order on a horizontal slider (a wait in seconds),
 * drawn as the replay pace's (ReplaySpeedControl): a rail filled up to the
 * value, a dot at each stop (up to 12 stops), the thumb snapping to them as it is dragged,
 * and the value as `format` writes it beside it. Disabled, it is faded and
 * keeps its place.
 */
export function Slider<T extends number>({ values, value, onChange, format, labelledBy, disabled = false }: {
  values: readonly T[];
  value: T;
  onChange: (value: T) => void;
  format: (value: T) => string;
  labelledBy?: string;
  disabled?: boolean;
}) {
  const top = values.length - 1;
  const index = Math.max(0, values.indexOf(value));
  // The stop last picked, so a drag's moves before the next render tick once per stop.
  const picked = useRef(value);
  useEffect(() => { picked.current = value; }, [value]);
  const pick = (to: number) => {
    const next = values[Math.max(0, Math.min(top, to))];
    if (next === picked.current) return;
    picked.current = next;
    selectionHaptic();
    onChange(next);
  };
  // The stops sit from 10 px in from each end (half the thumb), so the thumb stays inside.
  const pickAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    pick(Math.round(((event.clientX - box.left - 10) / Math.max(1, box.width - 20)) * top));
  };
  // Disabled, grey where it would be green, so it reads as not in use.
  const fill = disabled ? 'bg-zinc-400 dark:bg-zinc-500' : 'bg-emerald-600 dark:bg-emerald-500';
  const at = (i: number) => `calc(10px + (100% - 20px) * ${top ? i / top : 0})`;
  return (
    <div data-ui="Slider" className={`flex items-center gap-part ${disabled ? 'opacity-50' : ''}`}>
      <div role="slider" tabIndex={disabled ? -1 : 0} aria-labelledby={labelledBy} aria-disabled={disabled || undefined}
        aria-valuemin={values[0]} aria-valuemax={values[top]} aria-valuenow={value} aria-valuetext={format(value)}
        onKeyDown={(event) => {
          if (disabled) return;
          const to = { ArrowRight: index + 1, ArrowUp: index + 1, PageUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1, PageDown: index - 1, Home: 0, End: top }[event.key];
          if (to === undefined) return;
          pick(to);
          event.preventDefault();
        }}
        onPointerDown={(event) => { if (disabled) return; event.currentTarget.setPointerCapture(event.pointerId); pickAt(event); }}
        onPointerMove={(event) => { if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) pickAt(event); }}
        className={`relative ${TOUCH_Y} h-control w-36 touch-none select-none rounded-control focus-visible:outline-2 focus-visible:outline-emerald-600 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
        <span aria-hidden className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-zinc-200 dark:bg-zinc-700" style={{ left: at(0), right: 10 }} />
        <span aria-hidden className={`absolute top-1/2 h-1 -translate-y-1/2 rounded-full ${fill}`} style={{ left: at(0), width: `calc((100% - 20px) * ${top ? index / top : 0})` }} />
        {/* A dot at each stop while they are apart; many stops (a percentage's) would run into a bead chain. */}
        {values.length <= 12 && values.map((v, i) => (
          <span key={v} aria-hidden style={{ left: at(i) }}
            className={`absolute top-1/2 size-1.5 -translate-1/2 rounded-full ${i <= index ? fill : 'bg-zinc-300 dark:bg-zinc-600'}`} />
        ))}
        <span aria-hidden style={{ left: at(index) }}
          className={`absolute top-1/2 size-5 -translate-1/2 rounded-full border-2 bg-white shadow-sm dark:bg-zinc-900 ${disabled ? 'border-zinc-400 dark:border-zinc-500' : 'border-emerald-600'}`} />
      </div>
      <span aria-hidden className="w-9 text-right text-read font-medium tabular-nums text-body">{format(value)}</span>
    </div>
  );
}

/**
 * A group of a page in a light panel that shows where it begins and ends,
 * its icon and name at the top: the top page's sections (the algorithms,
 * the solves, the settings) and a solve's stages. What is inside keeps its
 * own cards or rows. The names are translated, as every header is (the
 * rule at the top of messages.ts). `action` sits at
 * the right of the name (a case's 2D / 3D, Add), or with `wrapAction` on a
 * line of its own under it where both do not fit on one; `aside`, something
 * quiet there that keeps the head's height.
 */
export function Panel({ id, title, info, icon, action, wrapAction = false, aside, as: Tag = 'section', className = '', children }: {
  /** The panel's id, for a link to it (the top page's sections); a screen kept behind another may show the same panel twice, so it is optional. */
  id?: string;
  title: ReactNode;
  /** Its (i), after the title. */
  info?: HelpId;
  icon: ReactNode;
  action?: ReactNode;
  /** For a choice named in words, whose width goes with the language (Stats' ranges). */
  wrapAction?: boolean;
  /** Quiet at the head's right, no taller than its line (unlike `action`, a control's height): the stages' Recog share. */
  aside?: ReactNode;
  as?: 'section' | 'nav';
  className?: string;
  children: ReactNode;
}) {
  const own = useId();
  const heading = `${id ?? own}-heading`;
  const name = (
    <h2 id={heading} className={`flex min-w-0 items-center gap-pair px-pair text-read font-semibold text-body ${action || aside ? '' : 'mb-part'} ${action && wrapAction ? 'min-h-control' : ''}`}>
      <span className="text-faint">{icon}</span>
      {title}
      {info && <InfoTip help={info} />}
    </h2>
  );
  return (
    <Tag id={id} aria-labelledby={heading} data-ui="Panel"
      className={`rounded-surface border border-zinc-200 bg-surface-inset p-surface dark:border-zinc-800 ${className}`}>
      {action ? <div className={`mb-part flex min-h-control items-center justify-between ${wrapAction ? 'flex-wrap gap-x-item gap-y-part' : 'gap-item'}`}>{name}{action}</div>
        : aside ? <div className="mb-part flex items-center justify-between gap-item">{name}{aside}</div> : name}
      {children}
    </Tag>
  );
}

/**
 * The key that presses the button it is in, after its words. Drawn only where
 * a keyboard is likely (`keyboard:` in globals.css, lib/keyboard.ts) and the
 * window has room; the key works everywhere.
 */
export function KeyHint({ children }: { children: string }) {
  return <kbd data-ui="KeyHint" className="ml-item hidden font-mono text-note font-normal opacity-70 keyboard:sm:inline">{children}</kbd>;
}

/** Settings as one card, a row each (SettingRow), on the top page and in the settings dialogs alike. Rows pressed as a whole (GROUP_ROW) come with `overflow-hidden`, so their tint keeps to its corners. */
export function SettingsGroup({ children, className = '', ui = 'SettingsGroup' }: { children: ReactNode; className?: string; ui?: string }) {
  return <div data-ui={ui} className={`divide-y divide-zinc-200 dark:divide-zinc-800 ${CARD} ${className}`}>{children}</div>;
}

/**
 * One setting: its name (with its (i) and, under it, what it is now when
 * that needs saying) on the left, the control on the right, or under the
 * name when the row is too narrow or `stacked` (a control as wide as the row).
 * `children` gets the name's id, for a switch named by it. The detail is
 * cut to one line unless `wrapDetail` (a note to be read in full). An
 * `icon` goes before the name, as a dialog's row on the top page has one.
 */
export function SettingRow({ icon, label, info, infoParams, detail, wrapDetail = false, stacked = false, children }: {
  icon?: ReactNode;
  label: ReactNode;
  info?: HelpId;
  infoParams?: Record<string, string | number>;
  detail?: ReactNode;
  wrapDetail?: boolean;
  stacked?: boolean;
  children?: ReactNode | ((labelId: string) => ReactNode);
}) {
  const id = useId();
  return (
    <div data-ui="SettingRow" className={`flex min-h-row gap-x-area gap-y-item px-surface py-part ${stacked ? 'flex-col' : 'flex-wrap items-center justify-between'}`}>
      <div className="flex min-w-0 items-center gap-part">
        {icon && <span className="shrink-0 text-faint">{icon}</span>}
        <div className="min-w-0">
          <div className="flex items-center gap-pair text-read font-medium">
            <span id={id}>{label}</span>
            {info && <InfoTip help={info} params={infoParams} />}
          </div>
          {detail !== undefined && <div className={`${wrapDetail ? 'break-words text-read text-secondary' : 'truncate text-note text-faint'}`}>{detail}</div>}
        </div>
      </div>
      {typeof children === 'function' ? children(id) : children}
    </div>
  );
}

