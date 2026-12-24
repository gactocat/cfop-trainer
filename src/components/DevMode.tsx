'use client';

import { usePathname } from '@/hooks/useAppNavigation';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useMounted } from '@/hooks/useMounted';
import { setShownScales } from '@/lib/shown-time';
import { disconnect, getSnapshot as getCubeSnapshot } from '@/lib/smart-cube-store';

// Loaded only for a developer with developer mode on, so nobody else
// downloads the note tools (or the screenshot library).
const DevNoteLayer = lazy(() => import('./DevNoteLayer'));

/** A shared link's page (solve-link.ts's SOLVE_LINK_PATH, not imported so every page does not load the link's code). */
const LINK_PAGE = '/s';

/** Developer mode's pen and note tools, over every page while it is on. */
export function DevMode() {
  const mounted = useMounted();
  const { active, enabled, known, timePercents } = useDevMode();
  // Times shown scaled (shown-time.ts) while developer mode is on; at 100 %
  // otherwise. Until the database answers for the account, as this device
  // last had it, so a reload does not flash the measured times. Set after
  // hydration, so the first render matches the prerendered page. Never on a
  // shared link's page: it shows the link's times as they are (a link made
  // scaled carries them so, shown-link.ts), whoever looks.
  const onLink = usePathname() === LINK_PAGE;
  const scaled = (known ? active : enabled) && !onLink;
  const { recog, exec } = timePercents;
  useEffect(() => { setShownScales(scaled ? { recog: recog / 100, exec: exec / 100 } : { recog: 1, exec: 1 }); }, [scaled, recog, exec]);
  // The developer cube belongs to developer mode: turning it off (or signing
  // out) disconnects it.
  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !active && getCubeSnapshot().virtual) disconnect();
    wasActive.current = active;
  }, [active]);
  // The cube monitor (/cube-monitor) listens from the mode's start, so a
  // connection made before the page is opened is there too.
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let stop = () => {};
    void import('@/lib/dev-mode/cube-monitor').then((monitor) => {
      if (stopped) return;
      monitor.startCubeMonitor();
      stop = monitor.stopCubeMonitor;
    });
    return () => { stopped = true; stop(); };
  }, [active]);
  // Solves read from a video that are only on this device go to the account
  // by themselves, whichever screen is opened (solve-store.ts).
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_VIDEO_READER === '1' && active) void import('@/lib/solve-store').then((store) => store.getVideoSolvesSnapshot());
  }, [active]);
  if (!mounted || !active) return null;
  return <Suspense fallback={null}><DevNoteLayer /></Suspense>;
}
