// Recolours cubing.js's 3x3x3 stickers to the softer palette of the app icon,
// and sets every player on the page in the app's look (drawOnPage).
//
// cubing.js has no colour-scheme option, so this reaches into two internals:
// the 2D SVG sources on the shared `cube3x3x3` puzzle loader, and the three.js
// sticker materials of the 3D cube, which cubing.js shares across players.
// Recheck both after upgrading cubing.js; if either changes, players fall back
// to the default colours.

import type { TwistyPlayer } from 'cubing/twisty';
import { drawAtOnce, FACELET_SCALE, forgetCube, hasDrawn, HOLD_LIMIT_MS, hookCubeScenes, measureCube, styleCube, whenDrawn } from '@/lib/cube-look';
import { cubeShownFlat, endCubePerf, startCubePerf, type CubeKind } from '@/lib/cube-perf';
import { watchDarkTheme } from '@/lib/theme-scheme';
import { endStandIn, followCube, noteCubeCode, standsIn, webglGone } from '@/lib/webgl-fallback';

const YELLOW = '#f5d83b';
const BLUE = '#4779e8';
const RED = '#ee6262';
const ORANGE = '#f2a544';
const GREEN = '#43bd89';

/** The palette by colour, for cube drawings made without cubing.js. */
export const STICKER_COLOURS = { white: '#ffffff', yellow: YELLOW, blue: BLUE, red: RED, orange: ORANGE, green: GREEN } as const;
export type StickerColour = keyof typeof STICKER_COLOURS;

// Sticker fills in cubing.js's 3x3x3 SVGs (white is left as is).
const SVG_FILLS: Record<string, string> = {
  yellow: YELLOW,
  '#26f': BLUE,
  red: RED,
  orange: ORANGE,
  limegreen: GREEN,
};

// Sticker colours hard-coded in cubing.js's 3D cube.
const MATERIAL_COLORS: [number, string][] = [
  [0xffff00, YELLOW],
  [0x2266ff, BLUE],
  [0xff0000, RED],
  [0xff9900, ORANGE],
  [0x00ff00, GREEN],
];

type Twisty = typeof import('cubing/twisty');

let loading: Promise<Twisty> | null = null;

