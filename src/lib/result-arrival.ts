// A solve's result coming in as the timer stops: the time, the one thing on
// both screens, moves from the timer's place to the result's as one piece
// (the result lays it out under the scramble and the cube, or beside the
// cube on a wide window), and everything else on the result fades in
// around it. Nothing is drawn while timing: the timer's place is read as
// its screen goes, after the solve's time is taken. As the page moves
// (lib/page-motion.ts), not with Reduce Motion on nor where the browser has
// no view transitions: the result then shows at once, as before.
//
// The cube too: the result's cube is a player of its own, which cubing.js
// draws a few frames after the result shows. Until then a still of the
// timer's cube stands in its place (moved there with the time), so the
// cube's place is never empty; it goes once the result's cube is drawn.

import { motionAllowed } from './page-motion';
import { playerHealth } from './player-watch';

const MOVE_MS = 240;
const FADE_MS = 180;
const FADE_DELAY_MS = 50;
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
/** A PB chip comes once the time has landed under it, in its own fade (PbChip). */
const PB_DELAY_MS = 160;
/** The timer's place, read as its screen went, is the result's only this soon after. */
const FRESH_MS = 250;
/** The still of the timer's cube gives way to the result's cube this quickly, or after this long whatever happens. */
const STILL_OUT_MS = 120;
const STILL_MAX_MS = 3000;

interface Left {
  digits: DOMRect;
  cube: { still: Promise<HTMLCanvasElement | null>; rect: DOMRect } | null;
  at: number;
}
let left: Left | null = null;

type Vantage = HTMLElement & { contentWrapper?: HTMLElement; render?: () => Promise<void> };

/** A cubing.js player's view, whose canvas holds its drawing (reached as player-watch.ts does). */
function vantageOf(player: Element): Vantage | null {
  const wrapper = (player as HTMLElement & { contentWrapper?: HTMLElement }).contentWrapper;
  const scene = wrapper?.querySelector('.visualization-wrapper')?.firstElementChild as (HTMLElement & { experimentalVantages?: () => Iterable<Vantage> }) | null | undefined;
  if (typeof scene?.experimentalVantages !== 'function') return null;
  return [...scene.experimentalVantages()][0] ?? null;
}

function copyOf(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const still = document.createElement('canvas');
  still.width = canvas.width;
  still.height = canvas.height;
  const context = still.getContext('2d');
  if (!context) return null;
  try {
    context.drawImage(canvas, 0, 0);
    const pixels = context.getImageData(0, 0, still.width, still.height).data;
    for (let i = 3; i < pixels.length; i += 64) if (pixels[i] > 0) return still;
  } catch {
    // Nothing to read.
  }
  return null;
}

/**
 * A copy of the player's drawing, or null when there is nothing to copy. A
 * player with a WebGL canvas of its own (the first two cubing.js makes)
 * keeps no drawing once it is shown: it is drawn once more and copied at
 * once, before the browser takes it.
 */
async function stillOf(player: Element): Promise<HTMLCanvasElement | null> {
  const vantage = vantageOf(player);
  const canvas = vantage?.contentWrapper?.querySelector('canvas');
  if (!vantage || !canvas || canvas.width === 0 || canvas.height === 0) return null;
  if (canvas.getContext('2d')) return copyOf(canvas);
  if (typeof vantage.render !== 'function') return null;
  try {
    await vantage.render();
  } catch {
    return null;
  }
  return copyOf(canvas);
}

/**
 * The timer screen as it goes with the solve stopped (not on any other way
 * it goes): where its digits were, and a still of its cube.
 */
export function noteTimerLeft(digits: Element) {
  const player = digits.closest('[data-ui="SolveFrame"]')?.querySelector('twisty-player') ?? null;
  left = {
    digits: digits.getBoundingClientRect(),
    cube: player ? { still: stillOf(player), rect: player.getBoundingClientRect() } : null,
    at: performance.now(),
  };
}

function takeLeft(): Left | null {
  const taken = left;
  left = null;
  return taken && performance.now() - taken.at <= FRESH_MS ? taken : null;
}

/** Where a cube's player will be in `host` (a VirtualCube's box), as VirtualCube places it. */
function playerPlace(host: HTMLElement): DOMRect {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;'
    + 'width:calc(var(--cube-zoom, 1) * 100%);height:calc(var(--cube-zoom, 1) * 100%);'
    + 'left:calc(50% - var(--cube-zoom, 1) * 50% + var(--cube-zoom, 1) * var(--cube-dx, 0) * 100%);'
    + 'top:calc(50% - var(--cube-zoom, 1) * 50% + var(--cube-zoom, 1) * var(--cube-dy, 0) * 100%);';
  host.appendChild(probe);
  const rect = probe.getBoundingClientRect();
  probe.remove();
  return rect;
}

