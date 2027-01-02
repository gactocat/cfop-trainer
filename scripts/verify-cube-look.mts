// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install chromium webkit   # once
// node scripts/verify-cube-look.mts [base URL, default http://localhost:3000]
//
// Every 3D cube is in the app's look (lib/cube-look.ts), which reaches into
// cubing.js's three.js objects (cubing is pinned in package.json; run this
// after upgrading it). The renderer's name is stood in, so the check is the
// same on a machine with a GPU or without one:
// - on a GPU, a PLL case's cube after Play: the stickers raised (a flat top
//   and a rim, with normals), their meshes scaled across but not through
//   (forStickerScale relies on it), the pieces with flat faces and rounded
//   edges, their materials lit (the program `cube-look`, compiled without
//   an error), the floating hints flat and unlit, no shader compiled twice,
//   and the body repainted when the theme turns dark; an F2L case's cube has
//   its ignored stickers in the ignored grey, lit, and the picture shown
//   until it is drawn (lib/lit-cube.ts) in the same colours, in both themes;
//   and floating hints that come up in the second change of one frame in the
//   palette's colours, not cubing.js's own, which a cube at rest would keep;
// - on a software renderer (SwiftShader's name), the same cubes flat and
//   unlit, as the look called A2;
// - on PowerVR (its name), with the page load's even pick stood in, e or A2
//   as above, and no program of the other look (Chromium only).
// The picture before an F2L case's cube is lit where the cube will be: on a
// software renderer it is flat from the second page load on (cubesLit).
// In Chromium and in WebKit (the iOS app's engine) where it has WebGL.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type BrowserType, type Page } from 'playwright';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const RENDERERS = {
  gpu: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)',
  software: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)',
  'powervr-e': 'ANGLE (Imagination Technologies, PowerVR Rogue GE8320, OpenGL ES 3.2)',
  'powervr-A2': 'ANGLE (Imagination Technologies, PowerVR Rogue GE8320, OpenGL ES 3.2)',
} as const;
type Renderer = keyof typeof RENDERERS;
/** cube-look.ts's pick for PowerVR: a random byte under 128 is A2. */
const PICK: Partial<Record<Renderer, number>> = { 'powervr-e': 200, 'powervr-A2': 10 };
/** lib/cube-look.ts's sizes: a sticker's height off its piece, and the size cubing.js scales it to across. */
const STICKER_HEIGHT = 0.018;
const FACELET_SCALE = 0.9;

/** In the page before anything: the renderer's name stood in, and the renderer and its programs counted. */
function standIn([name, pick]: [string, number | null]) {
  const w = window as unknown as { __renderer?: unknown; __programsMade: number };
  w.__programsMade = 0;
  if (pick !== null) {
    // The one random byte cube-look.ts draws for PowerVR's look.
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (<T extends ArrayBufferView | null>(array: T): T => {
      if (array instanceof Uint8Array && array.length === 1) { array[0] = pick; return array; }
      return random(array as never) as T;
    }) as typeof crypto.getRandomValues;
  }
  for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    const get = proto.getParameter;
    // UNMASKED_RENDERER_WEBGL and RENDERER.
    proto.getParameter = function (this: WebGLRenderingContext, p: number) { return p === 0x9246 || p === 0x1f01 ? name : get.call(this, p); };
    const create = proto.createProgram;
    proto.createProgram = function (this: WebGLRenderingContext) { w.__programsMade++; return create.call(this); };
  }
  // The first picture shown in place of a case's 3D cube.
  const seen = window as unknown as { __picture?: string };
  new MutationObserver((_, observer) => {
    const svg = document.querySelector('[data-ui="CaseDetail.cube"] [data-case-morph] svg');
    if (svg) { seen.__picture = svg.outerHTML; observer.disconnect(); }
  }).observe(document, { childList: true, subtree: true });
  const devtools = new EventTarget();
  devtools.addEventListener('observe', (event) => {
    const detail = (event as CustomEvent).detail;
    if (detail?.isWebGLRenderer) w.__renderer = detail;
  });
  (window as unknown as { __THREE_DEVTOOLS__: EventTarget }).__THREE_DEVTOOLS__ = devtools;
}