// Loads cubing/twisty once, with the 2D sources recoloured before any player
// asks for them.
export function loadRecolouredTwisty(): Promise<Twisty> {
  loading ??= Promise.all([import('cubing/twisty'), import('cubing/puzzles')]).then(
    ([twisty, { cube3x3x3 }]) => {
      const recolour = (load: () => Promise<string>) => {
        let svg: Promise<string> | null = null;
        return () => (svg ??= load().then((source) =>
          source.replace(/fill: (yellow|#26f|red|orange|limegreen)(?=")/g, (_, fill: string) => `fill: ${SVG_FILLS[fill]}`)));
      };
      cube3x3x3.svg = recolour(cube3x3x3.svg);
      if (cube3x3x3.llSVG) cube3x3x3.llSVG = recolour(cube3x3x3.llSVG);
      hookCubeScenes(recolourMaterials);
      return twisty;
    },
  );
  return loading;
}

let warming: Promise<unknown> | null = null;

/**
 * Starts loading cubing.js's 3D code (three.js, its largest chunk) now,
 * where a 3D cube will be shown anyway: a screen that always has one, a
 * press on what opens one. Left to itself, cubing.js asks for it only as a
 * player's first frame is rendered, after the player is on the page. It asks
 * through its scene wrapper (twisty-3d-scene-wrapper), which keeps the load,
 * so it happens once. Never where no 3D cube is shown: it is about 130 KB.
 */
export function warmCube3D(): void {
  if (typeof window === 'undefined' || webglGone()) return;
  warming ??= loadRecolouredTwisty().then(() => {
    const wrapper = document.createElement('twisty-3d-scene-wrapper') as HTMLElement & { scene?: () => Promise<unknown> };
    return wrapper.scene?.();
  }).then(noteCubeCode).catch(() => { warming = null; });
}

interface ColorLike {
  clone(): ColorLike;
  setHex(hex: number): ColorLike;
  set(color: string): ColorLike;
  convertLinearToSRGB(): ColorLike;
  equals(color: ColorLike): boolean;
}

interface MaterialLike {
  color?: ColorLike;
  side?: number;
  transparent?: boolean;
  opacity?: number;
}

interface NodeLike {
  material?: MaterialLike | MaterialLike[];
  traverse(callback: (node: NodeLike) => void): void;
}

// cubing.js builds each colour as `new Color(hex).convertLinearToSRGB()`.
const isColor = (color: ColorLike, hex: number) => color.equals(color.clone().setHex(hex).convertLinearToSRGB());

// The floating hints of hidden stickers (see showHiddenTopRows), which face away
// from the viewer (three.js BackSide). cubing.js draws them faint, fainter
// still on its back face, and an ignored one light grey, which reads as
// white in the dark; here they are all as clear as one another, an ignored
// one in the ignored stickers' grey.
const BACK_SIDE = 1;
const HINT_OPACITY = 0.8;
const IGNORED = 0x666666;
const IGNORED_HINT = 0xcccccc;
/** Materials already in the palette, or with no colour of it. */
const recoloured = new WeakSet<MaterialLike>();

/**
 * Recolours the sticker materials in `root` not seen yet. They are shared by every cube, but
 * a hint's is reachable only once a stickering mask has put it on a sticker, so cube-look.ts
 * also asks for it before each frame a cube is drawn in: cubing.js tells of one change a
 * frame, and a second set of hints in it stayed in cubing.js's own colours on a cube at rest.
 */
function recolourMaterials(root: NodeLike) {
  root.traverse((node) => {
    for (const material of [node.material ?? []].flat()) {
      const color = material.color;
      if (!color || recoloured.has(material)) continue;
      recoloured.add(material);
      if (material.side === BACK_SIDE && material.transparent) {
        material.opacity = HINT_OPACITY;
        if (isColor(color, IGNORED_HINT)) color.setHex(IGNORED).convertLinearToSRGB();
      }
      const match = MATERIAL_COLORS.find(([from]) => isColor(color, from));
      if (!match) continue;
      color.set(match[1]).convertLinearToSRGB();
    }
  });
}

// Recolours the shared 3D sticker materials. Only the first call changes them,
// but every player may have drawn a frame with the old colours, so each one
// is asked to redraw.
export async function recolour3DPlayer(player: TwistyPlayer): Promise<void> {
  if (webglGone()) return;
  recolourMaterials((await player.experimentalCurrentThreeJSPuzzleObject()) as unknown as NodeLike);
  // A player already played or gone to a step (CasePlayback) is drawn again where it is, not set back to its start.
  if (await player.experimentalModel.timestampRequest.get() === 'auto') player.timestamp = 'start';
  else for (const vantage of await player.experimentalCurrentVantages()) vantage.scheduleRender();
}

// Every cube's look, beside its colours (see drawOnPage).
const PLAYER_CSS = `
.wrapper { background: none !important; }
`;
let playerSheet: CSSStyleSheet | null = null;

/**
 * Sets a player to the look every cube has: drawn straight on the page, with
 * nothing behind it and only the faces in view (no floating stickers for the
 * hidden ones), in the app's theme, and a 3D one in the app's look
 * (cube-look.ts: raised stickers and rounded pieces, a zinc body, a soft light) at as many pixels
 * as its edges need (supersample). Returns the way to stop following the
 * theme. A 3D one tells `onDrawn` once it has been drawn in the look, and
 * is measured for the field (cube-perf.ts; `kind`: VirtualCube's or a case's).
 * `atOnce` marks a cube made to play, whose first frame never waits for its
 * shaders to link (cube-look.ts's holdFirst). Without WebGL it is drawn flat
 * instead (webgl-fallback.ts), and `onDrawn` told then; so it is for as long as
 * the 3D code is on its way, but with `standIn` false (a picture stands there already).
 *
 * cubing.js's dark scheme suits its controls (darker buttons and scrubber),
 * but it also lays a grey, chequered panel behind the puzzle, which
 * background "none" leaves; a sheet of the player's own takes it away. The
 * sheet goes in the player's (closed) shadow root, reached from
 * `contentWrapper`, the player's public wrapper, as cubing.js adds its own;
 * it is added first, hence `!important` over the panel.
 */
export function drawOnPage(player: HTMLElement, { view = '3d', onDrawn, kind = 'case', atOnce = false, standIn = true }: { view?: '2d' | '3d'; onDrawn?: () => void; kind?: CubeKind; atOnce?: boolean; standIn?: boolean } = {}): () => void {
  player.setAttribute('background', 'none');
  player.setAttribute('hint-facelets', 'none');
  const root = (player as HTMLElement & { contentWrapper?: HTMLElement }).contentWrapper?.getRootNode();
  if (root instanceof ShadowRoot) {
    if (!playerSheet) {
      playerSheet = new CSSStyleSheet();
      playerSheet.replaceSync(PLAYER_CSS);
    }
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, playerSheet];
  }
  const unwatch = watchDarkTheme((dark) => player.setAttribute('color-scheme', dark ? 'dark' : 'light'));
  if (view === '2d') return unwatch;
  type Styled = Parameters<typeof styleCube>[0];
  player.setAttribute('experimental-facelet-scale', String(FACELET_SCALE));
  const perf = startCubePerf(kind);
  measureCube(player, perf);
  const unfollow = followCube(player, () => hasDrawn(player), () => {
    cubeShownFlat(perf);
    onDrawn?.();
  }, standIn);
  void whenDrawn(player).then(() => (standsIn(player) ? endFadeIns(player).then(() => endStandIn(player)) : undefined));
  // A cube made to play draws its first frame at once, its shaders or not (cube-look.ts).
  if (atOnce) drawAtOnce(player);
  // After the caller has put the player on the page (cubing.js builds a
  // player's cube once it is there).
  let fallback: ReturnType<typeof setTimeout> | undefined;
  queueMicrotask(() => {
    if (!player.isConnected || webglGone()) return;
    const styled = Promise.all([styleCube(player as Styled), supersample(player)]);
    // Told once a frame in the look has been drawn (the render it asks for,
    // then one more frame), with cubing.js's own fade-ins at their end: the
    // cube is shown whole at once, in place of what stood for it. Never
    // before its first frame, which waits for its shaders on a first visit.
    if (onDrawn) {
      // At most HOLD_LIMIT_MS and a second later (a cube that never draws);
      // the timer is cleared once drawn or gone, so it never keeps the player.
      const drawn = Promise.race([
        whenDrawn(player).then(() => clearTimeout(fallback)),
        new Promise((resolve) => { fallback = setTimeout(resolve, HOLD_LIMIT_MS + 1000); }),
      ]);
      void Promise.all([styled, drawn]).then(() => endFadeIns(player)).then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!player.isConnected) return;
        void endFadeIns(player).then(() => { if (player.isConnected) onDrawn(); });
      })), () => {});
    }
  });
  return () => {
    clearTimeout(fallback);
    unwatch();
    unfollow();
    forgetCube(player as Styled);
    endCubePerf(perf);
  };
}

