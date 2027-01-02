// A watch on a cubing.js player that should be showing a cube: when it stays
// empty while on screen, the component that made it makes it again. Nobody
// is told; developer mode keeps a record (diagnostics.ts).
//
// cubing.js keeps its drawing in closed shadow roots, so this reaches into
// the same internals as cube-colors.ts: the player's `contentWrapper`, its
// scene wrapper, a 3D scene's vantages and their canvases, a 2D scene's SVG.
// Recheck them after upgrading cubing.js; if they change, the watch finds
// nothing to judge (null) and never makes a player again.

import { isFlatPlayer, waitsForCode } from './webgl-fallback';

export type PlayerHealth =
  /** Drawn, as far as can be told. */
  | { drawn: true; reason: 'ok' }
  /** Not on screen (hidden, no size, the page in the background), or its 3D code still loading: nothing to judge. */
  | { drawn: null; reason: string }
  | { drawn: false; reason: string };

interface Vantage { canvasInfo(): Promise<{ canvas: HTMLCanvasElement }>; render(): Promise<void> }
interface SceneWrapper extends HTMLElement {
  experimentalVantages?: () => Iterable<Vantage>;
  currentTwisty2DPuzzleWrapper?: () => { twisty2DPuzzle(): Promise<{ svgWrapper?: { wrapperElement?: Element } }> } | undefined;
}

/** A promise's value if it is already settled (within a tick), else undefined. */
async function settled<T>(promise: Promise<T>): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(resolve, 0))]);
}

let sampler: CanvasRenderingContext2D | null | undefined;
const SAMPLE = 24;

/** Whether a 2D canvas has anything drawn on it, from a small copy. */
function hasInk(canvas: HTMLCanvasElement): boolean | null {
  if (sampler === undefined) {
    const small = document.createElement('canvas');
    small.width = SAMPLE;
    small.height = SAMPLE;
    sampler = small.getContext('2d', { willReadFrequently: true });
  }
  if (!sampler) return null;
  try {
    sampler.clearRect(0, 0, SAMPLE, SAMPLE);
    sampler.drawImage(canvas, 0, 0, SAMPLE, SAMPLE);
    const data = sampler.getImageData(0, 0, SAMPLE, SAMPLE).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
    return false;
  } catch {
    return null;
  }
}

const onScreen = (rect: DOMRect) =>
  rect.width >= 4 && rect.height >= 4 && rect.bottom > 0 && rect.right > 0
  && rect.top < window.innerHeight && rect.left < window.innerWidth;

/** Whether `player` shows its cube now. */
export async function playerHealth(player: HTMLElement): Promise<PlayerHealth> {
  if (!player.isConnected || document.hidden) return { drawn: null, reason: 'not-shown' };
  if (!onScreen(player.getBoundingClientRect())) return { drawn: null, reason: 'not-shown' };
  const wrapper = (player as HTMLElement & { contentWrapper?: HTMLElement }).contentWrapper;
  if (!wrapper) return { drawn: null, reason: 'unknown' };
  if (isFlatPlayer(player)) return { drawn: true, reason: 'ok' };
  // Nothing wrong with it, and a new one would wait for the same file.
  if (waitsForCode(player)) return { drawn: null, reason: 'code-loading' };
  if (wrapper.classList.contains('error')) {
    return { drawn: false, reason: `error: ${wrapper.querySelector('.error-elem')?.textContent ?? ''}`.slice(0, 200) };
  }
  const scene = wrapper.querySelector('.visualization-wrapper')?.firstElementChild as SceneWrapper | null | undefined;
  if (!scene) return { drawn: false, reason: 'not-started' };
  if (typeof scene.experimentalVantages === 'function') {
    const [vantage] = [...scene.experimentalVantages()];
    if (!vantage) return { drawn: false, reason: 'not-started' };
    const info = await settled(vantage.canvasInfo());
    const canvas = info?.canvas;
    if (!canvas) return { drawn: false, reason: 'not-started' };
    if (!canvas.isConnected || canvas.width === 0 || canvas.height === 0) return { drawn: false, reason: 'canvas-size-0' };
    // Players past the first two draw into a 2D canvas from one shared
    // WebGL renderer; the first two have a WebGL canvas of their own,
    // whose pixels cannot be read back here.
    const flat = canvas.getContext('2d');
    if (flat) {
      const ink = hasInk(canvas);
      return ink === false ? { drawn: false, reason: 'canvas-empty' } : { drawn: true, reason: 'ok' };
    }
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl?.isContextLost()) return { drawn: false, reason: 'context-lost' };
    return { drawn: true, reason: 'ok' };
  }
  if (typeof scene.currentTwisty2DPuzzleWrapper === 'function') {
    const puzzle = await settled(scene.currentTwisty2DPuzzleWrapper()?.twisty2DPuzzle() ?? Promise.resolve(undefined));
    const svg = puzzle?.svgWrapper?.wrapperElement;
    if (!svg) return { drawn: false, reason: 'not-started' };
    if (!svg.isConnected) return { drawn: false, reason: 'svg-detached' };
    const drawing = svg.querySelector('svg');
    const rect = drawing?.getBoundingClientRect();
    if (!drawing || !rect || rect.width < 4 || rect.height < 4) return { drawn: false, reason: 'svg-size-0' };
    // The stickers are paths the SVG source brings; none left is nothing drawn.
    if (!drawing.querySelector('path, polygon, rect')) return { drawn: false, reason: 'svg-empty' };
    return { drawn: true, reason: 'ok' };
  }
  return { drawn: null, reason: 'unknown' };
}

