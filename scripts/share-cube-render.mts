// The app's own 3D cube drawn large with WebGL, for the share image's
// pieces (make-share-cube.mts) and their check (verify-share-cube.mts):
// an F2L case's page of a running app, its player's own scene and
// materials, its camera moved to where the app's icon is seen from, drawn
// square on a clear ground at the size asked for.
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright';
import { decodePng, type Pixels } from '@/lib/share-image/png';
import { moveTimeAt } from '@/lib/smart-cube/guide-cube';

export type Theme = 'dark' | 'light';

/**
 * A GPU's name given in place of a software renderer's, for a machine with
 * no GPU: the app draws its cubes flat on a software renderer (cube-look.ts),
 * though it can draw the look, only slowly.
 */
const GPU_NAME = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)';

export async function openCube(base: string, { gpu }: { gpu: boolean }): Promise<{ browser: Browser; page: Page; renderer: string }> {
  const browser = await chromium.launch(gpu ? { channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] } : {});
  const page = await browser.newPage({ viewport: { width: 900, height: 900 }, colorScheme: 'dark', serviceWorkers: 'block' });
  if (!gpu) {
    await page.addInitScript((name) => {
      for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
        const get = proto.getParameter;
        proto.getParameter = function (this: WebGLRenderingContext, p: number) { return p === 0x9246 || p === 0x1f01 ? name : get.call(this, p); };
      }
    }, GPU_NAME);
  }
  await page.goto(`${base}/f2l/F2L-5`);
  const renderer = await page.evaluate(async () => {
    /* eslint-disable @typescript-eslint/no-explicit-any -- three.js objects reached through cubing.js */
    const until = async <T,>(find: () => T | Promise<T>): Promise<T> => {
      for (let i = 0; i < 300; i++) {
        const found = await find();
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error('no 3D cube on the page');
    };
    const player = await until(() => document.querySelector('twisty-player') as any);
    const vantage = await until(async () => [...await player.experimentalCurrentVantages()][0] as any);
    const [renderer, scene, camera] = await Promise.all([vantage.renderer(), vantage.scene.scene(), vantage.camera()]);
    // In the look once a frame has been drawn.
    await until(() => { let lit = false; scene.traverse((n: any) => { lit ||= n.material?.customProgramCacheKey?.() === 'cube-look'; }); return lit; });
    const w = window as any;
    // Every sticker's material, each seen once: the page's case leaves a colour out, so all are shown for a moment.
    const paints = new Set<any>();
    const collect = () => scene.traverse((n: any) => { if (n.material?.color && n.material.side !== 1) paints.add(n.material); });
    collect();
    const regular = (pieces: number, facelets: number) => ({ pieces: Array.from({ length: pieces }, () => ({ facelets: Array(facelets).fill('regular') })) });
    player.experimentalStickeringMaskOrbits = { orbits: { CORNERS: regular(8, 3), EDGES: regular(12, 2), CENTERS: regular(6, 4) } };
    await until(() => { collect(); return paints.size >= 8; });
    // Lit too, once drawn.
    await new Promise((resolve) => setTimeout(resolve, 300));
    w.__cube = { player, renderer, scene, camera, paints };
    const gl = renderer.getContext();
    return String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL));
  });
  return { browser, page, renderer };
}

export async function setTheme(page: Page, theme: Theme) {
  await page.evaluate((to) => { document.documentElement.dataset.theme = to; }, theme);
  await page.waitForTimeout(300);
}

/**
 * The page's cube set to a state, as an algorithm from solved (white top,
 * green front) and which pieces are grey, its top layer then turned `turn`
 * degrees the way the app's icon turns it: the start of a U' as cubing.js
 * plays it, so the layer's own pieces turn.
 */
