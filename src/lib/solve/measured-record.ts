// The record a solve shown scaled (shown-solve.ts) was made from. A shown
// record's times are for the screen only: what is saved (and the start of a
// link or a post, shown-link.ts), and what is read from the turns alone (the stages' ends), goes back to the
// record measured. Pure; no other imports, so the readers can use it.

const measured = new WeakMap<object, object>();

/** The measured record `record` was shown from, or `record` itself. */
export const measuredRecord = <T extends object>(record: T): T => (measured.get(record) as T | undefined) ?? record;

/** Note `shown` as shown from `record`. */
export const markShown = (shown: object, record: object) => { measured.set(shown, record); };
