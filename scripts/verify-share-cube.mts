// Run with Node 24, against a running app:
// npx playwright install chromium   # once
// node --import ./scripts/register-src-alias.mjs scripts/verify-share-cube.mts [base URL, default http://localhost:3000] [--gpu] [--out <dir>]
//
// The share image's cube, put together from its pieces
// (lib/share-image/cube-pieces.ts), is the app's 3D cube: for scrambles, a
// solved cube, F2L cases and OLL cases with their grey stickers, in several
// holdings and both themes, the picture made of the stickers' letters the
// images are sent is compared with the page's own cube set to that state,
// a solve's with its top layer turned as on the images, seen from the
// icon's angle and drawn by WebGL, at the sizes the images show. The two read the state
// apart: the letters by share-image/from-record.ts, the cube by cubing.js
// and the app's stickering masks. Then the server's images: a solve's and
// an F2L attempt's share image in both themes and their links' cards hold
// that very cube, pixel for pixel.
//
// It fails when the 3D cube's look, colours or angle changed and the pieces
// were not made again (scripts/make-share-cube.mts). `--gpu` draws with this
// machine's GPU (a Mac's), as the pieces were; without it a software
// renderer will do (CI), which the app is told is a GPU. `--out` keeps each
// pair and their difference.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { rotationNeutral } from '@/lib/cube-rotation';
import { f2lStickeringMask } from '@/lib/f2l-stickering-mask';
import { invertAlg } from '@/lib/invert-alg';
import { ollStickeringMask } from '@/lib/oll-stickering-mask';
import { encodePracticeLink, type SharedAttempt } from '@/lib/practice-link';
import { exampleCubeSolve, practiceReplay } from '@/lib/practice-replay';
import { sharedSharePayload } from '@/lib/practice-share';
import { cubePicture, SHEET_FOLDER, sheetName, shrink, TOP_TURN, type CubeKind } from '@/lib/share-image/cube-pieces';
import { practiceFigure, sharePayload, viewedStickers } from '@/lib/share-image/from-record';
import { decodePng, encodePng, type Pixels } from '@/lib/share-image/png';
import { frameRotation, holdingFrame, lastLayerFace, type CubeHolding } from '@/lib/smart-cube/holding';
import { SOLVED } from '@/lib/smart-cube/cube-state';
import { modeHandSolve } from '@/lib/solve/mode-record';
import { scrambleState } from '@/lib/solve/scramble';
import { encodeSolveLink, SOLVE_LINK_PARAM } from '@/lib/solve/solve-link';
import { crop, drawCube, frameOn, lookAsIcon, openCube, setCube, setTheme, type Theme } from './share-cube-render.mts';

