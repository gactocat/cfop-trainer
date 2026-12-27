'use client';

import { useEffect, useRef, type RefObject } from 'react';

const GAP = 6;
const MARGIN = 8;

/**
 * Puts a fixed `bubble` by its `anchor`, centred on it and kept inside the
 * window: on the side asked for, or the other when it does not fit there.
 * Written to the element before it is painted, so it never shows in the
 * wrong place (an (i)'s help below it, a replay's pace above it).
 */
export function placeFloating(bubble: HTMLElement, anchor: HTMLElement, side: 'below' | 'above' = 'below') {
  const at = anchor.getBoundingClientRect();
  const { width, height } = bubble.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const right = (viewport?.width ?? window.innerWidth) + (viewport?.offsetLeft ?? 0);
  const bottom = (viewport?.height ?? window.innerHeight) + top;
  const left = Math.min(Math.max(at.left + at.width / 2 - width / 2, MARGIN), right - width - MARGIN);
  const fitsBelow = at.bottom + GAP + height <= bottom - MARGIN;
  const fitsAbove = at.top - GAP - height >= top + MARGIN;
  const below = side === 'below' ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
  bubble.style.left = `${Math.max(MARGIN, left)}px`;
  bubble.style.top = `${below ? at.bottom + GAP : at.top - GAP - height}px`;
  bubble.style.visibility = 'visible';
}

/**
 * Puts a menu by the button that opens it, its text's start or end in line
 * with the button's: below it, or above where there is more room; no taller
 * than that room (it scrolls inside). `beside`: to that side of the button
 * instead (one in iPhone Duo's side strip, whose clock and island would cover
 * a menu over the strip).
 */
export function placeMenu(menu: HTMLElement, button: HTMLElement, beside: 'left' | 'right' | null = null) {
  const at = button.getBoundingClientRect();
  menu.style.maxHeight = '';
  const { width, height } = menu.getBoundingClientRect();
  const [right, bottom] = [window.innerWidth - MARGIN, window.innerHeight - MARGIN];
  let left: number;
  let top: number;
  let room = bottom - MARGIN;
  if (beside) {
    left = beside === 'left' ? at.left - GAP - width : at.right + GAP;
    top = Math.max(MARGIN, Math.min(at.top, bottom - height));
  } else {
    left = at.left + at.width / 2 < window.innerWidth / 2 ? at.left : at.right - width;
    const [under, over] = [bottom - at.bottom - GAP, at.top - GAP - MARGIN];
    const below = height <= under || under >= over;
    room = Math.max(below ? under : over, 0);
    top = below ? at.bottom + GAP : at.top - GAP - Math.min(height, room);
  }
  menu.style.maxHeight = `${Math.min(height, room)}px`;
  menu.style.left = `${Math.max(MARGIN, Math.min(left, right - width))}px`;
  menu.style.top = `${top}px`;
  menu.style.visibility = 'visible';
}

/**
 * Closes an open bubble (`hide`) on a press outside `parts`, Escape (that
 * alone, not a dialog around it; focus goes back to `anchor`), scrolling or
 * resizing. A press outside for which `swallow` says so does only that: it
 * does not also press what is under it (a solve's screen would start its
 * inspection, a tap on the cube would play it). With `scroll` false it stays
 * open as something scrolls: its anchor is in the sticky header, and a page
 * loading scrolls parts of itself.
 */
export function useDismiss(open: boolean, parts: readonly RefObject<HTMLElement | null>[], anchor: RefObject<HTMLElement | null>, hide: () => void, swallow: (target: Element) => boolean, scroll = true) {
  // Read through a ref, so what it swallows follows how it is open (an (i) hovered, then pinned).
  const latest = useRef({ parts, swallow });
  useEffect(() => { latest.current = { parts, swallow }; });
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element;
      const { parts, swallow } = latest.current;
      if (parts.some((part) => part.current?.contains(target))) return;
      hide();
      if (!swallow(target)) return;
      event.stopPropagation();
      const eat = (next: Event) => { next.stopPropagation(); if (next.type === 'click') next.preventDefault(); };
      for (const type of ['pointerup', 'click'] as const) document.addEventListener(type, eat, { capture: true, once: true });
      // A drag or a scroll ends with no click: stop waiting for one.
      setTimeout(() => { for (const type of ['pointerup', 'click'] as const) document.removeEventListener(type, eat, true); }, 700);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      hide();
      anchor.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
    if (scroll) window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [open, hide, anchor, scroll]);
}
