// A trial on this branch alone, not for main: revert its commit to take it out. Today's shape of the buttons and
// the new one, three places for "Show all" and two looks of the sign-in form, chosen on the screen (TrialSwitch)
// and kept on the device.

export const TRIALS = {
  /** 'old': as on main. Else the new shape, with "Show all" at the right of the list's name, or at its end in the middle or at the right. */
  all: ['old', 'a', 'b', 'c'],
  /** 'full': the sign-in form's buttons as large as its boxes, as on main. */
  signIn: ['full', 'small'],
} as const;
export type Trial = { [K in keyof typeof TRIALS]: (typeof TRIALS)[K][number] };

const KEY = 'cfop:trial-buttons';
const FIRST: Trial = { all: 'a', signIn: 'full' };
const listeners = new Set<() => void>();
let now: Trial | null = null;

export const getTrialServer = (): Trial => FIRST;
export function getTrial(): Trial {
  if (now === null) {
    now = FIRST;
    try {
      const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
      now = { all: TRIALS.all.find((value) => value === kept.all) ?? FIRST.all, signIn: TRIALS.signIn.find((value) => value === kept.signIn) ?? FIRST.signIn };
    } catch { /* the first ones */ }
  }
  return now;
}
export function subscribeTrial(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setTrial(change: Partial<Trial>) {
  now = { ...getTrial(), ...change };
  try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* for this visit alone */ }
  listeners.forEach((listener) => listener());
}
