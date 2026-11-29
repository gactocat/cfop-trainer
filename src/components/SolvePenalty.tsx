'use client';

import { useT } from '@/hooks/useT';
import { saveSolve } from '@/lib/solve-store';
import { withPenalty, type Penalty, type SolveRecord } from '@/lib/solve/solve-record';
import { buttonClass } from './ui';

// +2 and DNF, each set or taken off with a tap (one at a time). Cube data
// stays as it is either way.
export function PenaltyButtons({ record }: { record: SolveRecord }) {
  const { t } = useT();
  const toggle = (penalty: Penalty) => {
    void saveSolve(withPenalty(record, record.penalty === penalty ? null : penalty)).catch(() => {});
  };
  const button = (penalty: Penalty, label: string, aria: string) => {
    const on = record.penalty === penalty;
    return (
      <button
        type="button"
        aria-pressed={on}
        aria-label={aria}
        title={aria}
        onClick={() => toggle(penalty)}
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
