'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { HEADER_ACTIONS_ID, TIMER_LEAVE_ATTR } from '@/lib/header-slots';
import { CfopWord, TrainerMark } from './BrandName';

// SAMPLE ONLY: ?logo=a (the icon alone) or ?logo=b (the icon and the name
// where there is room, the default), kept for the tab in sessionStorage.
// Remove before this goes to main.
type Plan = 'a' | 'b';
const PLAN_KEY = 'pll-app:header-logo-sample:v1';
let plan: Plan | null = null;
function samplePlan(): Plan {
  if (plan) return plan;
  const asked = new URLSearchParams(location.search).get('logo');
  let kept: string | null = null;
  try {
    if (asked === 'a' || asked === 'b') sessionStorage.setItem(PLAN_KEY, asked);
    kept = sessionStorage.getItem(PLAN_KEY);
  } catch { /* storage off: the URL's plan, for this page only */ }
  plan = asked === 'a' || asked === 'b' ? asked : kept === 'a' ? 'a' : 'b';
  return plan;
}

/** Room kept between the logo's tap area and the title or the page's icons. */
const GAP = 12;
/** The icon's tap area: 44 square. */
const ICON_BOX = 44;

type Shown = 'full' | 'icon' | 'none';

/**
 * The free room either side of the row's middle: from the right edge of
 * whatever sits left of the middle (the title, its (i)) to the left edge of
 * whatever sits right of it (the page's icons), the smaller half doubled,
 * less the gap on each side. Something across the middle leaves none.
 */
function freeWidth(row: HTMLElement): number {
  const box = row.getBoundingClientRect();
  const style = getComputedStyle(row);
  const middle = box.left + box.width / 2;
  let left = box.left + parseFloat(style.paddingLeft);
  let right = box.right - parseFloat(style.paddingRight);
  const title = row.querySelector<HTMLElement>('[data-ui="HeaderTitle"]');
  const slot = row.querySelector<HTMLElement>(`#${HEADER_ACTIONS_ID}`);
  const parts = [title, ...(slot ? Array.from(slot.children) : [])];
  for (const part of parts) {
    if (!part) continue;
    const rect = part.getBoundingClientRect();
    if (rect.width === 0) continue;
    if (rect.left + rect.width / 2 < middle) left = Math.max(left, rect.right);
    else right = Math.min(right, rect.left);
  }
  return 2 * (Math.min(middle - left, right - middle) - GAP);
}

/**
 * The app's logo in the middle of the header, a way to the top page. It
 * shows only where the row leaves room for it, measured on this header, not
 * by the screen's size: the cube and the name, or the cube alone, or
 * nothing. It sits over the row, so the title and icons never move for it.
 */
export function HeaderLogo({ rowRef }: { rowRef: RefObject<HTMLDivElement | null> }) {
  const mounted = useMounted();
  return mounted ? <Logo rowRef={rowRef} plan={samplePlan()} /> : null;
}

function Logo({ rowRef, plan }: { rowRef: RefObject<HTMLDivElement | null>; plan: Plan }) {
  const { t } = useT();
  const fullRef = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState<Shown>('none');

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const free = freeWidth(row);
      const full = fullRef.current?.offsetWidth ?? Infinity;
      setShown(plan === 'b' && full <= free ? 'full' : ICON_BOX <= free ? 'icon' : 'none');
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
  }, [rowRef, plan]);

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
      {plan === 'b' && (
        <span ref={fullRef} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 flex items-center gap-1.5 px-1 [--h:24px]">{full}</span>
      )}
      {shown !== 'none' && (
        <Link data-ui="AppHeader.logo" data-logo={shown} href="/" aria-label={label} title={label} {...{ [TIMER_LEAVE_ATTR]: '' }}
          className={`${linkClass} ${shown === 'full' ? 'gap-1.5 px-1 [--h:24px]' : 'w-11 [--h:24px]'}`}>
          {shown === 'full' ? full : <Image src="/logo.svg" alt="" width={29} height={28} className="h-[var(--h)] w-auto" />}
        </Link>
      )}
    </>
  );
}
