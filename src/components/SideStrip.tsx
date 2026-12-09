'use client';

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHeaderSlot } from '@/hooks/useHeaderSlot';
import { STRIP_ACTIONS_ID } from '@/lib/header-slots';
import { getSideStrip, getSideStripServerSnapshot, startSideStrip, subscribeSideStrip, type SideStrip } from '@/lib/side-strip';
import { useOutOfSight } from './KeptScreen';

/** iPhone Duo's side strip in the iOS app, null everywhere else (lib/side-strip.ts). */
export function useSideStrip(): SideStrip | null {
  useEffect(startSideStrip, []);
  return useSyncExternalStore(subscribeSideStrip, getSideStrip, getSideStripServerSnapshot);
}

/**
 * Where a page's icons go down the strip, top to bottom: the page under
 * this one (records, times, session), the list's Select, the screen's
 * tools (the smart cube, a new scramble, settings), then Share.
 */
const ORDER = { page: 'order-1', select: 'order-2', tools: 'order-3', share: 'order-4' } as const;

/**
 * A page's icons, set down the side strip: drawn only while there is one
 * (the page draws them in their usual place otherwise), and not for a
 * screen kept out of sight behind a page of its own (KeptScreen). They step
 * aside while timing, as the header's do (globals.css, data-strip-hide).
 */
export function StripPortal({ order, children }: { order: keyof typeof ORDER; children: ReactNode }) {
  const slot = useHeaderSlot(STRIP_ACTIONS_ID);
  const hidden = useOutOfSight();
  return slot && !hidden && createPortal(
    <div data-strip-hide="" className={`${ORDER[order]} flex flex-col items-center gap-3`}>{children}</div>,
    slot,
  );
}

/**
 * The strip's column: its buttons from under the clock and the Dynamic
 * Island down, centred on the bar (48 px wide, not the strip's middle), 44
 * px apart (the least touch target), so six fit down a phone on its side. The column is a little wider than the bar,
 * for a connected smart cube's battery, and scrolls should a short window
 * not hold every button. Every button is a bare icon button (iconButtonClass's
 * ghost) with its icon drawn at one size. `lead` is the home and back
 * buttons (AppHeader).
 */
const COLUMN = 64;
export function SideStripColumn({ strip, lead, slotRef }: { strip: SideStrip; lead: ReactNode; slotRef: (element: HTMLElement | null) => void }) {
  return (
    <nav data-ui="SideStrip" style={{ left: strip.x + strip.width / 2 - COLUMN / 2, width: COLUMN, top: strip.top, height: strip.bottom - strip.top }}
      className="@container fixed z-20 [&_:is(a,button)>svg]:size-5 flex flex-col items-center gap-3 overflow-y-auto overscroll-contain py-2 [scrollbar-width:none]">
      {lead}
      <div id={STRIP_ACTIONS_ID} ref={slotRef} className="contents" />
    </nav>
  );
}
