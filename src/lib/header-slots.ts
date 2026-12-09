// Places in the app header that a page fills through a portal: the list
// pages put their case selection and random practice there.
export const HEADER_ACTIONS_ID = 'header-actions';
export const HEADER_TOOLBAR_ID = 'header-toolbar';
/** iPhone Duo's side strip (SideStrip.tsx): the icons a page adds, down it. */
export const STRIP_ACTIONS_ID = 'strip-actions';
/** The screen's primary button (Random, Next, Timer), at the foot of the side strip. */
export const STRIP_PRIMARY_ID = 'strip-primary';

export type HeaderSlotId = typeof HEADER_ACTIONS_ID | typeof HEADER_TOOLBAR_ID | typeof STRIP_ACTIONS_ID | typeof STRIP_PRIMARY_ID;

// The slots' elements, set by the header as it mounts. A page must not look
// a slot up in the document while rendering: coming from the top page, which
// has no header, the header and the page mount in the same commit, so the
// slot is not in the document yet, and nothing would draw the page's
// controls again once it is. Pages follow these instead (useHeaderSlot).
const slots = new Map<HeaderSlotId, HTMLElement>();
const listeners = new Set<() => void>();

function setSlot(id: HeaderSlotId, element: HTMLElement | null) {
  if ((slots.get(id) ?? null) === element) return;
  if (element) slots.set(id, element);
  else slots.delete(id);
  for (const listener of listeners) listener();
}

/** The header's ref for a slot (stable, so it is set only as the slot mounts and unmounts). */
export const headerSlotRef: Record<HeaderSlotId, (element: HTMLElement | null) => void> = {
  [HEADER_ACTIONS_ID]: (element) => setSlot(HEADER_ACTIONS_ID, element),
  [HEADER_TOOLBAR_ID]: (element) => setSlot(HEADER_TOOLBAR_ID, element),
  [STRIP_ACTIONS_ID]: (element) => setSlot(STRIP_ACTIONS_ID, element),
  [STRIP_PRIMARY_ID]: (element) => setSlot(STRIP_PRIMARY_ID, element),
};

export function subscribeHeaderSlots(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getHeaderSlot(id: HeaderSlotId): HTMLElement | null {
  return slots.get(id) ?? null;
}

/** Marks a control that a running timer's press anywhere leaves alone (useHoldTimer): the header's back button. */
export const TIMER_LEAVE_ATTR = 'data-timer-leave';
