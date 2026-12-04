'use client';

import { lazy, Suspense, useEffect, useRef } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useMounted } from '@/hooks/useMounted';
import { disconnect, getSnapshot as getCubeSnapshot } from '@/lib/smart-cube-store';

// Loaded only for a developer with developer mode on, so nobody else
// downloads the note tools (or the screenshot library).
const DevNoteLayer = lazy(() => import('./DevNoteLayer'));

/** Developer mode's pen and note tools, over every page while it is on. */
export function DevMode() {
  const mounted = useMounted();
  const { active } = useDevMode();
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
  if (!mounted || !active) return null;
  return <Suspense fallback={null}><DevNoteLayer /></Suspense>;
}
