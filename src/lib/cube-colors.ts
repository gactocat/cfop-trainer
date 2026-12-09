// Recolours cubing.js's 3x3x3 stickers to the softer palette of the app icon.
//
// cubing.js has no colour-scheme option, so this reaches into two internals:
// the 2D SVG sources on the shared `cube3x3x3` puzzle loader, and the three.js
// sticker materials of the 3D cube, which cubing.js shares across players.
// Recheck both after upgrading cubing.js; if either changes, players fall back
// to the default colours.

import type { TwistyPlayer } from 'cubing/twisty';
import { getShownCubeLook, subscribeShownCubeLook, type CubeLook } from '@/lib/cube-look';
import { watchDarkTheme } from '@/lib/theme-scheme';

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
      return twisty;
    },
  );
  return loading;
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
// A regular hint for each face and the ignored one.
const HINT_KINDS = 7;
const hintsSet = new Set<MaterialLike>();

function recolour(root: NodeLike) {
  root.traverse((node) => {
    for (const material of [node.material ?? []].flat()) {
      const color = material.color;
      if (!color) continue;
      const hint = material.side === BACK_SIDE && material.transparent;
      if (hint && !hintsSet.has(material)) {
        hintsSet.add(material);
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
// is asked to redraw. A hint's material is reachable only once a stickering
// mask has put it on a sticker, so it is looked for again before each frame
// the player draws, until every kind has been found.
export async function recolour3DPlayer(player: TwistyPlayer): Promise<void> {
  let root: NodeLike | null = null;
  root = (await player.experimentalCurrentThreeJSPuzzleObject(() => {
    if (root && hintsSet.size < HINT_KINDS) recolour(root);
  })) as unknown as NodeLike;
  recolour(root);
  player.timestamp = 'start';
}

// Every cube's look, beside its colours (see drawOnPage).
const PLAYER_CSS = `
.wrapper { background: none !important; }
.wrapper.dark-mode > .visualization-wrapper { filter: drop-shadow(0 0 1px rgb(255 255 255 / 0.35)); }
:host([data-cube-look]) .wrapper.dark-mode > .visualization-wrapper { filter: none; }
`;
let playerSheet: CSSStyleSheet | null = null;

/**
 * Sets a player to the look every cube has: drawn straight on the page, with
 * nothing behind it and only the faces in view (no floating stickers for the
 * hidden ones), in the app's theme. Returns the way to stop following the
 * theme.
 *
 * cubing.js's dark scheme suits its controls (darker buttons and scrubber),
 * but it also lays a grey, chequered panel behind the puzzle, which
 * background "none" leaves; a sheet of the player's own takes it away. The
 * cube's black body, which outlines it on a light page, would melt into a
 * dark one, so in the dark a faint light rim follows the puzzle's outline
 * (not the controls'). The sheet goes in the player's (closed) shadow root,
 * reached from `contentWrapper`, the player's public wrapper, as cubing.js
 * adds its own; it is added first, hence `!important` over the panel.
 */
export function drawOnPage(player: HTMLElement): () => void {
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
  const unfollow = followCubeLook(player);
  // After the caller has put the player on the page.
  queueMicrotask(() => void supersample(player));
  return () => { unwatch(); unfollow(); };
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
  if (!twisty.experimentalCurrentVantages || !twisty.experimentalCurrentThreeJSPuzzleObject || !player.isConnected) return;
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

/**
 * Draws the player in the cubes' look developer mode chose (cube-look.ts),
 * now and whenever it changes. cubing.js's own look needs nothing, so the
 * restyling is loaded only once another look has been chosen.
 */
function followCubeLook(player: HTMLElement): () => void {
  type Styler = typeof import('@/lib/cube-look-3d');
  let styler: Styler | null = null;
  let gone = false;
  let styled = false;
  const follow = () => {
    const look: CubeLook = getShownCubeLook();
    if (look === 'now' && !styled) return;
    styled = true;
    void import('@/lib/cube-look-3d').then((module) => {
      if (gone) return;
      styler = module;
      void module.styleCube(player as Parameters<Styler['styleCube']>[0], getShownCubeLook());
    });
  };
  // After the caller has put the player on the page.
  queueMicrotask(follow);
  const unsubscribe = subscribeShownCubeLook(follow);
  return () => {
    gone = true;
    unsubscribe();
    (styler as Styler | null)?.forgetCube(player as Parameters<Styler['forgetCube']>[0]);
  };
}
