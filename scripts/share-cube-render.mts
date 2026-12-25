// The app's own 3D cube drawn large with WebGL, for the share image's
// pieces (make-share-cube.mts) and their check (verify-share-cube.mts):
// an F2L case's page of a running app, its player's own scene, materials
// and camera, drawn square on a clear ground at the size asked for.
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright';
import { decodePng, type Pixels } from '@/lib/share-image/png';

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

/** The page's cube set to a state, as an algorithm from solved (white top, green front) and which pieces are grey. */
export async function setCube(page: Page, alg: string, mask: object) {
  await page.evaluate(async ([alg, mask]) => {
    const { player } = (window as any).__cube;
    player.setAttribute('alg', '');
    player.setAttribute('experimental-setup-alg', alg);
    player.experimentalStickeringMaskOrbits = mask;
    await player.experimentalCurrentThreeJSPuzzleObject();
    await new Promise((resolve) => setTimeout(resolve, 250));
  }, [alg, mask] as const);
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
