'use client';

// Study only (branch study/f2l-card-to-3d, never for main): the ways from the
// F2L list's card to the case page's 3D cube, side by side on a real device.
// On the F2L list and its cases only, at the window's lower left corner; the
// one picked holds for both and is kept.

import { usePathname } from '@/hooks/useAppNavigation';
import { selectionHaptic } from '@/lib/haptics';
import { PLANS, setPlan, usePlan, type Plan } from '@/lib/study-f2l-morph';

const NAMES: Record<Plan, [string, string]> = {
  now: ['今', 'Today'],
  a: ['A', 'The 3D cube fades in over the flat one'],
  b: ['B', 'The 3D cube’s light comes up'],
  c: ['C', 'The list lit too'],
  ca: ['C+A', 'The list lit too, and the 3D cube fades in'],
  d: ['D', 'The list flat, the light arrives as the card grows'],
};

export function StudyMorphPicker() {
  const plan = usePlan();
  const pathname = usePathname();
  if (!/^(\/ja)?\/f2l(\/F2L-\d+)?$/.test(pathname)) return null;
  return (
    <div data-ui="StudyMorphPicker" data-timer-hide translate="no" role="radiogroup" aria-label="Card to 3D cube"
      style={{ viewTransitionName: 'study-picker' }}
      className="fixed bottom-[max(6px,env(safe-area-inset-bottom))] left-[max(6px,env(safe-area-inset-left))] z-40 flex gap-px rounded-lg border border-zinc-300 bg-zinc-100/95 p-0.5 text-zinc-500 select-none dark:border-zinc-700 dark:bg-zinc-800/95 dark:text-zinc-400">
      {PLANS.map((id) => (
        <button key={id} type="button" role="radio" aria-checked={id === plan} title={NAMES[id][1]} lang={id === 'now' ? 'ja' : undefined}
          onClick={() => { if (id !== plan) { selectionHaptic(); setPlan(id); } }}
          className={`h-8 min-w-8 rounded-md px-1.5 text-xs font-medium ${id === plan ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-600 dark:text-zinc-50' : ''}`}>
          {NAMES[id][0]}
        </button>
      ))}
    </div>
  );
}
