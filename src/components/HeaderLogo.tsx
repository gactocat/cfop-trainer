'use client';

import Image from 'next/image';
import Link from '@/components/LocaleLink';
import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { afterTransitionStart } from '@/lib/page-motion';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { HEADER_ACTIONS_ID, HEADER_LABELS_ATTR, HEADER_LINK_ATTR, TIMER_LEAVE_ATTR } from '@/lib/header-slots';
import { BrandStack } from './BrandName';

/** Room kept between the icon's tap area and the title or the page's icons. */
const ICON_GAP = 8;
/** Room kept for the cube and the name: wider, so they show only on a wide header (a tablet's, a computer's), not a phone's. */
const FULL_GAP = 64;
/** A tap area's least width on a touch screen (TOUCH in ui.tsx), and the icon's: 44 square. */
const TAP = 44;

type Shown = 'full' | 'icon' | 'none';
/** The cube and the name: their height (--h), and the whole of them is the tap area. */
const FULL_CLASS = 'flex items-center gap-item px-pair [--h:36px]';
type Room = { left: number; right: number };

/**
 * What the logo, centred at `middle`, must stay clear of: for the drawn
 * parts (the title, its (i), the page's icons) the nearest edge either side
 * of the middle, and the same for their controls' tap areas, which on a
 * touch screen reach out to 44 px (an (i), a 32 px icon button). Something
 * across the middle leaves no room.
 */
function roomAround(row: HTMLElement, middle: number): { drawn: Room; tap: Room } {
  const box = row.getBoundingClientRect();
  const style = getComputedStyle(row);
  const edge = { left: box.left + parseFloat(style.paddingLeft), right: box.right - parseFloat(style.paddingRight) };
  const drawn = { ...edge };
  const tap = { ...edge };
  const take = (room: Room, left: number, right: number) => {
    if ((left + right) / 2 < middle) room.left = Math.max(room.left, right);
    else room.right = Math.min(room.right, left);
  };
  const title = row.querySelector<HTMLElement>('[data-ui="HeaderTitle"]');
  const slot = row.querySelector<HTMLElement>(`#${HEADER_ACTIONS_ID}`);
  for (const part of [title, ...(slot ? Array.from(slot.children) : [])]) {
    if (!part) continue;
    const rect = part.getBoundingClientRect();
    if (rect.width === 0) continue;
    take(drawn, rect.left, rect.right);
    for (const control of part.querySelectorAll('a, button')) {
      const { left, right, width } = control.getBoundingClientRect();
      const reach = Math.max(0, (TAP - width) / 2);
      take(tap, left - reach, right + reach);
    }
  }
  return { drawn, tap };
}

/** How far the icon may move off the middle, toward the freer side, where it fits only so. */
const ICON_SHIFT = 6;

/**
 * How far below the row's middle each logo is drawn, so it looks centred:
 * the two-line logo's weight sits high (a bold CFOP over a light Trainer),
 * and the cube's bright top face makes the icon look high too.
 */
const DROP: Record<Exclude<Shown, 'none'>, number> = { full: 3, icon: 1 };

/**
 * Where a logo `width` wide fits, `gap` clear of what is drawn and its tap
 * area clear of the controls': its offset from the middle (0 where it fits
 * there, else the least move up to `shift`), or null where it does not fit.
 */
function placeAt(width: number, gap: number, shift: number, middle: number, { drawn, tap }: { drawn: Room; tap: Room }): number | null {
  const half = Math.max(width, TAP) / 2;
  const least = Math.max(drawn.left + half + gap, tap.left + half) - middle;
  const most = Math.min(drawn.right - half - gap, tap.right - half) - middle;
  if (least > most) return null;
  const offset = Math.min(Math.max(0, least), most);
  return Math.abs(offset) <= shift ? offset : null;
}

type Place = { shown: Shown; offset: number };

/** Where the logo goes in the row as it is drawn now, `full` being the width of the cube and the name. */
function placeIn(row: HTMLElement, full: number): Place & { room: Room; middle: number } {
  const box = row.getBoundingClientRect();
  const middle = box.left + box.width / 2;
  const room = roomAround(row, middle);
  const fullAt = placeAt(full, FULL_GAP, 0, middle, room);
  const iconAt = placeAt(TAP, ICON_GAP, ICON_SHIFT, middle, room);
  const place: Place = fullAt !== null ? { shown: 'full', offset: 0 } : iconAt !== null ? { shown: 'icon', offset: iconAt } : { shown: 'none', offset: 0 };
  return { ...place, room: room.drawn, middle };
}

/**
 * Shows the words of the row's links to other screens (HeaderPageLink) where
 * there is room for them, else their icons alone; true when that changed. The
 * back button and the title come first, then the logo, then the words: they
 * show only beside a logo that stays what and where it is without them. Beside
 * the cube alone they are also no wider than the title's side. That side then
 * says when the name joins the cube, so words shown on a narrow row are never
 * lost on a wider one. Worked out from the row without the words each time, so
 * the answer hangs on the row alone, not on what was shown before.
 */
