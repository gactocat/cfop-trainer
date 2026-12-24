// Shared by the study's scripts: a browser on the GPU, a page on a given
// plan, a move from the F2L list into a case and back, with the page's own
// timeline of it and the screencast's frames.
import { chromium, webkit } from 'playwright';

export const BASE = process.env.BASE ?? 'http://localhost:3107';
export const PLAN_KEY = 'cfop:study-f2l-morph';
export const SIZES = {
  phone: { viewport: { width: 382, height: 580 }, dpr: 3, scheme: 'light', locale: 'en-US' },
  ja: { viewport: { width: 390, height: 844 }, dpr: 3, scheme: 'dark', locale: 'ja-JP' },
  fold: { viewport: { width: 951, height: 669 }, dpr: 2, scheme: 'light', locale: 'en-US' },
  desk: { viewport: { width: 1440, height: 900 }, dpr: 1, scheme: 'light', locale: 'en-US' },
};

export async function launch(kind = 'gpu') {
  if (kind === 'webkit') return webkit.launch();
  return chromium.launch({ args: kind === 'software' ? [] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
}

/** In the page: what happened when, from the press on. */
function timeline() {
  const w = window;
  w.__log = [];
  w.__mark = (name) => w.__log.push([name, performance.now()]);
  addEventListener('click', () => w.__mark('press'), true);
  const start = document.startViewTransition;
  if (start) document.startViewTransition = function (...a) {
    w.__mark('vt-start');
    const t = start.apply(this, a);
    t.ready.then(() => w.__mark('vt-ready'), () => w.__mark('vt-dropped'));
    t.finished.then(() => w.__mark('vt-finished'), () => {});
    return t;
  };
  for (const proto of [self.WebGL2RenderingContext?.prototype, self.WebGLRenderingContext?.prototype]) {
    for (const name of ['drawArrays', 'drawElements']) {
      const draw = proto?.[name];
      if (draw) proto[name] = function (...a) { if (!w.__drawn) { w.__drawn = true; w.__mark('first-3d-draw'); } return draw.apply(this, a); };
    }
  }
  const tick = () => {
    const figure = document.querySelector('[data-ui="CaseDetail.cube"]');
    const player = figure?.querySelector('twisty-player');
    const flat = figure?.querySelector('[data-case-morph] svg');
    const state = !figure ? 'none' : `${flat ? 'svg' : '-'}${player ? '+3d' : ''}${player ? `@${(+getComputedStyle(player).opacity).toFixed(2)}` : ''}`;
    if (w.__state !== state) { w.__state = state; w.__mark(`figure ${state}`); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export async function open(browser, { size = 'phone', plan = 'now', path = '/f2l', throttle = 1, reduced = false, init, override = {} } = {}) {
  const s = { ...SIZES[size], ...override };
  const context = await browser.newContext({
    viewport: s.viewport, deviceScaleFactor: s.dpr, colorScheme: s.scheme, locale: s.locale,
    serviceWorkers: 'block', reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: size !== 'desk',
  });
  await context.addInitScript(([key, value]) => { try { localStorage.setItem(key, value); } catch {} }, [PLAN_KEY, plan]);
  await context.addInitScript(timeline);
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let cdp = null;
  if (browser.browserType().name() === 'chromium') {
    cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  }
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  return { context, page, cdp, errors };
}

/** The frames shown while `act` runs and for `ms` after, with their times (epoch ms). */
export async function record(page, cdp, act, ms = 1500, { quality = 92, scale } = {}) {
  const frames = [];
  const on = ({ data, metadata, sessionId }) => {
    frames.push({ data, at: metadata.timestamp * 1000 });
    void cdp.send('Page.screencastFrameAck', { sessionId });
  };
  cdp.on('Page.screencastFrame', on);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality, everyNthFrame: 1, ...scale });
  await page.waitForTimeout(250);
  await page.evaluate(() => { window.__log = []; window.__state = null; window.__drawn = false; });
  await act();
  await page.waitForTimeout(ms);
  await cdp.send('Page.stopScreencast');
  cdp.off('Page.screencastFrame', on);
  const log = await page.evaluate(() => window.__log.map(([n, t]) => [n, t + performance.timeOrigin]));
  const press = log.find(([n]) => n === 'press')?.[1] ?? frames[0]?.at;
  return {
    frames: frames.map((f) => ({ ...f, at: +(f.at - press).toFixed(1) })),
    log: log.map(([n, t]) => [n, +(t - press).toFixed(1)]),
  };
}
