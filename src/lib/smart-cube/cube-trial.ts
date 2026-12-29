// The Android trial build's record of what happened with a smart cube, step
// by step, so one failed try on a phone tells why: shown in the smart cube
// dialog (CubeTrialLog) and copied from there as text by hand. It names
// devices nearby and MACs, so it is kept in memory only, never saved or sent.
//
// Only a build made with NEXT_PUBLIC_CUBE_TRIAL=1 has it. What writes to
// it is apart (cube-trial-client.ts, CubeTrialLog.tsx) and loaded where that
// flag itself is compared, not a constant from here: only then does the
// compiler leave it out of every other build (scripts/verify-no-cube-trial.mts). android/app/build.gradle
// refuses to put a trial build in a release.

const KEEP = 600;
let lines: readonly string[] = [];
const listeners = new Set<() => void>();
const EMPTY: readonly string[] = [];

/** Notes a step, with the time of day. */
export function noteTrial(text: string) {
  const now = new Date();
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}`;
  lines = [...lines, `${time} ${text}`].slice(-KEEP);
  listeners.forEach((listener) => listener());
}

export const trialLines = () => lines;
export const noTrialLines = () => EMPTY;
export function subscribeTrial(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function clearTrial() {
  lines = [];
  listeners.forEach((listener) => listener());
}