function fitLabels(row: HTMLElement, full: number): boolean {
  const had = row.hasAttribute(HEADER_LABELS_ATTR);
  row.removeAttribute(HEADER_LABELS_ATTR);
  if (!row.querySelector(`[${HEADER_LINK_ATTR}]`)) return had;
  const without = placeIn(row, full);
  row.setAttribute(HEADER_LABELS_ATTR, '');
  const { shown, offset, room, middle } = placeIn(row, full);
  const fits = shown !== 'none' && shown === without.shown && offset === without.offset
    && (shown === 'full' || middle - room.left <= room.right - middle);
  if (!fits) row.removeAttribute(HEADER_LABELS_ATTR);
  return fits !== had;
}

/**
 * The app's logo in the middle of the header, a way to the top page. It
 * shows only where the row leaves room for it, measured on this header, not
 * by the screen's size: the cube and the name, or the cube alone, or
 * nothing. It sits over the row, so the title and icons never move for it.
 * What is measured for it also says whether the row's links show their words
 * (fitLabels).
 * Rendered as the row's last child: the row is found from the logo's own
 * element, since coming from the top page (no header) the row and the logo
 * mount in one commit, and a ref on the row is not set yet when the logo's
 * layout effect runs.
 */
export function HeaderLogo() {
  const mounted = useMounted();
  return mounted ? <Logo /> : null;
}

function Logo() {
  const { t } = useT();
  const fullRef = useRef<HTMLSpanElement>(null);
  const [{ shown, offset }, setPlace] = useState<Place>({ shown: 'none', offset: 0 });

  useLayoutEffect(() => {
    const row = fullRef.current?.parentElement;
    if (!row) return;
    const width = () => fullRef.current?.offsetWidth ?? Infinity;
    const placed = (): Place => placeIn(row, width());
    // Placed before the first paint, as on a reload.
    fitLabels(row, width());
    let last = placed();
    setPlace(last);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(row);
      const title = row.querySelector('[data-ui="HeaderTitle"]');
      if (title) sizes.observe(title);
      for (const part of row.querySelector(`#${HEADER_ACTIONS_ID}`)?.children ?? []) sizes.observe(part);
      if (fullRef.current) sizes.observe(fullRef.current);
    };
    // Until the next frame, which tells every size anew. What changes its size
    // in the observer's own turn cannot be told of in it, and the browser
    // reports that as an error of the page ("ResizeObserver loop"): so nothing
    // is watched for the rest of a turn in which something was drawn, by this
    // or by others (a title whose words come just then).
    let next = 0;
    const pause = () => {
      sizes.disconnect();
      cancelAnimationFrame(next);
      next = requestAnimationFrame(watch);
    };
    // Observers' changes are drawn at once, so the logo never shows a frame
    // placed for the row as it was (the page's icons arrive after the logo);
    // during a move between pages, once its view transition is drawn, which
    // a render before that would drop (lib/page-motion.ts). Nothing is drawn
    // where the logo stays as it is: React would draw with it whatever waits.
    // The links' words are no render: set at once, they are in the new page's
    // first frame, and the logo is placed the same with them as without.
    const remeasure = () => {
      if (fitLabels(row, width())) pause();
      afterTransitionStart(() => {
        const { shown, offset } = placed();
        if (shown === last.shown && offset === last.offset) return;
        last = { shown, offset };
        pause();
        flushSync(() => setPlace(last));
      });
    };
    const sizes = new ResizeObserver(remeasure);
    // The page's icons come and go through a portal; the title changes with the page.
    const changes = new MutationObserver(() => { pause(); remeasure(); });
    changes.observe(row, { childList: true, subtree: true, characterData: true });
    watch();
    return () => { cancelAnimationFrame(next); sizes.disconnect(); changes.disconnect(); };
  }, []);

  const label = t('nav.home');
  // The cube and the name as on the top page: CFOP over Trainer, as tall as the cube (--h).
  const full = (
    <>
      <Image src="/logo.svg" alt="" width={29} height={28} className="h-[var(--h)] w-auto shrink-0" />
      <BrandStack label="" />
    </>
  );
  const linkClass = 'press-dim absolute left-1/2 top-1/2 flex h-row -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600';
  return (
    <>
      {/* Measured for its width only, never seen. */}
      <span ref={fullRef} aria-hidden className={`pointer-events-none invisible absolute left-0 top-0 ${FULL_CLASS}`}>{full}</span>
      {shown !== 'none' && (
        <Link data-ui="AppHeader.logo" data-logo={shown} data-nav="back" href="/" aria-label={label} title={label} {...{ [TIMER_LEAVE_ATTR]: '' }}
          style={{ top: `calc(50% + ${DROP[shown]}px)`, ...(offset ? { left: `calc(50% + ${offset}px)` } : {}) }}
          className={`${linkClass} ${shown === 'full' ? FULL_CLASS : 'w-11 [--h:24px]'}`}>
          {shown === 'full' ? full : <Image src="/logo.svg" alt="" width={29} height={28} className="h-[var(--h)] w-auto" />}
        </Link>
      )}
    </>
  );
}