/** Ends the animations in a player's shadow roots (its canvas's fade-in, its flash on a new puzzle). */
async function endFadeIns(player: HTMLElement) {
  const twisty = player as HTMLElement & {
    contentWrapper?: HTMLElement;
    experimentalCurrentVantages?: () => Promise<{ contentWrapper?: HTMLElement }[]>;
  };
  const wrappers = [twisty.contentWrapper, ...(await twisty.experimentalCurrentVantages?.() ?? []).map((vantage) => vantage.contentWrapper)];
  for (const wrapper of wrappers) {
    const root = wrapper?.getRootNode();
    if (root instanceof ShadowRoot) for (const animation of root.getAnimations()) animation.finish();
  }
}

// The 3D view drawn at this many times its pixels and shown at its size:
// twice on a screen of fewer than two pixels to the point, where cubing.js's
// edges (its antialiasing alone) look rough; a Retina screen draws it as it is.
const supersampling = () => (typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? Math.max(1, Math.ceil(2 / devicePixelRatio)) : 1);
const sampleSheets = new Map<number, CSSStyleSheet>();

/**
 * Draws a player's 3D view at more pixels than it shows, so its edges are
 * smooth. cubing.js sizes its canvas from its view's wrapper (times the
 * device's pixel ratio, which cannot be changed for it alone), so in the
 * view's own shadow root the wrapper is laid out `scale` times as large and
 * the canvas shown at the view's size, from its top left (the wrapper a
 * block from its start, not cubing.js's centred grid, so the canvas's share of it is exact); the
 * view clips the rest. Dragging reads the canvas's own size, so it turns as before.
 */
async function supersample(player: HTMLElement) {
  const scale = supersampling();
  if (scale === 1) return;
  const twisty = player as HTMLElement & {
    experimentalCurrentThreeJSPuzzleObject?: () => Promise<unknown>;
    experimentalCurrentVantages?: () => Promise<{ contentWrapper?: HTMLElement }[]>;
  };
  if (!twisty.experimentalCurrentVantages || !twisty.experimentalCurrentThreeJSPuzzleObject) return;
  await twisty.experimentalCurrentThreeJSPuzzleObject();
  let sheet = sampleSheets.get(scale);
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(`
:host { overflow: hidden; }
.wrapper { display: block !important; place-content: start !important; width: ${scale * 100}% !important; height: ${scale * 100}% !important; pointer-events: none; }
.wrapper > canvas { display: block; width: ${100 / scale}% !important; height: ${100 / scale}% !important; max-width: none !important; max-height: none !important; pointer-events: auto; }
`);
    sampleSheets.set(scale, sheet);
  }
  for (const vantage of await twisty.experimentalCurrentVantages()) {
    const root = vantage.contentWrapper?.getRootNode();
    if (root instanceof ShadowRoot && !root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  }
}
