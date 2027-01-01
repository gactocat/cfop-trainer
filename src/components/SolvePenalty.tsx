'use client';

import { useT } from '@/hooks/useT';
import { isSampleId } from '@/lib/dev-mode/dev-mode-settings';
import { saveSolve } from '@/lib/solve-store';
import { withFavorite, withPenalty, type Penalty, type SolveRecord } from '@/lib/solve/solve-record';
import { Icon, iconButtonClass, StarIcon } from './ui';
import { selectionHaptic } from '@/lib/haptics';

const FlagIcon = () => <Icon className="size-3.5"><path d="M5 21V4c4.5-2.2 9.5 2.2 14 0v10c-4.5 2.2-9.5-2.2-14 0" /></Icon>;

/**
 * +2 and DNF by the time they belong to: a low track (26 px) named by a flag, which is not pressed. Each is set with a
 * press and taken off with another, one at a time, saved at once; cube data stays as it is either way. All of it is
 * faint until one is on, then that one is filled and the flag dark. It is as wide whichever is on, so nothing moves.
 *
 * Space presses the one that has the focus (data-own-space) and does not go on to the next solve. A press by mouse or
 * touch leaves no focus here, so Space goes on as before.
 */
export function PenaltySwitch({ record }: { record: SolveRecord }) {
  const { t } = useT();
  const button = (penalty: Penalty, label: string, name: string, room: string) => {
    const on = record.penalty === penalty;
    return (
      <button type="button" disabled={isSampleId(record.id)} aria-pressed={on} aria-label={name} title={name}
        onClick={(event) => {
          if (event.detail > 0) event.currentTarget.parentElement?.querySelector<HTMLElement>(':focus')?.blur();
          selectionHaptic();
          void saveSolve(withPenalty(record, on ? null : penalty)).catch(() => {});
        }}
        className={`relative inline-flex h-[22px] items-center justify-center rounded-[calc(var(--radius-control)-2px)] text-note font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-[11px] pointer-coarse:after:content-[''] ${room} ${
          on ? 'bg-zinc-700 text-white dark:bg-zinc-200 dark:text-zinc-900' : 'text-faint hover:text-body'}`}>
        {label}
      </button>
    );
  };
  return (
    <span role="group" aria-label={t('solve.penalty.title')} data-ui="PenaltySwitch" data-own-space className="inline-flex h-[26px] shrink-0 items-center gap-0.5 rounded-control bg-zinc-100 p-0.5 dark:bg-zinc-800">
      <span aria-hidden className={`pl-pair flex ${record.penalty ? 'text-body' : 'text-faint'}`}><FlagIcon /></span>
      {button('plus2', '+2', t('solve.penalty.plus2Aria'), 'w-7 pointer-coarse:after:-left-item pointer-coarse:after:right-0')}
      {button('dnf', 'DNF', t('solve.penalty.dnfAria'), 'w-[38px] pointer-coarse:after:left-0 pointer-coarse:after:-right-item')}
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
