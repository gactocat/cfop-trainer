'use client';

import { useT } from '@/hooks/useT';
import { isSampleId } from '@/lib/dev-mode/dev-mode-settings';
import { saveSolve } from '@/lib/solve-store';
import { withFavorite, withPenalty, type Penalty, type SolveRecord } from '@/lib/solve/solve-record';
import { buttonClass, iconButtonClass, StarIcon } from './ui';
import { selectionHaptic } from '@/lib/haptics';

// +2 and DNF, each set or taken off with a tap (one at a time). Cube data
// stays as it is either way.
export function PenaltyButtons({ record, onChange }: {
  record: SolveRecord;
  /** For a record that is not kept yet (in front of the camera): takes the changed one, which is otherwise saved. */
  onChange?: (record: SolveRecord) => void;
}) {
  const { t } = useT();
  const toggle = (penalty: Penalty) => {
    const changed = withPenalty(record, record.penalty === penalty ? null : penalty);
    if (onChange) onChange(changed);
    else void saveSolve(changed).catch(() => {});
  };
  const button = (penalty: Penalty, label: string, aria: string) => {
    const on = record.penalty === penalty;
    return (
      <button
        type="button"
        disabled={isSampleId(record.id)}
        aria-pressed={on}
        aria-label={aria}
        title={aria}
        onClick={() => { selectionHaptic(); toggle(penalty); }}
        className={`${buttonClass(on ? 'pressed' : 'secondary', 'sm')} font-mono tabular-nums`}
      >
        {label}
      </button>
    );
  };
  return (
    <span data-ui="PenaltyButtons" className="inline-flex items-center gap-1.5">
      {button('plus2', '+2', t('solve.penalty.plus2Aria'))}
      {button('dnf', 'DNF', t('solve.penalty.dnfAria'))}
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
      className={iconButtonClass(on ? 'ghostStarred' : 'ghost', false, 'sm')}
    >
      <StarIcon filled={on} />
    </button>
  );
}
