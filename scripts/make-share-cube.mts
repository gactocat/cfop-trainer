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
//
// For samples: `--icon` looks at the cube as the app's icon does
// (public/logo.svg) and gives each tile the icon's frame, the cube as large
// in it as the flat drawing before was; `--turn <degrees>` turns the top
// layer the icon's way; `--out <dir>` leaves the app's own files alone.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { IGNORED } from '@/lib/cube-look';
import { CELL_STEP, CELLS_TILE, composeCube, PIECE_COLOURS, SHEET_COLUMNS, shrink } from '@/lib/share-image/cube-pieces';
import { colourOfLetter } from '@/lib/share-image/payload';
import { encodePng, type Pixels } from '@/lib/share-image/png';
import { boundsOf, crop, drawCube, openCube, setCube, setTheme, setView, stickerSquares } from './share-cube-render.mts';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a) => /^https?:/.test(a)) ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const ICON = args.includes('--icon');
const TURN = Number(option('--turn') ?? 0);
const OUT = option('--out') ? pathToFileURL(`${resolve(option('--out')!)}/`) : new URL('../src/images/share-cube/', import.meta.url);
/** Each pixel kept is the average of this many each way: the cube is kept about 600 high, twice the largest the images show. */
const SAMPLES = 4;
/** The side of the square the cube is drawn on, in pixels. */
const CANVAS = 3200;

/**
 * The icon's view, from its corners: its lower layers are a cube drawn in
 * parallel, 24.17 degrees from above (its edges' slopes) and 52.5 round
 * from the front (their widths, 138.2 and 180.2). Seen from 15 cubes away
 * the perspective shows and no corner is more than 1.4 % of the cube's
 * height from there.
 */
const ICON_VIEW = { latitude: 24.17, longitude: 52.5, distance: 15 };
/** The icon's frame (public/logo.svg's viewBox) and the height the flat cube with its rounded corners took in it. */
const FRAME = { width: 384.8, height: 375.3, cube: 349.65 };
/** A tile's height in the icon's frame, about twice the largest the images show. */
const FRAME_HEIGHT = 600;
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
  const white = () => drawCube(page, { colour: STICKER_COLOURS.white }, CANVAS, { hiddenFaces: false });
  let box: ReturnType<typeof boundsOf>;
  if (ICON) {
    // The frame is set by the cube with its layers in line, so a turned top layer moves nothing else.
    await setView(page, { ...ICON_VIEW, zoom: 1 });
    const first = boundsOf(await white(), 1);
    const zoom = (FRAME_HEIGHT * SAMPLES * FRAME.cube) / FRAME.height / first.height;
    await setView(page, { ...ICON_VIEW, zoom });
    const cube = boundsOf(await white(), 1);
    const [width, height] = [Math.round((FRAME_HEIGHT * FRAME.width) / FRAME.height) * SAMPLES, FRAME_HEIGHT * SAMPLES];
    box = { x: Math.round(cube.x + (cube.width - width) / 2), y: Math.round(cube.y + (cube.height - height) / 2), width, height };
    console.log(`the cube takes ${((cube.width / width) * FRAME.width).toFixed(1)} x ${((cube.height / height) * FRAME.height).toFixed(1)} of the icon's frame (the flat one 330.4 x 349.7)`);
  } else box = boundsOf(await white(), SAMPLES);
  await setCube(page, '', FULL, TURN);
  // A sticker's own square; then a wider one for its edge's last pixels, which under a turned layer's edge would take the sticker below's too.
  const [own, wide] = [await stickerSquares(page, CANVAS, TURN, 0.5), await stickerSquares(page, CANVAS, TURN, 0.54)];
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
    PIECE_COLOURS.forEach((letter, k) => assert.ok(Buffer.compare(composeCube(sheet, letter.repeat(27)).data, colours[k].data) === 0, `${theme} ${letter}: the pieces do not make the cube`));
    const file = encodePng(sheet, { level: 9, small: true });
    await writeFile(new URL(`${theme}.png`, OUT), file);
    console.log(`${theme}: ${width} x ${height} a tile, ${(file.length / 1024).toFixed(0)} KB`);
  }
} finally {
  await browser.close();
}
