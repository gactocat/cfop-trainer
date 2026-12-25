// Run with Node 24 on a machine with a GPU (a Mac), against a running app:
// npx playwright install chromium   # once
// node --import ./scripts/register-src-alias.mjs scripts/make-share-cube.mts [base URL, default http://localhost:3000]
//
// Makes the pieces the share image's cube is put together from
// (lib/share-image/cube-pieces.ts says how): the app's own 3D cube, drawn
// by WebGL from the player's angle for each theme with no stickers and with
// every sticker in one colour, as src/images/share-cube/{dark,light}.png.
// Run it when the 3D cube's look, colours or angle change
// (lib/cube-look.ts, cube-shader-patch.ts, cube-colors.ts), then
// verify-share-cube.mts, and look at the pictures. It refuses a software
// renderer, whose edges and light can differ by a shade.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { IGNORED } from '@/lib/cube-look';
import { faceAxes, playerProjector, type Vec } from '@/lib/flat-cube';
import { CELL_STEP, CELLS_TILE, composeCube, PIECE_COLOURS, SHEET_COLUMNS, shrink } from '@/lib/share-image/cube-pieces';
import { colourOfLetter } from '@/lib/share-image/payload';
import { encodePng, type Pixels } from '@/lib/share-image/png';
import { boundsOf, crop, drawCube, openCube, setTheme } from './share-cube-render.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const OUT = new URL('../src/images/share-cube/', import.meta.url);
/** Each pixel kept is the average of this many each way: the cube is kept about 600 high, twice the largest the images show. */
const SAMPLES = 4;
/** The side of the square the cube is drawn on, in pixels. */
const CANVAS = 3200;

/** Each sticker's place as drawn, its whole square of the face: U, F, R, row by row as seen. */
const FACES: { normal: Vec; at: (row: number, column: number) => Vec }[] = [
  { normal: [0, 1, 0], at: (r, c) => [c - 1, 1.5, r - 1] },
  { normal: [0, 0, 1], at: (r, c) => [c - 1, 1 - r, 1.5] },
  { normal: [1, 0, 0], at: (r, c) => [1.5, 1 - r, 1 - c] },
];
const project = playerProjector(1);
const SQUARES = FACES.flatMap(({ normal, at }) => Array.from({ length: 9 }, (_, i) => {
  const centre = at(Math.floor(i / 3), i % 3);
  const [a, b] = faceAxes(normal);
  return [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([u, v]) => {
    // Raised a little, as the stickers are.
    const [x, y] = project([0, 1, 2].map((k) => centre[k] + a[k] * u + b[k] * v + normal[k] * 0.009) as Vec);
    return [((x + 1) * CANVAS) / 2, ((y + 1) * CANVAS) / 2];
  });
}));
/** The sticker whose square a point is in, from 1; 0 for none. */
function cellAt(x: number, y: number): number {
  return 1 + SQUARES.findIndex((square) => {
    const sides = square.map(([ax, ay], i) => {
      const [bx, by] = square[(i + 1) % 4];
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    });
    return sides.every((s) => s >= 0) || sides.every((s) => s <= 0);
  });
}

const { browser, page, renderer } = await openCube(BASE, { gpu: true });
try {
  assert.doesNotMatch(renderer, /swiftshader|llvmpipe|software/i, 'needs a GPU');
  console.log(renderer);
  let box: ReturnType<typeof boundsOf> | null = null;
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    const draw = async (shown: Parameters<typeof drawCube>[1]) => {
      const image = await drawCube(page, shown, CANVAS, { hiddenFaces: false });
      if (!box) box = boundsOf(await drawCube(page, { colour: STICKER_COLOURS.white }, CANVAS, { hiddenFaces: false }), SAMPLES);
      const cut = crop(image, box);
      return shrink(cut, cut.width / SAMPLES, cut.height / SAMPLES);
    };
    const body = await draw('body');
    const colours: Pixels[] = [];
    for (const letter of PIECE_COLOURS) colours.push(await draw({ colour: letter === 'x' ? IGNORED[theme] : STICKER_COLOURS[colourOfLetter(letter)] }));
    const { width, height } = body;
    const sheet: Pixels = { width: width * SHEET_COLUMNS, height: height * SHEET_COLUMNS, data: new Uint8Array(width * height * 4 * SHEET_COLUMNS ** 2) };
    const put = (tile: number, x: number, y: number, rgba: ArrayLike<number>) => {
      const at = ((Math.floor(tile / SHEET_COLUMNS) * height + y) * sheet.width + (tile % SHEET_COLUMNS) * width + x) * 4;
      sheet.data.set(rgba, at);
    };
    let outside = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const of = (image: Pixels) => image.data.subarray(i, i + 4);
      put(0, x, y, of(body));
      if (colours.every((image) => of(image).every((v, k) => v === body.data[i + k]))) continue;
      const cell = cellAt(box!.x + (x + 0.5) * SAMPLES, box!.y + (y + 0.5) * SAMPLES);
      if (cell === 0) { outside++; continue; }
      const mark = cell * CELL_STEP;
      put(CELLS_TILE, x, y, [mark, mark, mark, 255]);
      colours.forEach((image, k) => put(1 + k, x, y, of(image)));
    }
    assert.equal(outside, 0, `${outside} pixels of stickers in no sticker's square: the camera is not lib/flat-cube.ts's playerProjector's`);
    // Put together all in one colour, it is the cube it was cut from.
    PIECE_COLOURS.forEach((letter, k) => assert.ok(Buffer.compare(composeCube(sheet, letter.repeat(27)).data, colours[k].data) === 0, `${theme} ${letter}: the pieces do not make the cube`));
    const file = encodePng(sheet, { level: 9, small: true });
    await writeFile(new URL(`${theme}.png`, OUT), file);
    console.log(`${theme}: ${width} x ${height} a tile, ${(file.length / 1024).toFixed(0)} KB`);
  }
} finally {
  await browser.close();
}