/**
 * Whether WebGL draws nothing of `player`'s cube even when asked to there and
 * then, with all it needs at hand. Asked of a cube already found empty, to
 * tell WebGL gone for good from an empty moment with another cause: false
 * while the page is hidden or the player off it, while the 3D code or the
 * cube is still to come (offline, a slow network), and where only the
 * browser's frames were missing (a covered window), as this waits for none.
 */
export async function drawsNothing(player: HTMLElement): Promise<boolean> {
  if (!player.isConnected || document.hidden) return false;
  const twisty = player as HTMLElement & { contentWrapper?: HTMLElement; experimentalCurrentThreeJSPuzzleObject?: () => Promise<unknown> };
  const scene = twisty.contentWrapper?.querySelector('.visualization-wrapper')?.firstElementChild as SceneWrapper | null | undefined;
  const [vantage] = [...scene?.experimentalVantages?.() ?? []];
  const cube = twisty.experimentalCurrentThreeJSPuzzleObject?.();
  if (!vantage || !cube || !await settled(cube)) return false;
  const canvas = (await settled(vantage.canvasInfo()))?.canvas;
  // Sized by cubing.js only once its code is here.
  if (!canvas?.isConnected || canvas.width === 0 || canvas.height === 0 || !canvas.style.width) return false;
  await vantage.render();
  if (canvas.getContext('2d')) return hasInk(canvas) === false;
  const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
  return gl?.isContextLost() === true;
}

/** How often a player is looked at. */
const CHECK_MS = 500;
/** Empty this long on screen, a player is made again; one not started yet (its code loading) is given longer. */
const BLANK_MS = 1000;
const NOT_STARTED_MS = 4000;

/**
 * Watch `player` while it is on the page: once it has stayed empty on screen
 * for BLANK_MS (NOT_STARTED_MS before it has started drawing), `onBlank` is
 * told why, once, and the watch ends. `onSeen` is told each time it is found
 * drawn. Returns the way to stop watching.
 */
export function watchPlayer(player: HTMLElement, onBlank: (reason: string) => void, onSeen?: () => void): () => void {
  let stopped = false;
  let checking = false;
  let since: number | null = null;
  const timer = setInterval(() => {
    if (stopped || checking) return;
    checking = true;
    void playerHealth(player).then((health) => {
      checking = false;
      if (stopped) return;
      if (health.drawn !== false) {
        since = null;
        if (health.drawn) onSeen?.();
        return;
      }
      const now = performance.now();
      since ??= now;
      if (now - since < (health.reason === 'not-started' ? NOT_STARTED_MS : BLANK_MS)) return;
      stop();
      onBlank(health.reason);
    }, () => { checking = false; });
  }, CHECK_MS);
  const stop = () => {
    stopped = true;
    clearInterval(timer);
  };
  return stop;
}
