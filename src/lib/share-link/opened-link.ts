// The data of the short link open now (/s/<id>), which its address does not
// hold as /s?d= does: set by its page (SharedSolvePage), read by the header
// for the page's title. In memory only.

let data: string | null = null;
const listeners = new Set<() => void>();

export const getOpenedLink = () => data;
export const getOpenedLinkServer = () => null;
export function subscribeOpenedLink(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setOpenedLink(next: string | null) {
  if (next === data) return;
  data = next;
  for (const listener of listeners) listener();
}
