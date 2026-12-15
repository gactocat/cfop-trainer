// Whether leaving the page now would lose or hold up something: a save on
// its way to the account, or a write to IndexedDB not finished yet. The
// stores that keep such things add a guard; while any holds, a move is not
// made a full page load (lib/deploy-watch.ts).

const guards = new Set<() => boolean>();

export function addLeaveGuard(guard: () => boolean): () => void {
  guards.add(guard);
  return () => { guards.delete(guard); };
}

export const leaveHeld = () => [...guards].some((guard) => guard());

// Links a full page load would end, such as a smart cube's Web Bluetooth
// connection. A move is not made a full load while one is up either, but
// unlike a save they do not hold the reload after a chunk error: that page
// is broken already.
const links = new Set<() => boolean>();

export function addLinkGuard(guard: () => boolean): () => void {
  links.add(guard);
  return () => { links.delete(guard); };
}

export const linkHeld = () => [...links].some((guard) => guard());

/** Counts writes in flight; its guard holds while any is. */
export function writeCounter() {
  let writing = 0;
  return {
    held: () => writing > 0,
    async run<T>(write: () => Promise<T>): Promise<T> {
      writing++;
      try { return await write(); }
      finally { writing--; }
    },
  };
}
