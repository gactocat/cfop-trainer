'use client';

import { createContext, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { VirtualCube, type CubeGuide } from './VirtualCube';

// The one 3D cube of a solve's, a practice's or a drill's screen, from the
// scramble to the result. Its player stays in its place in the page
// (SlotCube); a result (ReplaySteps, ResultBody) hands it what to show
// (useSlotGuide) in place of a player of its own, so nothing is loaded or
// drawn anew as the time stops, nor as the next scramble comes.

interface Shown {
  guide: CubeGuide;
  /** A tap on the cube (not a drag turning it). */
  onTap?: () => void;
  /** The step it is at, and whether its replay was used (a practice's algorithm lights its move). */
  step?: number;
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

/**
 * Shows `guide` on the slot's cube while the caller is on screen; nothing outside a slot.
 * Taken back as the caller goes, in a layout effect: those run before the ones of what comes
 * in its place, so in a step to the record beside it the next result's cube is the one left.
 */
export function useSlotGuide(guide: CubeGuide | null, onTap?: () => void, step?: number) {
  const slot = useContext(CubeSlotContext);
  useLayoutEffect(() => { slot?.set(guide && { guide, onTap, step }); });
  useLayoutEffect(() => () => slot?.set(null), [slot]);
}

/** What the slot's cube shows, heard before the page is drawn: useSyncExternalStore listens only after, and on a slow device a page just opened stood without its cube until then. */
function useShown(slot: CubeSlot): Shown | null {
  const [shown, setShown] = useState(slot.get);
  useLayoutEffect(() => slot.subscribe(() => setShown(slot.get())), [slot]);
  return shown;
}

const nothing = () => null;
const noChange = () => () => {};

/** The step a result's cube is at while its replay is used, for what lies outside the result; -1 before. */
export function useSlotStep(): number {
  const slot = useContext(CubeSlotContext);
  return useSyncExternalStore(slot?.subscribe ?? noChange, slot?.get ?? nothing, nothing)?.step ?? -1;
}

/** A practice's cube until a result has it: the case with its greys, held as practised. `id`: another player for each. */
export type CaseCube = { id: string } & Pick<ComponentProps<typeof VirtualCube>, 'practice' | 'holding' | 'setupAlg' | 'moves' | 'resetKey' | 'wholeSides'>;

function PracticeCube({ of, still, view, guide }: { of: CaseCube; still: boolean; view: string; guide: CubeGuide | null }) {
  const { practice, holding, setupAlg, moves, resetKey, wholeSides } = of;
  return <VirtualCube practice={practice} holding={holding} setupAlg={setupAlg} moves={moves} resetKey={resetKey} wholeSides={wholeSides} guide={guide} still={still} view={view} className="h-full w-full" />;
}

/** The slot's cube: what a result hands it, else `guide` (the cube as it is scrambled or solved). `still`: not turned by dragging, while the time is held for and runs; the view goes back then, and as `view` (the scramble, the result) changes. `of`: a practice's case. */
export function SlotCube({ slot, box, guide, still, view, of, cover }: { slot: CubeSlot; box: RefObject<HTMLDivElement | null>; guide: CubeGuide | null; still: boolean; view: string; of?: CaseCube | null; cover?: ReactNode }) {
  const shown = useShown(slot);
  const down = useRef<{ x: number; y: number } | null>(null);
  const onTap = shown?.onTap;
  const on = shown?.guide ?? guide;
  // While the next case's setup is worked out there is none: the last one's cube stays, never an empty place.
  const [last, setLast] = useState(of);
  if (of && of !== last) setLast(of);
  const at = of ?? (of === null ? last : null);
  return (
    <div ref={box} className="tc-cube">
      <div data-ui="ResultCube" className={`tc-cube-box [--cube-fill:1] ${onTap ? 'cursor-pointer' : ''} ${cover ? 'relative invisible' : ''}`}
        onPointerDown={onTap && ((event) => { down.current = { x: event.clientX, y: event.clientY }; })}
        onClick={onTap && ((event) => {
          const from = down.current;
          if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 8) onTap();
        })}>
        {at ? <PracticeCube key={at.id} of={at} guide={on} still={still} view={view} /> : on && <VirtualCube practice={null} holding={null} guide={on} still={still} view={view} className="h-full w-full" />}
        {cover && <div className="visible absolute inset-0">{cover}</div>}
      </div>
    </div>
  );
}
