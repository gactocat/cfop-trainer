'use client';

// The trial's own parts (lib/trial/trial.ts), on this branch alone: its switch, and today's shapes beside the new ones.

import { useSyncExternalStore, type ReactNode } from 'react';
import { getTrial, getTrialServer, setTrial, subscribeTrial, type Trial } from '@/lib/trial/trial';
import { buttonClass, Segmented, type ButtonKind } from './ui';

export const useTrial = () => useSyncExternalStore(subscribeTrial, getTrial, getTrialServer);

/** A button stretched to its line and 44 px tall, as on main. */
export const oldButtonClass = (kind: ButtonKind) => `${buttonClass(kind)} h-row! w-full`;

/** What to look at, over what it changes: every shape on Stats, the old and the new in the Share dialog, the form's in the account's. */
export function TrialSwitch({ of, className = '' }: { of: 'stats' | 'share' | 'signIn'; className?: string }) {
  const trial = useTrial();
  const line = (choice: ReactNode) => (
    <div data-ui="TrialSwitch" className={`flex items-center gap-item ${className}`}>
      <span className="shrink-0 text-note text-faint">見本</span>{choice}
    </div>
  );
  if (of === 'signIn') {
    return line(<Segmented<Trial['signIn']> label="見本" value={trial.signIn} onChange={(signIn) => setTrial({ signIn })}
      options={[{ value: 'full', label: '今の形' }, { value: 'small', label: '小さい形' }]} />);
  }
  if (of === 'share') {
    return line(<Segmented<'old' | 'new'> label="見本" value={trial.all === 'old' ? 'old' : 'new'} onChange={(next) => setTrial({ all: next === 'old' ? 'old' : trial.all === 'old' ? 'a' : trial.all })}
      options={[{ value: 'old', label: '今の形' }, { value: 'new', label: '新しい形' }]} />);
  }
  return line(<Segmented<Trial['all']> label="見本" value={trial.all} onChange={(all) => setTrial({ all })}
    className="max-[359px]:[&_button]:px-pair"
    options={[{ value: 'old', label: '今の形' }, { value: 'a', label: 'A 見出し右' }, { value: 'b', label: 'B 下中央' }, { value: 'c', label: 'C 下右' }]} />);
}
