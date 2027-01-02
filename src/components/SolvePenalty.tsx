'use client';

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { useT } from '@/hooks/useT';
import { isSampleId } from '@/lib/dev-mode/dev-mode-settings';
import { saveSolve } from '@/lib/solve-store';
import { withFavorite, withPenalty, type Penalty, type SolveRecord } from '@/lib/solve/solve-record';
import { onlyStops } from '@/lib/stop-press';
import { timerDigitsEm } from './TimerDigits';
import { FLOATING, Icon, iconButtonClass, StarIcon } from './ui';
import { selectionHaptic } from '@/lib/haptics';

const FlagIcon = () => <Icon className="size-4"><path d="M5 21V4c4.5-2.2 9.5 2.2 14 0v10c-4.5 2.2-9.5-2.2-14 0" /></Icon>;

const NAME: Record<Penalty, string> = { plus2: '+2', dnf: 'DNF' };
/** The penalty that is set, among the choices and in the flag's place. */
const IS_ON = 'bg-zinc-700 text-white dark:bg-zinc-200 dark:text-zinc-900';
/** A time of two digits before the point: what the flag's place is measured by, so it stays as the digits change. */
const TWO_DIGITS_EM = timerDigitsEm({ ms: 12_345 });
/** Further than this from where it went down, a press was a drag. */
const DRAG_PX = 8;

/**
 * +2 and DNF on a solve timed by hand, on its result and on its page in the records, opened by pressing its time. At rest a flag at the time's upper right says that the
 * time is pressed (no other figure is), and what is set, filled. Pressed anywhere on the time or the flag, the choices come
 * out of the flag in its place, over what is there: each is set with a press and taken off with another, one at a time,
 * saved at once; cube data stays as it is either way. They go back as one is chosen, and without a change on a press
 * anywhere else, which does nothing more unless it is Next's or the record's line's, on Escape and as the page is scrolled.
 *
 * It lies over the time (`em`: the digits' width), in the box they are in. Space presses what has the focus here
 * (data-own-space); a press by mouse or touch leaves none, so Space goes on to the next solve. A press that comes
 * down by accident after the one that stopped the time never comes here (lib/stop-press.ts, pressesSettle).
 */
export function PenaltySwitch({ record, em, shown = false }: {
  record: SolveRecord;
  em: number;
  /** Drawn open and left so (the component catalog). */
  shown?: boolean;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(shown);
  const time = useRef<HTMLButtonElement>(null);
  const choices = useRef<HTMLSpanElement>(null);
  const went = useRef<{ x: number; y: number } | null>(null);
  const id = useId();
  const { penalty } = record;
  const close = useCallback(() => {
    // By keyboard the focus goes back to the time.
    if (choices.current?.contains(document.activeElement)) time.current?.focus({ preventScroll: true });
    setOpen(false);
  }, []);
  useEscapeKey(close, open && !shown, time);
  useEffect(() => {
    if (!open || shown) return;
    const onPress = (event: PointerEvent) => {
      const at = event.target as Element | null;
      if (choices.current?.contains(at)) return;
      setOpen(false);
      if (at?.closest('.tc-next, .tc-when, [data-ui="SideStrip.primary"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onlyStops(event);
    };
    // The event of a scroll from before they opened may come after it: only one that moves the page from here counts.
    const from = window.scrollY;
    const onScroll = () => { if (Math.abs(window.scrollY - from) >= 1) close(); };
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('scroll', onScroll);
    };
  }, [open, shown, close]);
  const onTime = (event: MouseEvent<HTMLButtonElement>) => {
    const from = went.current;
    went.current = null;
    const byHand = event.detail > 0;
    if (byHand) event.currentTarget.blur();
    if (byHand && from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_PX) return;
    flushSync(() => setOpen(true));
    if (!byHand) (choices.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? choices.current?.querySelector('button'))?.focus({ preventScroll: true });
  };
  const choice = (of: Penalty, name: string, room: string) => {
    const on = penalty === of;
    return (
      <button type="button" aria-pressed={on} aria-label={name} title={name}
        onClick={(event) => {
          if (event.detail > 0) event.currentTarget.blur();
          close();
          selectionHaptic();
          void saveSolve(withPenalty(record, on ? null : of)).catch(() => {});
        }}
        className={`relative inline-flex h-control items-center justify-center rounded-control text-read font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1.5 pointer-coarse:after:inset-x-0 pointer-coarse:after:content-[''] ${room} ${
          on ? IS_ON : 'text-body hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}>
        {NAME[of]}
      </button>
    );
  };
  return (
    <div data-own-space data-open={open || undefined} className="tc-pen" style={{ '--two-em': TWO_DIGITS_EM, '--time-em': em } as CSSProperties}>
      <button ref={time} type="button" data-ui="PenaltySwitch.time" aria-expanded={open} aria-controls={id}
        aria-label={`${t('solve.penalty.title')}${penalty ? `: ${NAME[penalty]}` : ''}`} title={t('solve.penalty.title')}
        onPointerDown={(event) => { went.current = { x: event.clientX, y: event.clientY }; }} onClick={onTime}
        className="tc-press press-none rounded-surface focus-visible:outline-2 focus-visible:outline-emerald-600" />
      <span aria-hidden data-ui="PenaltySwitch.set" data-penalty={penalty} className={`tc-penalty flex h-[26px] items-center gap-pair rounded-control text-read font-semibold ${
        penalty ? `px-item ${IS_ON}` : 'text-faint'}`}>
        <FlagIcon />{penalty && NAME[penalty]}
      </span>
      {/* The flag again, for where they come from; pressed it closes them as the time does. */}
      <span ref={choices} id={id} role="group" aria-label={t('solve.penalty.title')} data-ui="PenaltySwitch" inert={!open}
        onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }}
        className={`tc-choices flex items-center gap-pair p-pair ${FLOATING}`}>
        <span aria-hidden onClick={() => setOpen(false)} className="flex size-control items-center justify-center text-faint"><FlagIcon /></span>
        {choice('plus2', t('solve.penalty.plus2Aria'), 'w-11')}
        {choice('dnf', t('solve.penalty.dnfAria'), 'w-13')}
      </span>
    </div>
  );
}

/**
 * The star before when a solve was recorded (its result and its page): a
 * tap makes it a favourite, filled in the algorithms' star colour, and
 * another takes it off, saved without a word as a penalty is. It is drawn
 * with the record, so it never shows a state it does not have. Off on one
 * of developer mode's sample solves, as is a penalty.
 */
export function FavoriteButton({ record }: { record: SolveRecord }) {
  const { t } = useT();
  const on = record.favorite === true;
  const label = t(on ? 'solve.favorite.remove' : 'solve.favorite.add');
  return (
    <button
      data-ui="FavoriteButton"
      type="button"
      disabled={isSampleId(record.id)}
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => { selectionHaptic(); void saveSolve(withFavorite(record, !on)).catch(() => {}); }}
      className={iconButtonClass(on ? 'starred' : 'plain')}
    >
      <StarIcon filled={on} />
    </button>
  );
}
