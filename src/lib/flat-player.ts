// A cubing.js 3D player drawn as flat SVG, for a browser without WebGL
// (webgl-fallback.ts loads this only there). It reads the player's own model,
// which needs no WebGL: where the pieces are and how far the move being made
// has turned, the stickering, the floating hidden stickers and the view. So
// whatever plays, steps or guides the player shows here as it would in 3D,
// with a turning layer turning.
//
// The view, the outline, the stickers and the colours are the lists' flat
// cases' (FlatCase, playerProjector), whose size and place are the 3D
// cube's. The drawing goes in the player's own shadow root, in place of its
// 3D view, so all that places, hides or removes the player does the same to
// it. Like cube-colors.ts this reaches into cubing.js's model: recheck it
// after upgrading (scripts/verify-flat-player.mts).

import { STICKER_COLOURS } from '@/lib/cube-colors';
import { BODY, IGNORED } from '@/lib/cube-look';
import { faceAxes, FLAT_HALF, FLAT_STICKER, MOVES, playerProjector, roundedHull, roundedSquare, toPath, type Face, type Vec } from '@/lib/flat-cube';
import { watchDarkTheme } from '@/lib/theme-scheme';

interface Prop<T> {
  get(): Promise<T>;
  addFreshListener(listener: (value: T) => void): void;
  removeFreshListener(listener: (value: T) => void): void;
}
interface Position {
  pattern: { patternData: Record<string, { pieces: number[]; orientation: number[] }> };
  /** The move being made: `fraction` of it, `direction` -1 when it is undone. */
  movesInProgress: { move: { family: string; amount: number }; direction: number; fraction: number }[];
}
type FaceletMask = string | { mask: string; hintMask?: string } | null;
interface Mask { orbits: Record<string, { pieces: ({ facelets: FaceletMask[] } | null)[] }> }
interface Orbit { latitude: number; longitude: number }
interface Model {
  legacyPosition: Prop<Position>;
  twistySceneModel: {
    stickeringMask: Prop<Mask>;
    hintFacelet: Prop<string>;
    orbitCoordinates: Prop<Orbit>;
    orbitCoordinatesRequest: { set(value: Orbit): void };
    dragInput: Prop<string>;
  };
}
type Player = HTMLElement & { contentWrapper: HTMLElement; experimentalModel: Model };

// cubing.js's cube: white up, green in front. Its places by the faces they
// touch, in its order; a sticker is a place and one of its faces.
const COLOUR: Record<string, string> = {
  U: STICKER_COLOURS.white, D: STICKER_COLOURS.yellow, F: STICKER_COLOURS.green,
  B: STICKER_COLOURS.blue, R: STICKER_COLOURS.red, L: STICKER_COLOURS.orange,
};
const PLACES: Record<string, string[]> = {
  CORNERS: ['UFR', 'URB', 'UBL', 'ULF', 'DRF', 'DFL', 'DLB', 'DBR'],
  EDGES: ['UF', 'UR', 'UB', 'UL', 'DF', 'DR', 'DB', 'DL', 'FR', 'FL', 'BR', 'BL'],
  CENTERS: ['U', 'L', 'F', 'R', 'B', 'D'],
};
const NORMAL: Record<Face, Vec> = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };
interface Place { orbit: string; place: number; facelet: number; cubie: Vec; normal: Vec }
const STICKERS: Place[] = Object.entries(PLACES).flatMap(([orbit, places]) => places.flatMap((name, place) => {
  const cubie = [...name].reduce<Vec>((at, face) => add(at, NORMAL[face as Face]), [0, 0, 0]);
  return [...name].map((face, facelet): Place => ({ orbit, place, facelet, cubie, normal: NORMAL[face as Face] }));
}));

/** How far a hidden sticker floats off its piece's centre, and how clear it is (cubing.js's, cube-colors.ts). */
const HINT_AT = 1.45;
const HINT_OPACITY = 0.8;
/** The player's camera, in this drawing's units (the cube's side is 3). */
const CAMERA = 18;
/** The piece's edges' rounding seen on the outline. */
const CORNER = 0.07;

const SHEET = `
.wrapper.flat-cube { position: relative; }
.wrapper.flat-cube > .visualization-wrapper { visibility: hidden; }
.wrapper.flat-cube > svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.wrapper.flat-cube > svg.turned-by-dragging { cursor: grab; touch-action: none; }
.wrapper.flat-cube > svg.turned-by-dragging:active { cursor: grabbing; }
`;
let sheet: CSSStyleSheet | null = null;

