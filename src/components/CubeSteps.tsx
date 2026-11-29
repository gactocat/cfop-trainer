'use client';

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { invertAlg } from '@/lib/invert-alg';
import type { CubeState } from '@/lib/smart-cube/cube-state';
import type { StagePoint } from '@/lib/solve/mode-record';
import { ChevronIcon, iconButtonClass } from './ui';
import type { CubeGuide } from './VirtualCube';

const typing = (target: EventTarget | null) => !!(target as Element | null)?.closest?.('input, textarea, select, [contenteditable]');

/**
 * Whether the arrow keys are this stepper's: it is on screen (not a screen
 * kept out of sight behind a page of its own) and no dialog is open over it.
 */
function ownKeys(element: Element | null): boolean {
  if (!element || element.getClientRects().length === 0) return false;
  const overlay = document.querySelector('[data-app-overlay]');
  return !overlay || !!element.closest('[data-app-overlay]');
}

/**
 * The moves of a scramble or an algorithm, those already turned dimmed and
 * the next underlined. Turns to take back (`undo`, with a cube) take the
 * next token's place, in red, until they are made, so no line of their own
 * comes and goes.
 */
export function Tokens({ tokens, done, undo = '' }: { tokens: readonly string[]; done: number | null; undo?: string }) {
  const shown = undo && done !== null
    ? [...tokens.slice(0, done), undo, ...tokens.slice(done + 1)]
    : tokens;
  return (
    <>
      {shown.map((token, i) => {
        const fix = undo && done !== null && i === done;
        return (
          <Fragment key={i}>
            {i > 0 && ' '}
            <span className={done === null ? '' : i < done ? 'opacity-35'
              : i === done ? `underline decoration-2 underline-offset-[6px] ${fix ? 'text-rose-600 dark:text-rose-400' : ''}` : ''}>
              {token}
            </span>
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * A cube stepped through moves, a move at a time: the step shown (0, the
 * cube before the first move, to the number of moves) and the guide for
 * the 3D cube (VirtualCube). A step to the next or the one before is played
 * to its end, forward or back; any other is gone to at once. The cube rests
 * between steps. `points` are the cube before the first move and after
 * each; each move is in the notation of how the cube was held before it.
 */
export function useCubeSteps(points: readonly StagePoint[], moves: readonly string[]) {
  const [step, setStep] = useState(0);
  // The move just played, from the state shown before (a slice, a rotation or a step back is not read from the states).
  const [made, setMade] = useState<{ from: CubeState; alg: string } | undefined>(undefined);
  const go = (to: number) => {
    if (to < 0 || to > moves.length || to === step) return;
    const alg = to === step + 1 ? moves[step] : to === step - 1 ? invertAlg(moves[to]) : null;
    setMade(alg ? { from: points[step].state, alg } : undefined);
    setStep(to);
  };
  const point = points[step];
  const guide: CubeGuide = { state: point.state, move: { frame: point.frame, alg: '' }, made };
  return { step, last: moves.length, go, guide };
}

/**
 * The buttons that step the cube back and forward, and the arrow keys
 * while the buttons are on screen; at the first and the last step the
 * button that would go past it is disabled. `children` (where the steps
 * stand) sits between them.
 */
export function StepButtons({ step, last, go, children, className = '' }: {
  step: number;
  last: number;
  go: (to: number) => void;
  children?: ReactNode;
  className?: string;
}) {
  const { t } = useT();
  const box = useRef<HTMLDivElement | null>(null);
  // Read through a ref so the listener is set up once.
  const latest = useRef({ step, go });
  useEffect(() => { latest.current = { step, go }; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || !ownKeys(box.current)) return;
      event.preventDefault();
      const { step: at, go: to } = latest.current;
      to(event.key === 'ArrowLeft' ? at - 1 : at + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div data-ui="StepButtons" ref={box} className={`flex items-center gap-3 ${className}`}>
      <button type="button" onClick={() => go(step - 1)} disabled={step === 0}
        aria-label={t('solve.stage.previous')} title={`${t('solve.stage.previous')} (←)`} className={iconButtonClass('outline')}>
        <ChevronIcon className="size-4 rotate-180" />
      </button>
      {children}
      <button type="button" onClick={() => go(step + 1)} disabled={step === last}
        aria-label={t('solve.stage.next')} title={`${t('solve.stage.next')} (→)`} className={iconButtonClass('outline')}>
        <ChevronIcon />
      </button>
    </div>
  );
}