interface CubeFacts {
  stickers: { count: number; maxZ: number; normals: boolean; scale: number[]; lit: boolean[] };
  hints: { count: number; maxZ: number; lit: boolean[] };
  bodies: { count: number; vertices: number; normals: boolean; lit: boolean[] };
  ignored: { lit: boolean[]; count: number };
  programs: { keys: string[]; made: number };
}

/** A mesh's points' lowest and highest z: a body spans its piece (-0.5 to 0.5), a sticker sits on it (0 up). */
function zRange(geometry: { getAttribute(name: string): { count: number; getZ(i: number): number } }) {
  const p = geometry.getAttribute('position');
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.getZ(i)); hi = Math.max(hi, p.getZ(i)); }
  return [+lo.toFixed(4), +hi.toFixed(4)];
}

/** What the page's first 3D cube is made of, once it has been drawn and has settled. */
async function cubeFacts(page: Page, ignoredHex: string): Promise<CubeFacts> {
  await page.waitForFunction(() => {
    const r = (window as unknown as { __renderer?: { info: { render: { frame: number } } } }).__renderer;
    return !!r && r.info.render.frame > 0 && !!document.querySelector('twisty-player');
  }, null, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  return page.evaluate(async ([ignoredHex, zRangeSource]) => {
    /* eslint-disable @typescript-eslint/no-explicit-any -- three.js objects reached through cubing.js */
    const zRange = new Function(`return ${zRangeSource}`)() as (geometry: any) => number[];
    const player = document.querySelector('twisty-player') as any;
    const root = await player.experimentalCurrentThreeJSPuzzleObject();
    const lit = (material: any) => material.customProgramCacheKey?.() === 'cube-look';
    const facts: any = {
      stickers: { count: 0, maxZ: 0, normals: true, scale: [], lit: [] },
      hints: { count: 0, maxZ: 0, lit: [] },
      bodies: { count: 0, vertices: 0, normals: true, lit: [] },
      ignored: { lit: [], count: 0 },
    };
    const seen = new Set();
    root.traverse((node: any) => {
      const { geometry, material } = node;
      if (!geometry || !material?.color || !material.visible) return;
      const [lo, hi] = zRange(geometry);
      const first = !seen.has(material);
      seen.add(material);
      if (material.side === 1) {
        facts.hints.count++;
        facts.hints.maxZ = Math.max(facts.hints.maxZ, hi);
        if (first) facts.hints.lit.push(lit(material));
      } else if (lo < -0.4) {
        facts.bodies.count++;
        facts.bodies.vertices = geometry.getAttribute('position').count;
        facts.bodies.normals &&= !!geometry.getAttribute('normal');
        if (first) facts.bodies.lit.push(lit(material));
      } else {
        facts.stickers.count++;
        facts.stickers.maxZ = Math.max(facts.stickers.maxZ, hi);
        facts.stickers.normals &&= !!geometry.getAttribute('normal');
        facts.stickers.scale = [node.scale.x, node.scale.y, node.scale.z].map((v: number) => Math.round(Number(v) * 1e4) / 1e4);
        if (first) facts.stickers.lit.push(lit(material));
        if (material.color.equals(material.color.clone().set(ignoredHex).convertLinearToSRGB())) {
          facts.ignored.count++;
          if (first) facts.ignored.lit.push(lit(material));
        }
      }
    });
    const w = window as any;
    facts.programs = { keys: w.__renderer.info.programs.map((p: any) => p.cacheKey), made: w.__programsMade };
    return facts;
  }, [ignoredHex, zRange.toString()] as const);
}

/** Whether every body is in `hex`, as cube-look.ts paints it (linear, as cubing.js's colours). */
const bodiesIn = (page: Page, hex: string) => page.evaluate(async ([hex, zRangeSource]) => {
  const zRange = new Function(`return ${zRangeSource}`)() as (geometry: any) => number[];
  const player = document.querySelector('twisty-player') as any;
  const root = await player.experimentalCurrentThreeJSPuzzleObject();
  const colours = new Set<string>();
  root.traverse((node: any) => {
    if (!node.geometry || !node.material?.color || node.material.side === 1 || zRange(node.geometry)[0] >= -0.4) return;
    const { color } = node.material;
    colours.add(color.clone().set(hex).convertLinearToSRGB().equals(color) ? 'match' : `#${color.getHexString()}`);
  });
  return [...colours].join(' ');
}, [hex, zRange.toString()] as const);

/**
 * How far the picture shown before a case's 3D cube is from the cube as
 * drawn (levels of 255): at the middle of its stickers the most, and over
 * the whole of it on average.
 */
async function pictureOff(page: Page): Promise<{ stickers: number; mean: number }> {
  const figure = page.locator('[data-ui="CaseDetail.cube"] [data-case-morph]');
  const cube = (await figure.screenshot()).toString('base64');
  const centres = await figure.evaluate((host) => {
    const over = document.createElement('div');
    over.id = 'picture-over';
    over.innerHTML = (window as unknown as { __picture: string }).__picture;
    const box = host.getBoundingClientRect();
    over.style.cssText = `position:fixed;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px`;
    document.body.append(over);
    (host as HTMLElement).style.opacity = '0';
    // The stickers are the filled shapes after the piece edges' stroke.
    const paths = [...over.querySelectorAll('path')];
    const from = paths.findIndex((path) => path.getAttribute('fill') === 'none') + 1;
    return paths.slice(from, from + 27).map((path) => {
      const { x, y, width, height } = path.getBoundingClientRect();
      return [Math.round(x + width / 2 - box.x), Math.round(y + height / 2 - box.y)];
    });
  });
  const picture = (await figure.screenshot()).toString('base64');
  const off = await page.evaluate(async ([a, b, centres]) => {
    const pixels = async (png: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const [one, two] = [await pixels(a), await pixels(b)];
    const at = (i: number) => Math.max(...[0, 1, 2].map((c) => Math.abs(one.data[i + c] - two.data[i + c])));
    let sum = 0;
    for (let i = 0; i < one.data.length; i += 4) sum += at(i);
    return { stickers: Math.max(...centres.map(([x, y]) => at((y * one.width + x) * 4))), mean: sum / (one.data.length / 4) };
  }, [cube, picture, centres] as const);
  await page.evaluate(() => {
    document.getElementById('picture-over')?.remove();
    document.querySelector<HTMLElement>('[data-ui="CaseDetail.cube"] [data-case-morph]')!.style.opacity = '';
  });
  return off;
}
/** Once there is one: React draws it, after the page has loaded. */
const pictureLit = async (page: Page) => (await page.waitForFunction(() => (window as unknown as { __picture?: string }).__picture)).evaluate((picture) => picture!.includes('data-lit'));

/**
 * Gives a hint a material of cubing.js's own red that no frame has had yet, as the second change
 * in one frame (cubing.js tells of the first alone), and says how it is in each frame drawn after.
 */
const hintOfSecondChange = (page: Page) => page.evaluate(async () => {
  type Color = { setHex(hex: number): Color; convertLinearToSRGB(): Color; set(color: string): Color; equals(color: Color): boolean; clone(): Color };
  type Material = { side: number; visible: boolean; transparent: boolean; opacity: number; color: Color; clone(): Material };
  type Node = { parent: Node | null; material?: Material; traverse(each: (node: Node) => void): void; onBeforeRender(...args: unknown[]): void };
  type Player = Element & { experimentalCurrentThreeJSPuzzleObject(): Promise<Node>; experimentalCurrentVantages(): Promise<Iterable<{ scheduleRender(): void }>> };
  const player = [...document.querySelectorAll('twisty-player')].find((each) => each.getBoundingClientRect().width > 40) as Player;
  const cube = await player.experimentalCurrentThreeJSPuzzleObject();
  let scene: Node = cube;
  while (scene.parent) scene = scene.parent;
  // three.js's BackSide: a hint.
  let hint: Node | null = null;
  cube.traverse((node) => { if (!hint && node.material?.side === 1 && node.material.visible) hint = node; });
  const fresh = hint!.material!.clone();
  fresh.opacity = 0.5;
  fresh.color.setHex(0xff0000).convertLinearToSRGB();
  const red = fresh.color.clone().set('#ee6262').convertLinearToSRGB();
  const drawn: string[] = [];
  const before = scene.onBeforeRender;
  scene.onBeforeRender = (...args) => {
    before(...args);
    if (hint!.material === fresh) drawn.push(`${fresh.color.equals(red) ? "the app's red" : "cubing.js's"}, ${fresh.opacity}`);
  };
  const frame = () => new Promise((resolve) => { requestAnimationFrame(resolve); });
  await frame();
  for (const vantage of await player.experimentalCurrentVantages()) vantage.scheduleRender();
  (cube as unknown as { scheduleRenderCallback(): void }).scheduleRenderCallback();
  for (let i = 0; i < 20; i++) await Promise.resolve();
  hint!.material = fresh;
  for (let i = 0; i < 3; i++) await frame();
  return [...new Set(drawn)];
});

async function open(browser: Browser, renderer: Renderer, path: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', serviceWorkers: 'block' });
  await context.addInitScript(standIn, [RENDERERS[renderer], PICK[renderer] ?? null] as [string, number | null]);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' && /THREE|WebGL|shader/i.test(message.text())) errors.push(message.text().slice(0, 300)); });
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  return { context, page, errors };
}

async function check(type: BrowserType, renderer: Renderer) {
  const browser = await type.launch();
  const where = `${type.name()} ${renderer}`;
  try {
    const probe = await browser.newPage();
    const webgl = await probe.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
    await probe.close();
    if (!webgl) {
      console.log(`  ${where}: no WebGL 2 in this browser here, skipped`);
      return 0;
    }
    const lit = renderer === 'gpu' || renderer === 'powervr-e';

    // A PLL case: Play turns its picture into a 3D cube with the hidden top rows' hints.
    const pll = await open(browser, renderer, '/pll/T');
    // By its own click: Playwright's WebKit finds the page's root over it.
    await pll.page.locator('a[data-ui="CaseDetail.practice"]').waitFor();
    await pll.page.locator('[data-ui="AlgorithmRow.play"]').first().evaluate((play) => (play as HTMLElement).click());
    const t = await cubeFacts(pll.page, '#babac1');
    assert.deepEqual(pll.errors, [], `${where} /pll/T: errors`);
    assert.ok(t.stickers.count >= 54, `${where}: stickers ${t.stickers.count}`);
    assert.deepEqual(t.stickers.scale, [FACELET_SCALE, FACELET_SCALE, 1], `${where}: a sticker is scaled across, not through (${t.stickers.scale})`);
    assert.ok(t.hints.count >= 6, `${where}: the hidden top rows' hints (${t.hints.count})`);
    assert.equal(t.hints.maxZ, 0, `${where}: the hints are flat`);
    assert.ok(t.bodies.count >= 26, `${where}: bodies ${t.bodies.count}`);
    if (lit) {
      assert.equal(t.stickers.maxZ, STICKER_HEIGHT, `${where}: the stickers are raised`);
      assert.ok(t.stickers.normals && t.bodies.normals, `${where}: the stickers and bodies have normals`);
      assert.ok(t.bodies.vertices < 1000, `${where}: the pieces have flat faces (${t.bodies.vertices} points, A2's grid has 2304)`);
      assert.ok([...t.stickers.lit, ...t.bodies.lit].every(Boolean), `${where}: the stickers and bodies lit ${JSON.stringify(t)}`);
      assert.ok(t.hints.lit.every((on) => !on), `${where}: the hints unlit`);
      assert.ok(t.programs.keys.some((key) => key.includes('cube-look')), `${where}: the lit program compiled`);
    } else {
      assert.equal(t.stickers.maxZ, 0, `${where}: the stickers are flat`);
      assert.equal(t.bodies.vertices, 2304, `${where}: A2's pieces`);
      assert.ok(!t.bodies.normals, `${where}: the unlit bodies need no normals`);
      assert.ok([...t.stickers.lit, ...t.hints.lit, ...t.bodies.lit].every((on) => !on), `${where}: nothing lit ${JSON.stringify(t)}`);
      assert.ok(!t.programs.keys.some((key) => key.includes('cube-look')), `${where}: no lit program`);
    }
    // Each program made once: a cube drawn before it was styled would compile cubing.js's own shaders first.
    assert.equal(t.programs.made, t.programs.keys.length, `${where}: programs made ${t.programs.made}, in use ${t.programs.keys.length}`);
    assert.deepEqual(await hintOfSecondChange(pll.page), ["the app's red, 0.8"], `${where}: a hint that came up in a frame's second change`);
    // The theme: the body repainted.
    assert.equal(await bodiesIn(pll.page, '#71717b'), 'match', `${where}: the body in the light theme's zinc`);
    await pll.page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await pll.page.waitForTimeout(300);
    assert.equal(await bodiesIn(pll.page, '#3f3f46'), 'match', `${where}: the body in the dark theme's zinc`);
    await pll.context.close();

    // An F2L case: its 3D cube made on the page, the last layer ignored.
    const f2l = await open(browser, renderer, '/f2l/F2L-5');
    const f = await cubeFacts(f2l.page, '#babac1');
    assert.deepEqual(f2l.errors, [], `${where} /f2l/F2L-5: errors`);
    assert.ok(f.ignored.count >= 9, `${where}: the ignored stickers in the ignored grey (${f.ignored.count})`);
    assert.ok(f.ignored.lit.every((on) => on === lit), `${where}: the ignored stickers ${lit ? 'lit' : 'unlit'}`);
    assert.equal(f.stickers.maxZ, lit ? STICKER_HEIGHT : 0, `${where}: F2L stickers`);
    // The picture before it: in the cube's colours.
    if (lit) for (const theme of ['light', 'dark']) {
      await f2l.page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
      await f2l.page.waitForTimeout(500);
      const off = await pictureOff(f2l.page);
      console.log(`  ${where}: ${theme}, the picture before the cube off by ${off.stickers} at a sticker's middle at most, ${off.mean.toFixed(1)} on average`);
      assert.ok(off.stickers <= 10 && off.mean <= 5, `${where}: ${theme}, the picture before the cube is not in its colours`);
    }
    // On the next page load it is lit only where the cube is.
    assert.equal(await f2l.page.evaluate(() => localStorage.getItem('cfop:cube-unlit:v1')), renderer === 'gpu' ? null : renderer === 'software' ? 'flat' : 'powervr', `${where}: what the device keeps`);
    await f2l.page.reload({ waitUntil: 'networkidle' });
    assert.equal(await pictureLit(f2l.page), lit, `${where}: the picture before the next page load's cube ${lit ? 'lit' : 'flat'}`);
    await f2l.context.close();
    console.log(`  ${where}: ${lit ? 'lit, raised stickers, crisp pieces, flat unlit hints' : 'A2, flat and unlit'}; ${t.programs.made} programs on the PLL cube`);
    programsBy[where] = t.programs.keys.toSorted().join(' ');
    return 1;
  } finally {
    await browser.close();
  }
}

// The PLL cube's programs by browser and renderer: PowerVR's e and A2 make what a GPU's e and a software renderer's A2 do.
const programsBy: Record<string, string> = {};
let checked = 0;
for (const type of [chromium, webkit]) for (const renderer of ['gpu', 'software'] as const) checked += await check(type, renderer);
for (const renderer of ['powervr-e', 'powervr-A2'] as const) checked += await check(chromium, renderer);
for (const [arm, as] of [['powervr-e', 'gpu'], ['powervr-A2', 'software']]) {
  if (programsBy[`chromium ${arm}`] && programsBy[`chromium ${as}`]) assert.equal(programsBy[`chromium ${arm}`], programsBy[`chromium ${as}`], `chromium ${arm}: the programs of ${as} and no other`);
}
assert.ok(checked >= 2, 'checked in at least one browser');
console.log(`cube look: ${checked} checks passed`);
