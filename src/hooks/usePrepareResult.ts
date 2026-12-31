'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/hooks/useT';
import { hasDrawn } from '@/lib/cube-look';
import { ResultPreparer, type PrepareEnv } from '@/lib/prepare-result';
import { subscribeTurns } from '@/lib/smart-cube-store';
import { trialNeeds, trialPrepare } from '@/lib/solve-trial';
import { resultWork } from '@/lib/solve/result-work';
import type { SolveMode } from '@/lib/solve/solve-modes';
import type { SolveRecord } from '@/lib/solve/solve-record';

/** Between two pieces at the most: where the browser does not tell when it is idle (Safari and the iOS app), or is not for longer. */
const APART_MS = 30;

const page: PrepareEnv = {
  now: () => performance.now(),
  after(ms, work) {
    const timer = setTimeout(work, ms);
    return () => clearTimeout(timer);
  },
  idle(work) {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback((deadline) => work(() => (deadline.didTimeout ? APART_MS : deadline.timeRemaining())), { timeout: APART_MS });
      return () => window.cancelIdleCallback(id);
    }
    return page.after(APART_MS, () => work(() => APART_MS));
  },
  drawn() {
    const player = document.querySelector<HTMLElement>('main twisty-player');
    return player !== null && hasDrawn(player);
  },
  // Chromium alone tells; elsewhere a press waits for the piece under way, 6 ms or a step more.
  pressWaits: () => (navigator as Navigator & { scheduling?: { isInputPending?(): boolean } }).scheduling?.isInputPending?.() ?? false,
};

/**
 * Makes ahead what the first result works out (prepare-result.ts says when),
 * while `ready`: the scramble is on the screen and nobody is timing.
 * `history` is what the result will be judged against (undefined while it loads).
 */
export function usePrepareResult({ mode, ready, history }: { mode: SolveMode; ready: boolean; history: readonly SolveRecord[] | undefined }) {
  const { intl } = useT();
  const [preparer] = useState(() => new ResultPreparer(page, process.env.NEXT_PUBLIC_CUBE_TRIAL === '1' ? trialPrepare : undefined));
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') trialNeeds(history ? { mode, history, intl } : null);
    preparer.setWork(history ? () => resultWork({ mode, history, intl }) : null);
  }, [preparer, mode, history, intl]);
  useEffect(() => { preparer.setOpen(ready); }, [preparer, ready]);
  useEffect(() => {
    const press = () => preparer.press();
    const release = () => preparer.release();
    const offTurns = subscribeTurns(() => preparer.turn());
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, press, true);
    for (const type of ['pointerup', 'pointercancel', 'keyup']) window.addEventListener(type, release, true);
    return () => {
      offTurns();
      for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, press, true);
      for (const type of ['pointerup', 'pointercancel', 'keyup']) window.removeEventListener(type, release, true);
      preparer.setOpen(false);
    };
  }, [preparer]);
}
