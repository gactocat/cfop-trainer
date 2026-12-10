'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { HEADER_ACTIONS_ID, TIMER_LEAVE_ATTR } from '@/lib/header-slots';
import { CfopWord, TrainerMark } from './BrandName';

/** Room kept between the icon's tap area and the title or the page's icons. */
const ICON_GAP = 8;
/** Room kept for the cube and the name: wider, so they show only on a wide header (a tablet's, a computer's), not a phone's. */
const FULL_GAP = 64;
/** A tap area's least width on a touch screen (TOUCH in ui.tsx), and the icon's: 44 square. */
const TAP = 44;

type Shown = 'full' | 'icon' | 'none';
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

/**
 * The app's logo in the middle of the header, a way to the top page. It
 * shows only where the row leaves room for it, measured on this header, not
 * by the screen's size: the cube and the name, or the cube alone, or
 * nothing. It sits over the row, so the title and icons never move for it.
 */
export function HeaderLogo({ rowRef }: { rowRef: RefObject<HTMLDivElement | null> }) {
  const mounted = useMounted();
  return mounted ? <Logo rowRef={rowRef} /> : null;
}

function Logo({ rowRef }: { rowRef: RefObject<HTMLDivElement | null> }) {
  const { t } = useT();
  const fullRef = useRef<HTMLSpanElement>(null);
  const [{ shown, offset }, setPlace] = useState<{ shown: Shown; offset: number }>({ shown: 'none', offset: 0 });

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const box = row.getBoundingClientRect();
      const middle = box.left + box.width / 2;
      const room = roomAround(row, middle);
      const full = fullRef.current?.offsetWidth ?? Infinity;
      const fullAt = placeAt(full, FULL_GAP, 0, middle, room);
      const iconAt = placeAt(TAP, ICON_GAP, ICON_SHIFT, middle, room);
      setPlace(fullAt !== null ? { shown: 'full', offset: 0 } : iconAt !== null ? { shown: 'icon', offset: iconAt } : { shown: 'none', offset: 0 });
    };
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(row);
      const title = row.querySelector('[data-ui="HeaderTitle"]');
      if (title) sizes.observe(title);
      for (const part of row.querySelector(`#${HEADER_ACTIONS_ID}`)?.children ?? []) sizes.observe(part);
      if (fullRef.current) sizes.observe(fullRef.current);
    };
    // The page's icons come and go through a portal; the title changes with the page.
    const changes = new MutationObserver(() => { watch(); measure(); });
    changes.observe(row, { childList: true, subtree: true, characterData: true });
    watch();
    return () => { sizes.disconnect(); changes.disconnect(); };
  }, [rowRef]);

  const label = t('nav.home');
  // The cube and the name on one line: CFOP, then the Trainer mark at its cap height.
  const full = (
    <>
      <Image src="/logo.svg" alt="" width={29} height={28} className="h-[var(--h)] w-auto shrink-0" />
      <span className="flex items-baseline gap-[0.3em] whitespace-nowrap text-[16px] leading-none font-extrabold tracking-[-0.02em]"><span><CfopWord /></span><TrainerMark tracking={0.03} className="h-[0.72em] w-auto self-baseline text-zinc-500 dark:text-zinc-400" /></span>
    </>
  );
  const linkClass = 'absolute left-1/2 top-1/2 flex h-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600';
  return (
    <>
      {/* Measured for its width only, never seen. */}
      <span ref={fullRef} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 flex items-center gap-1.5 px-1 [--h:24px]">{full}</span>
      {shown !== 'none' && (
        <Link data-ui="AppHeader.logo" data-logo={shown} href="/" aria-label={label} title={label} {...{ [TIMER_LEAVE_ATTR]: '' }}
          style={offset ? { left: `calc(50% + ${offset}px)` } : undefined}
          className={`${linkClass} ${shown === 'full' ? 'gap-1.5 px-1 [--h:24px]' : 'w-11 [--h:24px]'}`}>
          {shown === 'full' ? full : <Image src="/logo.svg" alt="" width={29} height={28} className="h-[var(--h)] w-auto" />}
        </Link>
      )}
    </>
  );
}