function add(a: Vec, b: Vec): Vec {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
const scaled = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** `v` turned by `angle` (right-handed, radians) about an axis. */
function turned(v: Vec, axis: number, angle: number): Vec {
  if (angle === 0) return v;
  const i = (axis + 1) % 3;
  const j = (axis + 2) % 3;
  const out: Vec = [...v];
  out[i] = v[i] * Math.cos(angle) - v[j] * Math.sin(angle);
  out[j] = v[i] * Math.sin(angle) + v[j] * Math.cos(angle);
  return out;
}

/** The cube's axis being turned about and each of its three layers' angle, from the moves being made. */
function layerAngles(moves: Position['movesInProgress']): { axis: number; angles: number[] } {
  let axis = 1;
  const angles = [0, 0, 0];
  for (const { move, direction, fraction } of moves) {
    const wide = /^[URFDLB]w$/.test(move.family) ? move.family[0].toLowerCase() : move.family;
    const known = MOVES[wide];
    // A move of a notation not drawn here shows once it is made.
    if (!known || (angles.some((a) => a !== 0) && known[0] !== axis)) continue;
    axis = known[0];
    for (let layer = -1; layer <= 1; layer++) {
      const at: Vec = [0, 0, 0];
      at[axis] = layer;
      if (known[2](at)) angles[layer + 1] += (known[1] * move.amount * direction * fraction * Math.PI) / 2;
    }
  }
  return { axis, angles };
}

interface Shape { d: string; fill: string; opacity?: number }

/** The cube as shapes from the back to the front. */
function shapesOf(position: Position, mask: Mask, hints: boolean, view: Orbit, theme: 'dark' | 'light'): Shape[] {
  const lat = (view.latitude * Math.PI) / 180;
  const lon = (view.longitude * Math.PI) / 180;
  const eye: Vec = [CAMERA * Math.cos(lat) * Math.sin(lon), CAMERA * Math.sin(lat), CAMERA * Math.cos(lat) * Math.cos(lon)];
  const project = playerProjector(FLAT_HALF, view.latitude, view.longitude);
  const { patternData } = position.pattern;
  const { axis, angles } = layerAngles(position.movesInProgress);

  const square = (centre: Vec, normal: Vec, angle: number) => {
    const [a, b] = faceAxes(normal);
    return toPath(roundedSquare(centre, turned(a, axis, angle), turned(b, axis, angle), FLAT_STICKER.size / 2, FLAT_STICKER.radius).map(project));
  };
  const behind: Shape[] = [];
  const stickers: Shape[][] = [[], [], []];
  for (const { orbit, place, facelet, cubie, normal } of STICKERS) {
    const { pieces, orientation } = patternData[orbit];
    const count = PLACES[orbit][place].length;
    // The sticker here is its piece's facelet (facelet + orientation), as in hidden-top-rows.ts.
    const home = (facelet + (count === 1 ? 0 : orientation[place])) % count;
    const own = mask.orbits[orbit]?.pieces[pieces[place]]?.facelets[home] ?? 'regular';
    const main = typeof own === 'string' ? own : own.mask;
    const layer = cubie[axis] + 1;
    const angle = angles[layer];
    const out = turned(normal, axis, angle);
    const centre = turned(add(cubie, scaled(normal, 0.5)), axis, angle);
    const front = dot(out, add(eye, scaled(centre, -1))) > 0;
    const look = front ? main : typeof own === 'string' ? own : own.hintMask ?? own.mask;
    if (look === 'invisible' || (!front && !hints)) continue;
    const fill = look === 'ignored' ? IGNORED[theme] : COLOUR[PLACES[orbit][pieces[place]][home]];
    if (front) stickers[layer].push({ d: square(centre, normal, angle), fill });
    else behind.push({ d: square(turned(add(cubie, scaled(normal, HINT_AT)), axis, angle), normal, angle), fill, opacity: HINT_OPACITY });
  }

  // Layers turned as one are one block; the blocks, split by planes across
  // the axis, are drawn from the farthest from the eye to its own.
  const blocks: { from: number; to: number }[] = [];
  for (let layer = 0; layer < 3; layer++) {
    const last = blocks[blocks.length - 1];
    if (last && angles[last.to] === angles[layer]) last.to = layer;
    else blocks.push({ from: layer, to: layer });
  }
  const away = ({ from, to }: { from: number; to: number }) => Math.max(from - 1.5 - eye[axis], eye[axis] - (to - 0.5));
  blocks.sort((a, b) => away(b) - away(a));
  const out = behind;
  for (const { from, to } of blocks) {
    const corners: Vec[] = [];
    for (const end of [from - 1.5, to - 0.5]) for (const u of [-1.5, 1.5]) for (const v of [-1.5, 1.5]) {
      const corner: Vec = [0, 0, 0];
      corner[axis] = end;
      corner[(axis + 1) % 3] = u;
      corner[(axis + 2) % 3] = v;
      corners.push(turned(corner, axis, angles[from]));
    }
    out.push({ d: roundedHull(corners.map(project), CORNER), fill: BODY[theme] });
    for (let layer = from; layer <= to; layer++) out.push(...stickers[layer]);
  }
  return out;
}

/** Turns the view as the pointer drags `svg`, as cubing.js's own dragging does (at its pace, without the glide after). */
function turnByDragging(svg: SVGSVGElement, scene: Model['twistySceneModel']) {
  let last: { id: number; x: number; y: number } | null = null;
  const tempered = (share: number) => (Math.sign(share) * Math.log(Math.abs(share * 10) + 1)) / 6;
  svg.addEventListener('pointerdown', (event) => {
    if (!svg.classList.contains('turned-by-dragging')) return;
    last = { id: event.pointerId, x: event.clientX, y: event.clientY };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    if (!last || last.id !== event.pointerId) return;
    const { width, height } = svg.getBoundingClientRect();
    const size = Math.min(width, height);
    const dx = tempered((event.clientX - last.x) / size);
    const dy = tempered(((event.clientY - last.y) / size) * 0.75);
    last = { id: event.pointerId, x: event.clientX, y: event.clientY };
    void scene.orbitCoordinates.get().then(({ latitude, longitude }) => {
      scene.orbitCoordinatesRequest.set({ latitude: latitude + (dy * 360) / Math.PI, longitude: longitude - (dx * 360) / Math.PI });
    });
  });
  const end = () => { last = null; };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
}

/** Draws `player` flat from now on, `onShown` told at its first drawing. Returns the way to stop. */
export function drawFlat(player: HTMLElement, onShown: () => void): () => void {
  const { contentWrapper: wrapper, experimentalModel: model } = player as Player;
  const scene = model.twistySceneModel;
  const root = wrapper.getRootNode();
  if (root instanceof ShadowRoot) {
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(SHEET);
    }
    if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `${-FLAT_HALF} ${-FLAT_HALF} ${2 * FLAT_HALF} ${2 * FLAT_HALF}`);
  svg.setAttribute('aria-hidden', 'true');
  turnByDragging(svg, scene);

  let position: Position | null = null;
  let mask: Mask | null = null;
  let hints: string | null = null;
  let view: Orbit | null = null;
  let theme: 'dark' | 'light' = 'light';
  let shown = false;
  let frame = 0;
  const paths: SVGPathElement[] = [];
  const draw = () => {
    frame = 0;
    if (!position || !mask || !view || hints === null) return;
    const shapes = shapesOf(position, mask, hints !== 'none', view, theme);
    shapes.forEach((shape, i) => {
      const path = paths[i] ?? svg.appendChild(paths[i] = document.createElementNS('http://www.w3.org/2000/svg', 'path'));
      path.setAttribute('d', shape.d);
      path.setAttribute('fill', shape.fill);
      path.setAttribute('fill-opacity', String(shape.opacity ?? 1));
    });
    for (const path of paths.splice(shapes.length)) path.remove();
    if (shown) return;
    shown = true;
    wrapper.classList.add('flat-cube');
    wrapper.appendChild(svg);
    onShown();
  };
  // At most one drawing a frame, the first one at once.
  const redraw = () => {
    if (!shown) draw();
    else if (!frame) frame = requestAnimationFrame(draw);
  };
  const stops: (() => void)[] = [];
  const follow = <T>(prop: Prop<T>, listener: (value: T) => void) => {
    prop.addFreshListener(listener);
    stops.push(() => prop.removeFreshListener(listener));
  };
  stops.push(watchDarkTheme((dark) => { theme = dark ? 'dark' : 'light'; redraw(); }));
  follow(model.legacyPosition, (value) => { position = value; redraw(); });
  follow(scene.stickeringMask, (value) => { mask = value; redraw(); });
  follow(scene.hintFacelet, (value) => { hints = value; redraw(); });
  follow(scene.orbitCoordinates, (value) => { view = value; redraw(); });
  follow(scene.dragInput, (value) => { svg.classList.toggle('turned-by-dragging', value !== 'none'); });
  return () => {
    cancelAnimationFrame(frame);
    for (const stop of stops) stop();
    wrapper.classList.remove('flat-cube');
    svg.remove();
  };
}
