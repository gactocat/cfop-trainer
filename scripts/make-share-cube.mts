// Run with Node 24 on a machine with a GPU (a Mac), against a running app:
// npx playwright install chromium   # once
// node --import ./scripts/register-src-alias.mjs scripts/make-share-cube.mts [base URL, default http://localhost:3000]
//
// Makes the pieces the share image's cube is put together from
// (lib/share-image/cube-pieces.ts says how): the app's own 3D cube, drawn
// by WebGL from the app icon's angle for each theme with no stickers and with
// every sticker in one colour, as src/images/share-cube/: a solve's cube
// with its top layer turned as the icon's is, an F2L case's with its layers
// in line (docs/solve.md says why).
// Run it when the 3D cube's look, colours or angle change
// (lib/cube-look.ts, cube-shader-patch.ts, cube-colors.ts), then
// verify-share-cube.mts, and look at the pictures. It refuses a software
// renderer, whose edges and light can differ by a shade.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { IGNORED } from '@/lib/cube-look';
import { CELL_STEP, CELLS_TILE, composeCube, PIECE_COLOURS, SHEET_COLUMNS, SHEET_FOLDER, sheetName, shrink, TOP_TURN, type CubeKind } from '@/lib/share-image/cube-pieces';
import { colourOfLetter } from '@/lib/share-image/payload';
import { encodePng, type Pixels } from '@/lib/share-image/png';
import { boundsOf, crop, CUBE_HEIGHT, drawCube, frameOn, lookAsIcon, openCube, setCube, setTheme, stickerSquares } from './share-cube-render.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const OUT = new URL(`../${SHEET_FOLDER}/`, import.meta.url);
/** Each pixel kept is the average of this many each way: a tile is kept 600 high, twice the largest the images show. */
const SAMPLES = 4;
/** The side of the square the cube is drawn on, in pixels. */
const CANVAS = 3200;

const ALL = (pieces: number, facelets: number) => ({ pieces: Array.from({ length: pieces }, () => ({ facelets: Array<string>(facelets).fill('regular') })) });
const FULL = { orbits: { CORNERS: ALL(8, 3), EDGES: ALL(12, 2), CENTERS: ALL(6, 4) } };

/** The sticker whose square a point is in, from 1; 0 for none. The top layer's come first: turned, its corner stands in front of the layer below. */
const TOP_FIRST = [...Array(27).keys()].sort((a, b) => Number(isTop(b)) - Number(isTop(a)) || a - b);
function isTop(sticker: number) { return sticker < 9 || sticker % 9 < 3; }
function cellAt(squares: [number, number][][], x: number, y: number): number {
  return 1 + (TOP_FIRST.find((i) => {
    const square = squares[i];
    const sides = square.map(([ax, ay], i) => {
      const [bx, by] = square[(i + 1) % 4];
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    });
    return sides.every((s) => s >= 0) || sides.every((s) => s <= 0);
  }) ?? -1);
}

const { browser, page, renderer } = await openCube(BASE, { gpu: true });
try {
  assert.doesNotMatch(renderer, /swiftshader|llvmpipe|software/i, 'needs a GPU');
  console.log(renderer);
  await mkdir(OUT, { recursive: true });
  const box = frameOn(CANVAS);
  await lookAsIcon(page);
  await setCube(page, '', FULL);
  const cube = boundsOf(await drawCube(page, { colour: STICKER_COLOURS.white }, CANVAS, { hiddenFaces: false }), 1);
  const off = [cube.height - box.height * CUBE_HEIGHT, cube.x + cube.width / 2 - box.x - box.width / 2, cube.y + cube.height / 2 - box.y - box.height / 2];
  assert.ok(off.every((v) => Math.abs(v) <= 2), `the cube is not in the icon's frame (its height, middle across and down are ${off.map((v) => v.toFixed(1))} pixels off): set ZOOM and FRAME in share-cube-render.mts`);
  for (const kind of ['solve', 'f2l'] as const) await makeSheets(kind, box);
} finally {
  await browser.close();
}

/** Both themes' sheets of the cube a solve or an F2L case shows. */
async function makeSheets(kind: CubeKind, box: ReturnType<typeof frameOn>) {
  const turn = TOP_TURN[kind];
  await setCube(page, '', FULL, turn);
  // A sticker's own square; then a wider one for its edge's last pixels, which under a turned layer's edge would take the sticker below's too.
  const [own, wide] = [await stickerSquares(page, CANVAS, turn, 0.5), await stickerSquares(page, CANVAS, turn, 0.54)];
  assert.ok([own, wide].every((squares) => squares.filter(Boolean).length === 27), 'the 27 stickers in view');
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(page, theme);
    const draw = async (shown: Parameters<typeof drawCube>[1]) => {
      const image = await drawCube(page, shown, CANVAS, { hiddenFaces: false });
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
      const at = [box.x + (x + 0.5) * SAMPLES, box.y + (y + 0.5) * SAMPLES] as const;
      const cell = cellAt(own, ...at) || cellAt(wide, ...at);
      if (cell === 0) { outside++; continue; }
      const mark = cell * CELL_STEP;
      put(CELLS_TILE, x, y, [mark, mark, mark, 255]);
      colours.forEach((image, k) => put(1 + k, x, y, of(image)));
    }
    assert.equal(outside, 0, `${outside} pixels of stickers in no sticker's square`);
    // Put together all in one colour, it is the cube it was cut from.
    PIECE_COLOURS.forEach((letter, k) => assert.ok(Buffer.compare(composeCube(sheet, letter.repeat(27)).data, colours[k].data) === 0, `${kind} ${theme} ${letter}: the pieces do not make the cube`));
    const file = encodePng(sheet, { level: 9, small: true });
    await writeFile(new URL(sheetName(kind, theme), OUT), file);
    console.log(`${sheetName(kind, theme)}: ${width} x ${height} a tile, ${(file.length / 1024).toFixed(0)} KB`);
  }
}
