// A new account whose person has not chosen yet how to start it (with this
// device's data, or fresh) is noted on this device by its user's id, for as
// long as that is open. The head script keeps the place of the line that says
// so (components/AccountChoice.tsx) from the first paint by it. Device only.

export const ACCOUNT_CHOICE_KEY = 'cfop:account-choice:v1';
/** Set on <html> while the line has its place; see globals.css. */
export const ACCOUNT_CHOICE_ATTRIBUTE = 'data-account-choice';

/** The user whose choice is open, or null. */
export function openChoice(): string | null {
  try { return window.localStorage.getItem(ACCOUNT_CHOICE_KEY); } catch { return null; }
}
export function noteChoice(userId: string | null) {
  if (typeof window === 'undefined' || openChoice() === userId) return;
  try {
    if (userId === null) window.localStorage.removeItem(ACCOUNT_CHOICE_KEY);
    else window.localStorage.setItem(ACCOUNT_CHOICE_KEY, userId);
  } catch { /* Blocked storage: the line comes a moment later. */ }
}