export async function setCube(page: Page, alg: string, mask: object, turn = 0) {
  await page.evaluate(async ([alg, mask, at]) => {
    const { player } = (window as any).__cube;
    player.pause();
    player.setAttribute('experimental-setup-alg', alg);
    player.setAttribute('alg', at > 0 ? "U'" : '');
    player.experimentalStickeringMaskOrbits = mask;
    const { start, end } = await player.experimentalModel.timeRange.get();
    player.experimentalModel.timestampRequest.set(start + at * (end - start));
    await player.experimentalCurrentThreeJSPuzzleObject();
    await new Promise((resolve) => setTimeout(resolve, 250));
  }, [alg, mask, moveTimeAt(turn / 90)] as const);
}

/**
 * The icon's view, from the corners of public/logo.svg: its lower layers
 * are a cube drawn in parallel, 24.17 degrees from above (its edges'
 * slopes) and 52.5 round from the front to the right (their widths, 138.2
 * and 180.2). Seen from 15 times the cube's side away the perspective
 * shows, and no corner is more than 1.4 % of the cube's height from there.
 */
const ICON_VIEW = { latitude: 24.17, longitude: 52.5, distance: 15 };
/**
 * The icon's frame (its viewBox) round the cube, on a square 1 across: the
 * cube's zoom and the frame's place, set for a cube with its layers in line
 * to stand in the frame's middle as high as the flat drawing before was
 * (CUBE_HEIGHT of the frame's). make-share-cube.mts checks them; a turned
 * top layer stands in the same frame, so it moves nothing else.
 */
const ZOOM = 2.5175;
const FRAME = { x: 376, y: 432, width: 2460, height: 2400, of: 3200 };
export const CUBE_HEIGHT = 349.65 / 375.3;

/** The frame on a square `size` pixels across. */
export function frameOn(size: number): { x: number; y: number; width: number; height: number } {
  const [x, y, width, height] = [FRAME.x, FRAME.y, FRAME.width, FRAME.height].map((v) => (v * size) / FRAME.of);
  assert.ok([x, y, width, height].every(Number.isInteger), `the frame is not in whole pixels on ${size}`);
  return { x, y, width, height };
}

/** Looks at the page's cube as the icon is seen from now on (cubing.js's own camera until then). */
export async function lookAsIcon(page: Page) {
  await page.evaluate(({ latitude, longitude, distance, zoom }) => {
    const { camera } = (window as any).__cube;
    const [lat, lon] = [latitude, longitude].map((d) => (d * Math.PI) / 180);
    camera.position.set(distance * Math.cos(lat) * Math.sin(lon), distance * Math.sin(lat), distance * Math.cos(lat) * Math.cos(lon));
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.zoom = zoom;
    camera.far = distance + 10;
    camera.updateProjectionMatrix();
  }, { ...ICON_VIEW, zoom: ZOOM });
}

/**
 * Each sticker in view as its square on the canvas, `half` of a sticker's
 * place to each side (a sticker takes 0.49): U, F and R, row by row as seen,
 * wherever a top layer turned `turn` degrees has taken them.
 */
export function stickerSquares(page: Page, size: number, turn: number, half: number): Promise<[number, number][][]> {
  return page.evaluate(([size, turn, half]) => {
    const { scene, camera } = (window as any).__cube;
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const times = (m: number[], [x, y, z, w]: number[]) => [0, 1, 2, 3].map((r) => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12] * w);
    const back = (-turn * Math.PI) / 180;
    const squares: [number, number][][] = [];
    scene.traverse((n: any) => {
      if (!n.isMesh || !n.material?.color || n.material.side === 1) return;
      const p = n.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) if (p.getZ(i) < -0.4) return;
      const e: number[] = n.matrixWorld.elements;
      // Its place and face with the top layer turned back, in pieces.
      const home = (v: number[]) => (e[13] > 1 / 6 ? [v[0] * Math.cos(back) + v[2] * Math.sin(back), v[1], v[2] * Math.cos(back) - v[0] * Math.sin(back)] : v);
      const [x, y, z] = home([e[12], e[13], e[14]]).map((v) => Math.max(-1, Math.min(1, Math.round(v * 3))));
      const normal = home([e[8], e[9], e[10]]);
      const face = [normal[1], normal[2], normal[0]].findIndex((v) => v > 0.9 * Math.hypot(...normal));
      if (face < 0) return;
      const [row, column] = [[z + 1, x + 1], [1 - y, x + 1], [1 - y, 1 - z]][face];
      squares[face * 9 + row * 3 + column] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
        const c = times(camera.projectionMatrix.elements, times(camera.matrixWorldInverse.elements, times(e, [u * half, v * half, 0.009, 1])));
        return [((c[0] / c[3] + 1) * size) / 2, ((1 - c[1] / c[3]) * size) / 2];
      });
    });
    return squares;
  }, [size, turn, half] as const);
}