/** How to move `box` from where it is (`to`) so that it shows at `from`. */
const fromTransform = (from: DOMRect, to: DOMRect) =>
  `translate(${from.left + from.width / 2 - (to.left + to.width / 2)}px, ${from.top + from.height / 2 - (to.top + to.height / 2)}px) scale(${from.width / to.width}, ${from.height / to.height})`;

/**
 * Stands the timer's cube in for the result's (`host`, its VirtualCube's
 * box) until that one is drawn: a still over the page at the result cube's
 * place (fixed to the window: the frame may be zoomed), moved there from the
 * timer's when `move`.
 */
function standIn(host: HTMLElement, cube: NonNullable<Left['cube']>, move: boolean) {
  const to = playerPlace(host);
  const shown = document.createElement('canvas');
  shown.setAttribute('aria-hidden', 'true');
  shown.dataset.ui = 'ResultCube.still';
  Object.assign(shown.style, {
    position: 'fixed', zIndex: '5', pointerEvents: 'none',
    left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px`,
  });
  document.body.appendChild(shown);
  // Drawn as soon as the still is (within this task: before the result is painted).
  void cube.still.then((still) => {
    if (!still || !shown.isConnected) {
      shown.remove();
      return;
    }
    shown.width = still.width;
    shown.height = still.height;
    shown.getContext('2d')?.drawImage(still, 0, 0);
  });
  if (move) shown.animate([{ transform: fromTransform(cube.rect, to) }, { transform: 'none' }], { duration: MOVE_MS, easing: EASE });
  const began = performance.now();
  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    if (!move) {
      shown.remove();
      return;
    }
    shown.animate([{ opacity: 1 }, { opacity: 0 }], { duration: STILL_OUT_MS, easing: 'ease-out', fill: 'forwards' }).finished
      .then(() => shown.remove(), () => shown.remove());
  };
  const check = async () => {
    if (gone) return;
    const player = host.querySelector('twisty-player');
    // cubing.js fades a cube's canvas in as it comes (a quarter of a second):
    // under the still it shows at once, or the cube would dim as the still goes.
    const canvas = player && vantageOf(player)?.contentWrapper?.querySelector('canvas');
    for (const animation of canvas?.getAnimations() ?? []) animation.finish();
    // Past its move, once the result's own cube is drawn (a frame after cubing.js says so).
    const drawn = player && performance.now() - began >= (move ? MOVE_MS : 0) && (await playerHealth(player)).drawn === true;
    if (drawn) requestAnimationFrame(go);
    else if (!host.isConnected || performance.now() - began > STILL_MAX_MS) go();
    else requestAnimationFrame(() => void check());
  };
  requestAnimationFrame(() => void check());
}

/**
 * Draws the result coming in (a layout effect, before its first paint):
 * `time` (the result's digits) from where the timer's were, and the rest of
 * `frame` (the result's card) fading in around it, the result's cube shown
 * by a still of the timer's until it is drawn. Nothing when the timer's
 * place is not known; without motion, only the still, in place.
 */
export function arriveResult(frame: HTMLElement, time: HTMLElement) {
  const from = takeLeft();
  if (!from) return;
  const move = motionAllowed();
  const host = frame.querySelector<HTMLElement>('[data-ui="ResultCube"] [data-ui="VirtualCube"]');
  if (from.cube && host) standIn(host, from.cube, move);
  if (!move || from.digits.height === 0) return;
  const to = time.getBoundingClientRect();
  if (to.height === 0) return;
  const scale = from.digits.height / to.height;
  const dx = from.digits.left + from.digits.width / 2 - (to.left + to.width / 2);
  const dy = from.digits.top + from.digits.height / 2 - (to.top + to.height / 2);
  // Over the cube's still while they pass (a phone has the time over the cube on the timer, under it on the result).
  time.style.position = 'relative';
  time.style.zIndex = '6';
  const moving = time.animate(
    [{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transform: 'none' }],
    { duration: MOVE_MS, easing: EASE },
  );
  const settled = () => { time.style.removeProperty('position'); time.style.removeProperty('z-index'); };
  moving.finished.then(settled, settled);
  // Everything beside the time and the parts holding it, from the time up to the card.
  for (let node: HTMLElement = time; node !== frame && node.parentElement; node = node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling === node || !(sibling instanceof HTMLElement)) continue;
      const pb = sibling.querySelector<HTMLElement>('[data-ui="PbChip"]');
      if (pb) {
        pb.style.animationDelay = `${PB_DELAY_MS}ms`;
        continue;
      }
      fadeIn(sibling);
    }
  }
}

function fadeIn(element: HTMLElement) {
  // A box of its children only (display: contents) cannot fade: they do.
  if (getComputedStyle(element).display === 'contents') {
    for (const child of element.children) if (child instanceof HTMLElement) fadeIn(child);
    return;
  }
  element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, delay: FADE_DELAY_MS, easing: 'ease-out', fill: 'backwards' });
}