const args = process.argv.slice(2);
const GPU = args.includes('--gpu');
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const BASE = (args.find((a) => /^https?:/.test(a)) ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

const all = (pieces: number, facelets: number) => ({ pieces: Array.from({ length: pieces }, () => ({ facelets: Array<string>(facelets).fill('regular') })) });
const FULL = { orbits: { CORNERS: all(8, 3), EDGES: all(12, 2), CENTERS: all(6, 4) } };

/** A sheet the images are drawn from. */
const sheetOf = async (kind: CubeKind, theme: Theme) => decodePng(await readFile(new URL(`../${SHEET_FOLDER}/${sheetName(kind, theme)}`, import.meta.url)));

/** A cube to compare, in the pieces of a solve or of an F2L case; an OLL's, which no image shows as a cube, tries the greys in more places. */
interface State { kind: CubeKind; name: string; stickers: string; alg: string; mask: object }

function solve(name: string, scramble: string, holding: CubeHolding): State {
  const frame = holdingFrame(holding);
  const state = scramble ? scrambleState(scramble, 'white-green') : SOLVED;
  assert.ok(state, name);
  return { kind: 'solve', name, stickers: viewedStickers(state, frame), alg: `${scramble} ${frameRotation(frame)}`.trim(), mask: FULL };
}

/** A case as its practice sets it up: its algorithm undone on a solved cube held as practised. */
function practice(kind: 'f2l' | 'oll', caseId: string, algorithm: string, holding: CubeHolding): State {
  const setup = invertAlg(rotationNeutral(algorithm));
  const cube = exampleCubeSolve({ holding, setup, solution: algorithm, extra: '', recognitionMs: 500, pace: { move: 100, pauses: {} } });
  const start = cube && practiceReplay({ holding, solution: algorithm, seconds: 1, recognitionMs: null, cube })?.points[0];
  assert.ok(start, caseId);
  const figure = practiceFigure(kind, start.state, start.frame);
  // An OLL's figure is the last layer from above; the cube's front and right faces are grey under their top rows.
  const stickers = kind === 'f2l' ? figure : `${figure.slice(0, 9)}${figure.slice(9, 12)}xxxxxx${figure.slice(12, 15)}xxxxxx`;
  const ll = lastLayerFace(holding);
  const f2l = f2lStickeringMask(ll);
  // The images keep an F2L case's top centre in its colour, which the page's cube greys.
  f2l.orbits.CENTERS.pieces = FULL.orbits.CENTERS.pieces as typeof f2l.orbits.CENTERS.pieces;
  return { kind: 'f2l', name: `${caseId} ${holding}`, stickers, alg: `${frameRotation(holdingFrame(holding))} ${setup}`.trim(), mask: kind === 'f2l' ? f2l : ollStickeringMask(ll) };
}

const SCRAMBLE = "F2 D' F2 U' L2 U' B2 L2 R2 U' F L2 D F U B' U2 R' U' L' F'";
const STATES: State[] = [
  solve('scramble white-green', SCRAMBLE, 'white-green'),
  solve('scramble yellow-blue', "D' L2 F2 R2 U L2 D2 F2 D R2 F D2 R F' U R F2 U2 L' U'", 'yellow-blue'),
  solve('scramble red-white', SCRAMBLE, 'red-white'),
  solve('solved white-green', '', 'white-green'),
  solve('solved blue-orange', '', 'blue-orange'),
  practice('f2l', 'F2L-37', F2L_PRESET_ALGORITHMS['F2L-37'][0], 'yellow-blue'),
  practice('f2l', 'F2L-5', F2L_PRESET_ALGORITHMS['F2L-5'][0], 'white-green'),
  practice('oll', 'OLL-21', OLL_PRESET_ALGORITHMS['OLL-21'][0], 'yellow-blue'),
  practice('oll', 'OLL-2', OLL_PRESET_ALGORITHMS['OLL-2'][0], 'white-red'),
];
/** The side of the square the page's cube is drawn on: the pieces were drawn on one twice as large. */
const CANVAS = 1600;
/** The pieces' own size, then the largest and the smallest the images show (a solve timed by hand's, and an F2L case's by its algorithm). */
const HEIGHTS = [600, 291, 85];
/**
 * How far a pixel's colours may be apart on average and at the 999th of a
 * thousand (0 to 255, on the theme's card): room for another renderer's
 * edges and for the pieces' having been made smaller twice, not for another
 * light or a sticker of another colour (a grey for a yellow is 50 or more).
 */
const MEAN = 0.8;
const TAIL = 20;

/** `image` on a flat ground, its colours alone. */
function over(image: Pixels, ground: number): Float32Array {
  const out = new Float32Array(image.width * image.height * 3);
  for (let i = 0; i < image.width * image.height; i++) {
    const a = image.data[i * 4 + 3] / 255;
    for (let k = 0; k < 3; k++) out[i * 3 + k] = image.data[i * 4 + k] * a + ground * (1 - a);
  }
  return out;
}

function apart(a: Pixels, b: Pixels, ground: number) {
  const [p, q] = [over(a, ground), over(b, ground)];
  const each = Float32Array.from({ length: a.width * a.height }, (_, i) => Math.max(...[0, 1, 2].map((k) => Math.abs(p[i * 3 + k] - q[i * 3 + k]))));
  const sorted = each.slice().sort();
  return { mean: each.reduce((x, y) => x + y, 0) / each.length, tail: sorted[Math.floor(each.length * 0.999)], most: sorted[each.length - 1], each };
}

if (OUT) await mkdir(OUT, { recursive: true });
const { browser, page, renderer } = await openCube(BASE, { gpu: GPU });
console.log(renderer);
const failures: string[] = [];
let compared = 0;
const by: Record<number, { mean: number; tail: number; most: number }> = {};
try {
  const frame = frameOn(CANVAS);
  await lookAsIcon(page);
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    const sheets = { solve: await sheetOf('solve', theme), f2l: await sheetOf('f2l', theme) };
    for (const { kind, name, stickers, alg, mask } of STATES) {
      await setCube(page, alg, mask, TOP_TURN[kind]);
      const real = crop(await drawCube(page, 'as it is', CANVAS), frame);
      for (const height of HEIGHTS) {
        const made = cubePicture(sheets[kind], stickers, height);
        const shown = shrink(real, made.width, made.height);
        const { mean, tail, most, each } = apart(made, shown, theme === 'dark' ? 24 : 255);
        compared++;
        by[height] = { mean: Math.max(by[height]?.mean ?? 0, mean), tail: Math.max(by[height]?.tail ?? 0, tail), most: Math.max(by[height]?.most ?? 0, most) };
        const where = `${theme} ${name} ${height}`;
        if (mean > MEAN || tail > TAIL) failures.push(`${where}: ${mean.toFixed(2)} apart on average, ${tail.toFixed(0)} at the edges`);
        if (OUT) {
          // The cube of pieces, the page's, and their difference ten times as strong, side by side.
          const w = made.width;
          const data = new Uint8Array(w * 3 * height * 4);
          for (let y = 0; y < height; y++) {
            data.set(made.data.subarray(y * w * 4, (y + 1) * w * 4), y * w * 12);
            data.set(shown.data.subarray(y * w * 4, (y + 1) * w * 4), y * w * 12 + w * 4);
            for (let x = 0; x < w; x++) { const v = Math.min(255, each[y * w + x] * 10); data.set([v, v, v, 255], (y * w * 3 + w * 2 + x) * 4); }
          }
          await writeFile(`${OUT}/${where.replaceAll(' ', '-')}.png`, encodePng({ width: w * 3, height, data }));
        }
      }
    }
  }
} finally {
  await browser.close();
}
for (const [height, { mean, tail, most }] of Object.entries(by)) console.log(`${height} high, most apart: ${mean.toFixed(3)} on average, ${tail.toFixed(1)} at the 999th of 1000, ${most.toFixed(0)} in one pixel`);
assert.deepEqual(failures, [], 'the share image\'s cube is not the 3D cube: make its pieces again (scripts/make-share-cube.mts)');