/** What to draw: the cube as the player has it, with no stickers, or with every sticker of one of the scene's colours. */
export type Shown = 'as it is' | 'body' | { colour: string };

/** Draws the player's scene, without floating stickers, on a square `size` pixels across (the cube about three quarters as high). `hiddenFaces` off leaves out the stickers of the faces turned away. */
export async function drawCube(page: Page, shown: Shown, size: number, { hiddenFaces = true }: { hiddenFaces?: boolean } = {}): Promise<Pixels> {
  const url = await page.evaluate(([shown, hiddenFaces, size]) => {
    const { renderer, scene, camera, paints } = (window as any).__cube;
    const body = (geometry: any) => {
      const p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) if (p.getZ(i) < -0.4) return true;
      return false;
    };
    const meshes: any[] = [];
    scene.updateMatrixWorld(true);
    scene.traverse((n: any) => { if (n.isMesh && n.material?.color) meshes.push(n); });
    const kept = meshes.map((n) => [n, n.visible, n.material] as const);
    const stickers = meshes.filter((n) => n.material.side !== 1 && !body(n.geometry));
    const hex = (m: any) => `#${[m.color.r, m.color.g, m.color.b].map((v: number) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
    for (const n of meshes) if (n.material.side === 1) n.visible = false;
    for (const n of stickers) {
      const e = n.matrixWorld.elements;
      const eye = camera.position;
      const facing = e[8] * (eye.x - e[12]) + e[9] * (eye.y - e[13]) + e[10] * (eye.z - e[14]) > 0;
      if (shown === 'body' || (!hiddenFaces && !facing)) n.visible = false;
    }
    if (typeof shown === 'object') {
      const paint = [...paints].find((m) => hex(m) === shown.colour);
      if (!paint) throw new Error(`no sticker of ${shown.colour} on the page's cube (${[...paints].map(hex).join(' ')})`);
      for (const n of stickers) n.material = paint;
    }
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const drawn = renderer.domElement.toDataURL('image/png');
    for (const [n, visible, material] of kept) { n.visible = visible; n.material = material; }
    if (renderer.getContext().isContextLost()) throw new Error('the WebGL context was lost');
    return drawn;
  }, [shown, hiddenFaces, size] as const);
  const image = decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  assert.equal(image.width, size);
  return image;
}

/** The part of `image` in the box, in whole pixels. */
export function crop(image: Pixels, box: { x: number; y: number; width: number; height: number }): Pixels {
  const data = new Uint8Array(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y + y) * image.width + box.x) * 4;
    data.set(image.data.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return { width: box.width, height: box.height, data };
}

/** The box round what is drawn, its place and sides in multiples of `step`. */
export function boundsOf(image: Pixels, step: number) {
  let [x0, y0, x1, y1] = [image.width, image.height, 0, 0];
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    if (image.data[(y * image.width + x) * 4 + 3] === 0) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
  }
  const lo = (v: number) => Math.floor(v / step) * step;
  const hi = (v: number) => Math.ceil(v / step) * step;
  return { x: lo(x0), y: lo(y0), width: hi(x1) - lo(x0), height: hi(y1) - lo(y0) };
}
