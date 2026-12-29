// What a browser check takes for granted, measured as it starts, so that a
// browser that cannot do it fails with that sentence and not as a fault of the
// app further on. Seen on a Mac (macOS 26) for hours at a time in Playwright's
// WebKit: presses land on nothing ("<html> intercepts pointer events"), while
// the page is drawn as ever. What brings it on is not known: the display being
// off or a busy machine does not do it by itself.
import type { Browser, Page } from 'playwright';

const FRAMES = 3;

/** Throws unless the browser draws frames and a press with the mouse lands where it is aimed, on an empty page. */
export async function expectWorkingBrowser(browser: Browser): Promise<void> {
  await expectFrames(browser);
  await expectPresses(browser);
}

async function expectFrames(browser: Browser): Promise<void> {
  const page = await browser.newPage();
  const drawn = await page.evaluate((wanted) => new Promise<number>((done) => {
    let frames = 0;
    const frame = () => { if (++frames === wanted) done(frames); else requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
    setTimeout(() => done(frames), 10_000);
  }), FRAMES);
  await page.close();
  if (drawn < FRAMES) throw new Error(`${browser.browserType().name()} draws no frames on this machine now (${drawn} in 10 s on an empty page): this says nothing about the app`);
}

async function expectPresses(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  await page.setContent('<body style="margin:0;height:2000px"><button style="position:absolute;left:600px;top:500px;width:100px;height:60px">Press</button>');
  await page.evaluate(() => {
    addEventListener('click', (e) => { document.title = `${(e.target as Element).tagName} at ${e.clientX},${e.clientY}`; }, true);
  });
  const found = await page.evaluate(() => document.elementsFromPoint(650, 530)[0]?.tagName ?? 'nothing');
  await page.mouse.click(650, 530);
  const landed = await page.title();
  await page.close();
  if (found !== 'BUTTON' || landed !== 'BUTTON at 650,530') {
    throw new Error(`${browser.browserType().name()} does not press where it is told to on this machine now (a button at 650,530 on an empty page: found ${found}, pressed ${landed || 'nothing'}): this says nothing about the app`);
  }
}

/** Until React has all that `selector` finds: a press is heard, and one on a link is a move of the app's. Before that a button does nothing and a link loads its page whole. */
export async function live(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((what) => {
    const parts = [...document.querySelectorAll(what)];
    return parts.length > 0 && parts.every((part) => Object.keys(part).some((key) => key.startsWith('__reactProps')));
  }, selector);
}

/**
 * Until the page has asked which build is out (lib/deploy-watch.ts) and read
 * that it is `id`, so that its next move goes by it. `again` brings it to ask,
 * over and over: it does not while an earlier answer is on its way. The page
 * has `noteBuildRead` as an init script.
 */
export async function learnsBuild(page: Page, id: string, again: () => Promise<unknown>): Promise<void> {
  for (const end = Date.now() + 20_000; await page.evaluate(() => (window as unknown as { __buildRead?: string }).__buildRead) !== id; await page.waitForTimeout(50)) {
    if (Date.now() > end) throw new Error(`the page never read that the build ${id} is out`);
    await again();
  }
}
export function noteBuildRead() {
  const send = window.fetch;
  window.fetch = async (...asked) => {
    const answer = await send.apply(window, asked);
    if (asked[0] !== '/api/build') return answer;
    const text = answer.text.bind(answer);
    answer.text = async () => {
      const id = await text();
      // Once the app has taken it.
      setTimeout(() => { (window as unknown as { __buildRead: string }).__buildRead = id.trim(); });
      return id;
    };
    return answer;
  };
}
