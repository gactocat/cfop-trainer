'use client';

import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { placeFloating, useDismiss } from '@/hooks/useFloating';
import { useT } from '@/hooks/useT';
import { isSampleId } from '@/lib/dev-mode/dev-mode-settings';
import { saveSolve } from '@/lib/solve-store';
import { withFavorite, withPenalty, type Penalty, type SolveRecord } from '@/lib/solve/solve-record';
import { buttonClass, FLOATING, Icon, iconButtonClass, Segmented, StarIcon } from './ui';
import { selectionHaptic } from '@/lib/haptics';

type Choice = Penalty | 'none';
const TAG: Record<Penalty, string> = { plus2: '+2', dnf: 'DNF' };

/** None, +2 or DNF, one of them always on, saved at once. Cube data stays as it is either way. */
export function PenaltyChoice({ record, onChosen }: { record: SolveRecord; onChosen?: () => void }) {
  const { t } = useT();
  const disabled = isSampleId(record.id);
  return (
    <span data-ui="PenaltyChoice" className="inline-flex">
      <Segmented<Choice> label={t('solve.penalty.title')} value={record.penalty ?? 'none'}
        onChange={(next) => {
          const penalty = next === 'none' ? null : next;
          if (penalty !== (record.penalty ?? null)) void saveSolve(withPenalty(record, penalty)).catch(() => {});
          onChosen?.();
        }}
        options={[
          { value: 'none', label: t('solve.penalty.none'), disabled },
          { value: 'plus2', label: TAG.plus2, name: t('solve.penalty.plus2Aria'), disabled },
          { value: 'dnf', label: TAG.dnf, name: t('solve.penalty.dnfAria'), disabled },
        ]} />
    </span>
  );
}

const FlagIcon = () => <Icon><path d="M5 21V4c4.5-2.2 9.5 2.2 14 0v10c-4.5 2.2-9.5-2.2-14 0" /></Icon>;

/**
 * The penalty of the time it stands by: a quiet flag, or +2 / DNF in a frame
 * once one is set. It opens the choice (PenaltyChoice) in a bubble over it,
 * which closes with the choice, on a press outside, Escape or Tab; while it is
 * open Space is its own and does not go on to the next solve (data-app-overlay).
 */
export function PenaltyFlag({ record }: { record: SolveRecord }) {
  const { t } = useT();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const hide = useCallback(() => setOpen(false), []);
  const close = () => {
    button.current?.focus({ preventScroll: true });
    hide();
  };
  useLayoutEffect(() => {
    if (!open || !bubble.current || !button.current) return;
    placeFloating(bubble.current, button.current, 'above');
    bubble.current.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, [open]);
  useDismiss(open, [button, bubble], button, hide, () => true);
  // The bubble is in the body, out of the page's order: the arrows go round its options, and Tab goes on from the button.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Tab') return close();
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
    options[(options.indexOf(document.activeElement as HTMLElement) + step + options.length) % options.length]?.focus({ preventScroll: true });
  };
  const title = t('solve.penalty.title');
  const tag = record.penalty && TAG[record.penalty];
  return (
    <span data-ui="PenaltyFlag" data-penalty={record.penalty} className="inline-flex">
      <button ref={button} type="button" disabled={isSampleId(record.id)} onClick={() => setOpen(!open)}
        aria-label={tag ? `${title}: ${tag}` : title} title={title} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        className={tag ? buttonClass('on') : iconButtonClass()}>
        {tag ?? <FlagIcon />}
      </button>
      {open && createPortal(
        <div ref={bubble} id={id} role="dialog" aria-label={title} data-ui="PenaltyFlag.bubble" data-app-overlay onKeyDown={onKeyDown}
          style={{ left: 0, top: 0, visibility: 'hidden' }}
          className={`${FLOATING} fixed z-[70] w-max max-w-[calc(100vw-1rem)] p-part`}>
          <p aria-hidden className="pb-item text-note font-medium text-faint">{title}</p>
          <PenaltyChoice record={record} onChosen={close} />
        </div>,
        document.body,
      )}
    </span>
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
