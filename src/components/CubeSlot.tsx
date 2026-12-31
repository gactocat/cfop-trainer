'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { VirtualCube, type CubeGuide } from './VirtualCube';

// SAMPLE, this branch only: the one 3D cube of a solve's screen, from the
// scramble to the result. Its player stays in its place in the page
// (SlotCube); a result (ReplaySteps, ResultBody) hands it what to show
// (useSlotGuide) in place of a player of its own, so nothing is loaded or
// drawn anew as the time stops, nor as the next scramble comes.

interface Shown {
  guide: CubeGuide;
  /** A tap on the cube (not a drag turning it). */
  onTap?: () => void;
}

export interface CubeSlot {
  get: () => Shown | null;
  set: (shown: Shown | null) => void;
  subscribe: (listener: () => void) => () => void;
}

function makeSlot(): CubeSlot {
  let shown: Shown | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => shown,
    set: (next) => {
      shown = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const useCubeSlot = () => useState(makeSlot)[0];
export const CubeSlotContext = createContext<CubeSlot | null>(null);
/** The cube's place in the page, kept in view over a result's stages. */
export const CubeBoxContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

/** Shows `guide` on the slot's cube while the caller is on screen; nothing outside a slot. */
export function useSlotGuide(guide: CubeGuide | null, onTap?: () => void) {
  const slot = useContext(CubeSlotContext);
  useLayoutEffect(() => { slot?.set(guide && { guide, onTap }); });
  useEffect(() => () => slot?.set(null), [slot]);
}

const nothing = () => null;

/** The slot's cube: what a result hands it, else `guide` (the cube as it is scrambled or solved), then not turned by dragging. */
export function SlotCube({ slot, box, guide }: { slot: CubeSlot; box: RefObject<HTMLDivElement | null>; guide: CubeGuide | null }) {
  const shown = useSyncExternalStore(slot.subscribe, slot.get, nothing);
  const down = useRef<{ x: number; y: number } | null>(null);
  const onTap = shown?.onTap;
  const on = shown?.guide ?? guide;
  return (
    <div ref={box} className="tc-cube">
      <div data-ui="ResultCube" className={`tc-cube-box [--cube-fill:1] ${onTap ? 'cursor-pointer' : ''}`}
        onPointerDown={onTap && ((event) => { down.current = { x: event.clientX, y: event.clientY }; })}
        onClick={onTap && ((event) => {
          const from = down.current;
          if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 8) onTap();
        })}>
        {on && <VirtualCube practice={null} holding={null} guide={on} still={!shown} className="h-full w-full" />}
      </div>
    </div>
  );
}
