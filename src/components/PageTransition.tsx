'use client';

import { useSearchParams } from 'next/navigation';
import { usePathname } from '@/hooks/useAppNavigation';
import { Suspense, useEffect, useLayoutEffect, useSyncExternalStore, ViewTransition, type ReactNode } from 'react';
import { animatePage, MORPH_ATTR, motionAllowed, pageDrawn, settle, startPageMotion, takeMove, timeMorph, type TransitionParts } from '@/lib/page-motion';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';

/**
 * The page's content (the main element) as one view transition, so a move
 * between pages draws it leaving and coming in under a header that stays
 * (lib/page-motion.ts). Without view transitions it changes at once, as before.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  useEffect(() => startPageMotion(), []);
  const motion = useMotion();
  return (
    <>
      <Suspense fallback={null}><Drawn /></Suspense>
      <ViewTransition name="page" enter="none" exit="none" share="none" update={motion ? 'auto' : 'none'} onUpdate={(instance) => {
        const parts = instance as unknown as TransitionParts;
        const move = takeMove();
        if (!move) {
          settle(parts);
          return;
        }
        return animatePage(parts, move);
      }}>
        {children}
      </ViewTransition>
    </>
  );
}

// Reduce Motion, followed as it changes.
const REDUCE = '(prefers-reduced-motion: reduce)';
function subscribeMotion(listener: () => void) {
  const query = window.matchMedia(REDUCE);
  query.addEventListener('change', listener);
  const unfocus = subscribeTimerFocus(listener);
  return () => { query.removeEventListener('change', listener); unfocus(); };
}

/**
 * Whether a move may be drawn: not with Reduce Motion on, nor while timing.
 * Without it React starts no view transition at all, so a move costs no
 * frame for one (none is drawn on the server).
 */
function useMotion(): boolean {
  return useSyncExternalStore(subscribeMotion, () => motionAllowed() && !getTimerFocus(), () => false);
}

/** Tells page-motion each route drawn, before it is painted. Renders nothing. */
function Drawn() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useLayoutEffect(() => { pageDrawn(location.href); }, [pathname, search]);
  return null;
}

/**
 * A case's picture in its list and on its page, under one name, so the
 * picture grows from its card into the page and back. Named only for that
 * move (share): a list coming in or a page going out draws it with the page.
 */
export function CaseMorph({ name, className, children }: { name: string; className?: string; children: ReactNode }) {
  const motion = useMotion();
  return (
    <ViewTransition name={name} share={motion ? 'case-morph' : 'none'} enter="none" exit="none" update="none" default="none" onShare={(instance) => {
      const parts = instance as unknown as TransitionParts;
      if (takeMove()) timeMorph(parts);
      else settle(parts);
    }}>
      <div {...{ [MORPH_ATTR]: name }} className={className}>{children}</div>
    </ViewTransition>
  );
}