// --- The images the server draws

/** Whether `image` has every solid pixel of `cube` somewhere, exactly: a line through its middle is looked for first. */
function holds(image: Pixels, cube: Pixels): boolean {
  const solid = (y: number, x: number) => cube.data[(y * cube.width + x) * 4 + 3] === 255;
  const middle = Math.floor(cube.height / 2);
  let from = 0;
  while (!solid(middle, from)) from++;
  let to = from;
  while (to < cube.width && solid(middle, to)) to++;
  const rows = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.length);
  const line = Buffer.from(cube.data.slice((middle * cube.width + from) * 4, (middle * cube.width + to) * 4));
  for (let at = rows.indexOf(line); at >= 0; at = rows.indexOf(line, at + 4)) {
    const top = Math.floor(at / 4 / image.width) - middle;
    const left = ((at / 4) % image.width) - from;
    let same = at % 4 === 0;
    for (let y = 0; same && y < cube.height; y++) for (let x = 0; same && x < cube.width; x++) {
      if (!solid(y, x)) continue;
      const i = ((top + y) * image.width + left + x) * 4;
      same = [0, 1, 2].every((k) => image.data[i + k] === cube.data[(y * cube.width + x) * 4 + k]);
    }
    if (same) return true;
  }
  return false;
}

const record = modeHandSolve('cfop', SCRAMBLE, 12_345);
const attempt: SharedAttempt = { practice: 'f2l', caseId: 'F2L-37', solution: F2L_PRESET_ALGORITHMS['F2L-37'][0], ms: 1234, recognitionMs: null, moveCount: 9, cube: null };
let images = 0;
for (const theme of ['dark', 'light'] as const) {
  const solved = sharePayload(record, holdingFrame('white-green'), 'en', theme);
  const practised = sharedSharePayload(attempt, 'en', theme);
  assert.ok(solved.cube && practised);
  const share = (body: object) => fetch(`${BASE}/api/share-image`, { method: 'POST', body: JSON.stringify(body) });
  const card = (data: string | null) => fetch(`${BASE}/api/solve-card?${SOLVE_LINK_PARAM}=${data}`);
  // Each with whose cube it shows and the cube's height there, in pixels.
  const asked: [string, () => Promise<Response>, CubeKind, string, number][] = [
    ['a solve\'s image', () => share(solved), 'solve', solved.cube, 291],
    ['an F2L attempt\'s image', () => share(practised), 'f2l', practised.figure, 85],
    ...(theme === 'dark' ? [
      ['a solve\'s card', () => card(encodeSolveLink(record)), 'solve', solved.cube, 254],
      ['an F2L attempt\'s card', () => card(encodePracticeLink(attempt)), 'f2l', practised.figure, 198],
    ] satisfies [string, () => Promise<Response>, CubeKind, string, number][] : []),
  ];
  for (const [name, ask, kind, stickers, height] of asked) {
    const response = await ask();
    assert.equal(response.status, 200, `${theme} ${name} answered ${response.status}`);
    assert.ok(holds(decodePng(Buffer.from(await response.arrayBuffer())), cubePicture(await sheetOf(kind, theme), stickers, height)), `${theme} ${name}: not the cube of ${stickers}, ${height} high`);
    images++;
  }
}
console.log(`share cube: ${images} images hold it; ${compared} pictures as the 3D cube draws them`);
