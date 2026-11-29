'use client';

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { invertAlg } from '@/lib/invert-alg';
import type { CubeState } from '@/lib/smart-cube/cube-state';
import type { StagePoint } from '@/lib/solve/mode-record';
import { ChevronIcon, Icon, iconButtonClass } from './ui';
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

const FirstIcon = () => <Icon><path d="m17 18-6-6 6-6" /><path d="M7 6v12" /></Icon>;
const LastIcon = () => <Icon><path d="m7 18 6-6-6-6" /><path d="M17 6v12" /></Icon>;

/**
 * The buttons that step the cube back and forward, and the arrow keys
 * while the buttons are on screen; at the first and the last step the
 * button that would go past it is disabled. `children` (where the steps
 * stand) sits between them. With `ends`, a button to the first step and
 * one to the last stand outside them.
 */
export function StepButtons({ step, last, go, ends = false, children, className = '' }: {
  step: number;
  last: number;
  go: (to: number) => void;
  ends?: boolean;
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
      {ends && (
        <button type="button" onClick={() => go(0)} disabled={step === 0}
          aria-label={t('cube.first')} title={t('cube.first')} className={iconButtonClass('outline')}>
          <FirstIcon />
        </button>
      )}
      <button type="button" onClick={() => go(step - 1)} disabled={step === 0}
        aria-label={t('solve.stage.previous')} title={`${t('solve.stage.previous')} (←)`} className={iconButtonClass('outline')}>
        <ChevronIcon className="size-4 rotate-180" />
      </button>
      {children}
      <button type="button" onClick={() => go(step + 1)} disabled={step === last}
        aria-label={t('solve.stage.next')} title={`${t('solve.stage.next')} (→)`} className={iconButtonClass('outline')}>
        <ChevronIcon />
      </button>
      {ends && (
        <button type="button" onClick={() => go(last)} disabled={step === last}
          aria-label={t('cube.last')} title={t('cube.last')} className={iconButtonClass('outline')}>
          <LastIcon />
        </button>
      )}
    </div>
  );
}

/** What of cubing.js's player the steps use (its control panel's own calls). */
interface TwistyProp<T> {
  addFreshListener(listener: (value: T) => void): void;
  removeFreshListener(listener: (value: T) => void): void;
}
interface TwistyIndexer {
  numAnimatedLeaves(): number;
  getAnimLeaf(index: number): { toString(): string } | null;
  indexToMoveStartTimestamp(index: number): number;
  moveDuration(index: number): number;
}
export type SteppedPlayer = HTMLElement & {
  play(): void;
  pause(): void;
  controller: {
    jumpToStart(): void;
    jumpToEnd(): void;
    animationController: { play(options: { direction: 1 | -1; untilBoundary: 'move' }): void };
  };
  experimentalModel: {
    indexer: TwistyProp<TwistyIndexer>;
    detailedTimelineInfo: TwistyProp<{ timestamp: number }>;
    playingInfo: TwistyProp<{ playing: boolean }>;
  };
};

/** A step plays a move at this pace (cubing.js's is a second a quarter turn), close to a turn made on a smart cube; playing through keeps cubing.js's. */
const STEP_TEMPO = 3;
const PLAY_TEMPO = 1;

/**
 * A cubing.js player's algorithm, a move at a time, from its own timeline:
 * its moves (as it plays them: groups repeated, rotations among them), how
 * many are made, whether it is playing, and the way to step it (`go`: one
 * move is played, further jumps) or play it through (`toggle`; from the
 * start again at the end).
 */
export function usePlayerSteps(player: SteppedPlayer | null) {
  const [timeline, setTimeline] = useState<{ player: SteppedPlayer; tokens: string[]; step: number; playing: boolean } | null>(null);
  useEffect(() => {
    if (!player) return;
    const model = player.experimentalModel;
    let indexer: TwistyIndexer | null = null;
    let timestamp = 0;
    let playing = false;
    const show = () => {
      if (!indexer) return;
      const count = indexer.numAnimatedLeaves();
      const tokens: string[] = [];
      let step = 0;
      for (let i = 0; i < count; i++) {
        tokens.push(indexer.getAnimLeaf(i)?.toString() ?? '');
        if (indexer.indexToMoveStartTimestamp(i) + indexer.moveDuration(i) <= timestamp) step = i + 1;
      }
      setTimeline({ player, tokens, step, playing });
    };
    const onIndexer = (value: TwistyIndexer) => { indexer = value; show(); };
    const onTime = (value: { timestamp: number }) => { timestamp = value.timestamp; show(); };
    const onPlaying = (value: { playing: boolean }) => { playing = value.playing; show(); };
    model.indexer.addFreshListener(onIndexer);
    model.detailedTimelineInfo.addFreshListener(onTime);
    model.playingInfo.addFreshListener(onPlaying);
    return () => {
      model.indexer.removeFreshListener(onIndexer);
      model.detailedTimelineInfo.removeFreshListener(onTime);
      model.playingInfo.removeFreshListener(onPlaying);
    };
  }, [player]);
  const current = timeline && timeline.player === player ? timeline : null;
  const step = current?.step ?? 0;
  const last = current?.tokens.length ?? 0;
  const go = (to: number) => {
    if (!player || to < 0 || to > last || to === step) return;
    if (Math.abs(to - step) === 1) {
      player.setAttribute('tempo-scale', String(STEP_TEMPO));
      player.controller.animationController.play({ direction: to > step ? 1 : -1, untilBoundary: 'move' });
    }
    else if (to === 0) player.controller.jumpToStart();
    else if (to === last) player.controller.jumpToEnd();
  };
  const toggle = () => {
    if (!player) return;
    if (current?.playing) return player.pause();
    player.setAttribute('tempo-scale', String(PLAY_TEMPO));
    player.play();
  };
  return { tokens: current?.tokens ?? [], step, last, playing: current?.playing ?? false, go, toggle };
}

const PlayIcon = () => <Icon><path d="M7 4.5v15l12-7.5z" /></Icon>;
const PauseIcon = () => <Icon><path d="M8 5v14M16 5v14" /></Icon>;

/**
 * The steps of a cubing.js player in the app's controls (its own control
 * panel is off): its moves, those made dimmed and the next underlined, and
 * under them the buttons to the first move, back, play or pause, forward
 * and to the last (StepButtons, with the arrow keys).
 */
export function PlayerSteps({ player, className = '' }: { player: SteppedPlayer | null; className?: string }) {
  const { t } = useT();
  const { tokens, step, last, playing, go, toggle } = usePlayerSteps(player);
  return (
    <div data-ui="PlayerSteps" className={`flex flex-col items-center gap-3 ${className}`}>
      {/* Two lines kept, so the buttons stay where they are while the moves load. */}
      <p aria-live="polite" className="flex min-h-12 max-w-md items-center justify-center text-center font-mono text-base font-semibold leading-6 tracking-wide text-balance break-words text-zinc-900 dark:text-zinc-50">
        <span><Tokens tokens={tokens} done={step} /></span>
      </p>
      <StepButtons step={step} last={last} go={go} ends>
        <button type="button" onClick={toggle} disabled={!player || last === 0}
          aria-label={t(playing ? 'cube.pause' : 'cube.play')} title={t(playing ? 'cube.pause' : 'cube.play')}
          className={iconButtonClass('outline')}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
      </StepButtons>
    </div>
  );
}
