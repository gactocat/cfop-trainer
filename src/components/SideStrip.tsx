'use client';

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHeaderSlot } from '@/hooks/useHeaderSlot';
import { STRIP_ACTIONS_ID, STRIP_PRIMARY_ID } from '@/lib/header-slots';
import { getSideStrip, getSideStripServerSnapshot, startSideStrip, subscribeSideStrip, type SideStrip } from '@/lib/side-strip';
import { useOutOfSight } from './KeptScreen';
import { ICON_GROUP } from './ui';

/** iPhone Duo's side strip in the iOS app, null everywhere else (lib/side-strip.ts). */
export function useSideStrip(): SideStrip | null {
  useEffect(startSideStrip, []);
  return useSyncExternalStore(subscribeSideStrip, getSideStrip, getSideStripServerSnapshot);
}

/**
 * A page's own header icons (or, `primary`, its primary button: Random,
 * Timer, Next; primaryIconButtonClass, at the very foot) (records, times, session, a list's Select), set
 * in the strip's lower group instead of the header: drawn only while there
 * is a strip, and not for a screen kept out of sight behind a page of its
 * own (KeptScreen). Each is a grouped icon button (groupedIconButtonClass).
 */
export function StripPortal({ children, primary = false }: { children: ReactNode; primary?: boolean }) {
  const slot = useHeaderSlot(primary ? STRIP_PRIMARY_ID : STRIP_ACTIONS_ID);
  const hidden = useOutOfSight();
  return slot && !hidden && createPortal(children, slot);
}

/** The groups' column: a little wider than the bar (48 px), centred on it, not on the strip. */
const COLUMN = 56;
/** The lower group's place, kept on every page (one button and its frame), so the middle group stays put from page to page. */
const LOWER = 46;

/**
 * The strip's two groups, each one frame (ICON_GROUP): `nav` (home, back,
 * forward) in the middle of the room between the clock and the Dynamic
 * Island and the lower group's place, and the page's own icons at the foot,
 * shown only when it has some, then the screen's primary button on its own.
 * Where the room cannot hold them all (a phone on its side with a Live
 * Activity) nothing overlaps: the strip scrolls. The whole strip steps aside while timing
 * (data-strip-hide, globals.css).
 */
export function SideStripColumn({ strip, nav, slotRef, primaryRef }: { strip: SideStrip; nav: ReactNode; slotRef: (element: HTMLElement | null) => void; primaryRef: (element: HTMLElement | null) => void }) {
  return (
    <nav data-ui="SideStrip" data-strip-hide="" style={{ left: strip.x + strip.width / 2 - COLUMN / 2, width: COLUMN, top: strip.top, height: strip.bottom - strip.top }}
      className="fixed z-20 flex flex-col items-center gap-3 overflow-y-auto overscroll-contain py-2 [scrollbar-width:none] [&_:is(a,button)>svg]:size-5">
      <div className="flex min-h-fit flex-1 items-center">
        <div data-ui="SideStrip.nav" className={ICON_GROUP}>{nav}</div>
      </div>
      <div className="flex shrink-0 flex-col items-center justify-end gap-3" style={{ minHeight: LOWER }}>
        <div id={STRIP_ACTIONS_ID} ref={slotRef} data-ui="SideStrip.page" className={`${ICON_GROUP} empty:hidden`} />
        <div id={STRIP_PRIMARY_ID} ref={primaryRef} data-ui="SideStrip.primary" className="flex empty:hidden" />
      </div>
    </nav>
  );
}
