// The last setups each case was given in random practice, so that the next
// one is another (practice-setup.ts). By case, whichever algorithm or AUF it
// was set up with and however many others came between. On this device only,
// in localStorage directly: a reload, a new visit or the drills go on from
// there, and nothing of it enters the account document.

export const SHOWN_SETUPS_KEY = 'cfop:practice-setups:v1';
/**
 * How many of a case's setups are kept from coming again. A case has some 15
 * to 30 short ones: remembering more makes the setups longer.
 */
export const SETUPS_REMEMBERED = 10;

type Shown = Record<string, string[]>;
/** As last read or written here, for storage that is blocked or full. */
let last: Shown = {};
let stored = true;

function read(): Shown {
  // Anew each time: another tab may have added some.
  if (stored) try {
    const value: unknown = JSON.parse(window.localStorage.getItem(SHOWN_SETUPS_KEY) ?? '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) last = value as Shown;
  } catch { /* What is known here, then. */ }
  return last;
}

/** The case's last setups, the newest last. */
export function recentSetups(caseId: string): string[] {
  const shown = read();
  const setups: unknown = Object.hasOwn(shown, caseId) ? shown[caseId] : null;
  return Array.isArray(setups) ? setups.filter((setup) => typeof setup === 'string') : [];
}

export function rememberSetup(caseId: string, setup: string): void {
  last = { ...read(), [caseId]: [...recentSetups(caseId).filter((s) => s !== setup), setup].slice(-SETUPS_REMEMBERED) };
  try {
    window.localStorage.setItem(SHOWN_SETUPS_KEY, JSON.stringify(last));
    stored = true;
  } catch {
    stored = false;
  }
}
