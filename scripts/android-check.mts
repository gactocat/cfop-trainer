// Run with Node 24 and an emulator running, on the trial branch only:
// node scripts/android-check.mts <the trial's apk> <the same app as a later version> <folder for the pictures>
//
// Goes through the trial app as a finger would (adb's touches and the system's
// own buttons) and checks what only Android does (docs/android.md): back in
// every state, the bars' icons after a change of theme, the page for an old
// WebView, what is kept over a restart and an update of the app, a permission
// refused and allowed. A picture of the whole screen beside each part, what
// was seen in notes.txt. Fails at the end when any check did.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const [APK, LATER, OUT] = process.argv.slice(2);
const APP = 'com.gactocat.cfoptrainer';
mkdirSync(OUT, { recursive: true });

const adb = (...args: string[]) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64e6, timeout: 120_000 });
const shell = (command: string) => { try { return adb('shell', command).trim(); } catch (error) { return `failed: ${String(error).slice(0, 200)}`; } };
const started = Date.now();
const note = (what: string, value: unknown = '') => {
  const line = `[${((Date.now() - started) / 1000).toFixed(1)}] ${what}${value === '' ? '' : `: ${typeof value === 'string' ? value : JSON.stringify(value)}`}`;
  console.log(line);
  appendFileSync(`${OUT}/notes.txt`, `${line}\n`);
};
let passed = 0;
const failed: string[] = [];
function check(what: string, ok: unknown, seen: unknown = '') {
  if (ok) passed += 1;
  else failed.push(what);
  note(`${ok ? 'ok  ' : 'FAIL'} ${what}`, seen);
}
/** A part of the run: what goes wrong in it does not keep the next ones from running. */
async function part(name: string, run: () => Promise<void>) {
  note(`-- ${name}`);
  try { await run(); } catch (error) { check(`${name}: went through`, false, String(error).slice(0, 300)); shot('went-wrong'); }
}
let count = 0;
const shot = (name: string) => {
  writeFileSync(`${OUT}/${String(++count).padStart(2, '0')}-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6, timeout: 60_000 }));
};
const api = Number(shell('getprop ro.build.version.sdk'));

// --- The page, through the WebView's own debugging port (any version has Runtime.evaluate)
let socket: WebSocket | null = null;
let id = 0;
const waiting = new Map<number, (value: { result?: { result?: { value?: unknown }; exceptionDetails?: unknown } }) => void>();
async function attach() {
  socket?.close();
  socket = null;
  for (let tries = 0; tries < 40; tries++, await sleep(500)) {
    try {
      const pid = shell(`pidof ${APP}`);
      if (!/^\d+$/.test(pid)) continue;
      adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
      const pages = await (await fetch('http://127.0.0.1:9333/json', { signal: AbortSignal.timeout(3000) })).json() as { type: string; webSocketDebuggerUrl: string }[];
      const page = pages.find((p) => p.type === 'page');
      if (!page) continue;
      const next = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((ready, failed) => { next.onopen = ready; next.onerror = failed; });
      next.onmessage = ({ data }) => {
        const message = JSON.parse(String(data));
        if (message.id) { waiting.get(message.id)?.(message); waiting.delete(message.id); }
        else if (message.method === 'Runtime.exceptionThrown') note('page error', String(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text).slice(0, 300));
        else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') note('console error', JSON.stringify(message.params.args.map((a: { value?: unknown; description?: string }) => a.value ?? a.description)).slice(0, 300));
      };
      socket = next;
      next.send(JSON.stringify({ id: ++id, method: 'Runtime.enable' }));
      return;
    } catch { /* not there yet */ }
  }
  note('the page cannot be reached');
}
async function evaluate<T>(code: string): Promise<T | undefined> {
  if (!socket || socket.readyState !== WebSocket.OPEN) return undefined;
  const mine = ++id;
  const answer = new Promise<Awaited<Parameters<Parameters<typeof waiting.set>[1]>[0]>>((resolve) => { waiting.set(mine, resolve); });
  socket.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression: code, returnByValue: true, awaitPromise: true } }));
  const message = await Promise.race([answer, sleep(8000).then(() => null)]);
  if (!message) return undefined;
  if (message.result?.exceptionDetails) note('evaluate failed', JSON.stringify(message.result.exceptionDetails).slice(0, 200));
  return message.result?.result?.value as T;
}
async function until(code: string, ms = 15_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await evaluate(`!!(${code})`)) return true;
  note('did not come', code.slice(0, 160));
  return false;
}

// --- Touches, at a page's place turned into the screen's
type Place = [number, number];
let view = { left: 0, top: 0 };
/** Where the WebView stands on the screen: older ones are kept clear of the system's bars. */
function findView() {
  shell('uiautomator dump /sdcard/view.xml');
  const box = shell('cat /sdcard/view.xml').match(/class="android\.webkit\.WebView"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (box) view = { left: Number(box[1]), top: Number(box[2]) };
  note('the WebView on the screen', box ? box.slice(1).join(',') : 'not found');
}
async function place(selector: string): Promise<Place | null> {
  const at = await evaluate<Place | null>(`(() => {
    const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.getClientRects().length);
    const element = all[0]; if (!element) return null;
    const seen = element.getBoundingClientRect();
    if (seen.top < 60 || seen.bottom > innerHeight - 40) element.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = element.getBoundingClientRect();
    return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio];
  })()`);
  return at ? [Math.round(at[0] + view.left), Math.round(at[1] + view.top)] : null;
}
async function tap(selector: string): Promise<boolean> {
  const at = await place(selector);
  if (!at) { note('nothing to tap', selector); return false; }
  shell(`input tap ${at[0]} ${at[1]}`);
  return true;
}
const path = async () => (await evaluate<string>('location.pathname')) ?? 'no page';

// --- The system around the page
/** The app in front: its package. */
const front = () => shell('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[^\n]*? ([\w.]+)\/[\w.$]+/)?.[1] ?? 'unknown';
const press = async (wait = 1300) => { shell('input keyevent KEYCODE_BACK'); await sleep(wait); };
/** The app left by back: not in front, and not ended either. */
const isLeft = () => front() !== APP && /^\d+$/.test(shell(`pidof ${APP}`));
const logcat = () => shell('logcat -d -s cfop:*');
async function open(what: string, extras = '') {
  note(what, shell(`am start -W -n ${APP}/.MainActivity ${extras}`).match(/TotalTime: \d+/)?.[0] ?? 'no time');
  await attach();
}
const stop = () => shell(`am force-stop ${APP}`);
/** Drawn, and React has it. */
const TOP = `location.pathname === '/' && document.querySelector('a[href="/pll/"], a[href="/pll"]')`;
const restart = async (what: string, extras = '') => { stop(); await open(what, extras); await until(`document.querySelector('main')?.innerText.trim()`, 25_000); await sleep(1500); };

interface Button { text: string; id: string; at: Place }
/** What the system's own screens show, for the pages know nothing of them. */
function screen(): { text: string; buttons: Button[] } {
  shell('uiautomator dump /sdcard/view.xml');
  const nodes = shell('cat /sdcard/view.xml').match(/<node [^>]*>/g) ?? [];
  const of = (node: string, name: string) => (node.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? '').replace(/&#10;/g, '\n').replace(/&amp;/g, '&');
  return {
    text: nodes.map((node) => of(node, 'text')).filter(Boolean).join('\n'),
    buttons: nodes.filter((node) => of(node, 'clickable') === 'true').map((node) => {
      const [left, top, right, bottom] = (of(node, 'bounds').match(/\d+/g) ?? []).map(Number);
      return { text: of(node, 'text'), id: of(node, 'resource-id').split('/').at(-1) ?? '', at: [Math.round((left + right) / 2), Math.round((top + bottom) / 2)] };
    }),
  };
}
async function answer(ids: RegExp): Promise<string | null> {
  for (let tries = 0; tries < 8; tries++, await sleep(700)) {
    const button = screen().buttons.find(({ id: name }) => ids.test(name));
    if (!button) continue;
    shell(`input tap ${button.at[0]} ${button.at[1]}`);
    await sleep(1500);
    return button.text;
  }
  return null;
}
const ALLOW = /^permission_allow_(foreground_only_)?button$/;
const DENY = /^permission_deny(_and_dont_ask_again)?_button$/;
const asked = () => /permissioncontroller|packageinstaller/.test(front());

/** The lightness (0 to 255) of the screen's points between two heights, from the picture itself, every `step`th. */
function lightness(from: number, to: number, step = 1): number[] {
  const raw = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 128e6, timeout: 60_000 });
  const width = raw.readUInt32LE(0);
  const height = raw.readUInt32LE(4);
  const start = raw.length - width * height * 4;
  const lights: number[] = [];
  for (let y = Math.round(from); y < Math.min(height, to); y += step) {
    for (let x = 0; x < width; x += step) {
      const at = start + (y * width + x) * 4;
      lights.push(Math.round(0.299 * raw[at] + 0.587 * raw[at + 1] + 0.114 * raw[at + 2]));
    }
  }
  return lights;
}
/** Waits until something is to be seen on the screen, not only in the page; how long it took, or null. */
async function seen(ms = 20_000): Promise<number | null> {
  const from = Date.now();
  while (Date.now() - from < ms) {
    const lights = lightness(200, 1000, 4);
    const ground = lights[0];
    if (lights.filter((light) => Math.abs(light - ground) > 60).length > lights.length / 200) return Date.now() - from;
    await sleep(300);
  }
  return null;
}

/**
 * The status bar as it is on the screen, from the picture itself: how light its
 * ground is (0 to 255), and whether the icons on it are lighter or darker.
 */
function statusBar(): { ground: number; icons: 'light' | 'dark' | 'none' } {
  const density = Number(shell('wm density').match(/\d+/g)?.at(-1) ?? 320) / 160;
  const lights = lightness(4 * density, 22 * density);
  const counts = new Map<number, number>();
  for (const light of lights) counts.set(light, (counts.get(light) ?? 0) + 1);
  const ground = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const lighter = lights.filter((light) => light > ground + 90).length;
  const darker = lights.filter((light) => light < ground - 90).length;
  return { ground, icons: Math.max(lighter, darker) < 20 ? 'none' : lighter > darker ? 'light' : 'dark' };
}
function checkBars(what: string, dark: boolean) {
  const right = ({ ground, icons }: ReturnType<typeof statusBar>) => (dark ? ground < 80 && icons === 'light' : ground > 180 && icons === 'dark');
  const seen = statusBar();
  check(`the bar's icons, ${what}`, right(seen), seen);
  if (right(seen)) return;
  // What was there instead, and for how long: it stays failed.
  shot('bar-wrong');
  const focus = () => shell('dumpsys window | grep -E "mCurrentFocus|mFocusedApp|mTopFullscreen|isSleeping|mAwake"').replace(/\s+/g, ' ');
  for (let tries = 0; tries < 6; tries++) {
    const now = statusBar();
    note('  then', [now, focus()]);
    if (right(now)) break;
  }
  shot('bar-later');
}

function finish(): never {
  note('memory', shell(`dumpsys meminfo ${APP}`).match(/TOTAL(?: PSS)?:?\s+\d+/)?.[0] ?? 'unknown');
  const crashes = shell('logcat -d -b crash');
  check('no crash of the app', !crashes.includes(APP), crashes.slice(0, 1500));
  note(`${passed} checks passed, ${failed.length} failed`);
  for (const what of failed) note(`  ${what}`);
  socket?.close();
  process.exit(failed.length > 0 ? 1 : 0);
}

// --- The checks
// As root: Android 10 lets nobody else change its dark theme from here.
if (api < 30) { try { adb('root'); } catch { /* it is already */ } await sleep(2000); adb('wait-for-device'); }
shell('settings put system screen_off_timeout 1800000');
shell('settings put secure immersive_mode_confirmations confirmed');
shell('cmd uimode night no');
note('install', adb('install', '-r', APK).trim());
const webView = shell('dumpsys webviewupdate').match(/Current WebView package[^\n]*/)?.[0] ?? 'unknown';
const webViewVersion = Number(webView.match(/, (\d+)\./)?.[1] ?? 0);
note('Android', `${shell('getprop ro.build.version.release')} (API ${api}), ${shell('wm size')}, ${shell('wm density')}`);
note('WebView', webView);

if (webViewVersion < 116) {
  const look = async (what: string, title: string, words: RegExp) => {
    note(what, shell(`am start -W -n ${APP}/.MainActivity`).match(/TotalTime: \d+/)?.[0] ?? 'no time');
    await sleep(2500);
    shot(`old-webview-${what}`);
    const { text, buttons } = screen();
    check(`an old WebView (${what}): the page says so`, text.includes(title) && text.includes('116') && text.includes(`${webViewVersion}.`), text);
    check(`an old WebView (${what}): its button`, buttons.some((button) => words.test(button.text)), buttons.map((button) => button.text));
    return buttons.find((button) => words.test(button.text));
  };
  await part('an old WebView', async () => {
    const button = await look('English', 'Update Android System WebView', /Open Google Play/);
    checkBars('on the page for an old WebView', false);
    if (button) shell(`input tap ${button.at[0]} ${button.at[1]}`);
    await sleep(2000);
    check('its button asks for the WebView in the store', /store page: .*com\.(google\.)?android\.webview/.test(logcat()) || /nothing here opens .*webview/.test(logcat()), logcat().split('\n').at(-1));
    shell(`am start -n ${APP}/.MainActivity`); await sleep(1000);
    await press();
    check('back leaves it', front() !== APP, front());
    shell('cmd uimode night yes'); stop();
    await look('dark', 'Update Android System WebView', /Open Google Play/);
    checkBars('on the page for an old WebView, dark', true);
    shell('cmd uimode night no');
    // Android 10 has no language of an app's own: the device's.
    shell('setprop persist.sys.locale ja-JP; setprop sys.boot_completed 0; stop; sleep 1; start');
    for (let i = 0; i < 90 && shell('getprop sys.boot_completed') !== '1'; i++) await sleep(1000);
    await sleep(6000);
    shell('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard');
    await look('Japanese', 'Android System WebView', /Google Play を開く|Google Play/);
  });
  finish();
}

// Android 17 puts a tip of its own over the first app opened on a tablet, and at
// times the whole screen is black for up to 3 s with it: over the system's own
// settings as over this app (4 of 9 times and 1 of 9). So the settings have it here.
const widthDp = Number(shell('wm size').match(/\d+/)?.[0]) / (Number(shell('wm density').match(/\d+/g)?.at(-1)) / 160);
if (api >= 36 && widthDp >= 600) {
  shell('am start -W -n com.android.settings/.Settings');
  const from = Date.now();
  let black = 0;
  for (let calm = Date.now(); Date.now() - calm < 12_000 && Date.now() - from < 60_000;) {
    if (lightness(0, 1600, 16).some((light) => light > 8)) continue;
    black += 1; calm = Date.now();
  }
  note('the system\'s first tip, over its settings', `${Date.now() - from} ms, black in ${black} pictures`);
  shot('system-tip');
  shell('am force-stop com.android.settings; input keyevent KEYCODE_HOME'); await sleep(1500);
}

await part('the start', async () => {
  await open('first start');
  check('the top page is drawn', await until(TOP, 25_000));
  check('and is seen', (await seen()) !== null);
  await sleep(1500);
  note('the page', await evaluate(`(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(probe);
    const insets = getComputedStyle(probe).padding; probe.remove();
    return { agent: navigator.userAgent, size: [innerWidth, innerHeight], dpr: devicePixelRatio, insets, lang: navigator.language };
  })()`) ?? 'nothing');
  findView();
  shot('top');
  checkBars('light', false);
});

/** Goes to a page as the app does, by its link. */
async function follow(href: string, there: string) {
  for (let tries = 0; tries < 3; tries++) {
    await tap(`a[href="${href}/"], a[href="${href}"]`);
    if (await until(there, 8000)) { await sleep(900); return true; }
  }
  return false;
}
async function toTop() {
  if (front() !== APP) await open('in front again');
  for (let i = 0; i < 8 && !(await evaluate(`!!(${TOP})`)); i++) await press();
  await until(TOP);
  await sleep(500);
}
const LIST = `document.querySelector('[data-ui="PllGrid"] a')`;
const CASE = `document.querySelector('[data-ui="AlgorithmRow.play"]')`;
const isShown = (selector: string) => evaluate<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`);

await part('back through menus and pages', async () => {
  check('the PLL list opens', await follow('/pll', LIST));
  shot('pll-list');
  await tap('[data-ui="ShowLabelMenu.button"]'); await sleep(700);
  const menu = () => evaluate<string>(`document.querySelector('[data-ui="ShowLabelMenu.button"]')?.getAttribute('aria-expanded')`);
  check('the list\'s menu is open', await menu() === 'true', await menu());
  shot('menu-open');
  await press();
  check('back closes the menu, and only it', await menu() === 'false' && await path() === '/pll/', [await menu(), await path()]);
  await tap('[data-ui="InfoTip"] button'); await sleep(700);
  check('an (i) is open', await isShown('[data-ui="InfoTip.bubble"]'));
  await press();
  check('back closes the (i), and only it', !await isShown('[data-ui="InfoTip.bubble"]') && await path() === '/pll/', await path());

  await tap('[data-ui="PllGrid"] a'); await until(CASE); await sleep(900);
  const at = await path();
  await tap('[data-ui="AlgorithmRow.play"]');
  check('a case\'s 3D cube plays', await until(`document.querySelector('[data-ui="CaseDetail"] twisty-player')`));
  await evaluate('scrollTo(0, 0)'); await sleep(2500);
  shot('case-3d');
  await press();
  check('back from a case: its list', await path() === '/pll/', `${at} -> ${await path()}`);
  await press();
  check('back from the list: the top page', await path() === '/', await path());
  await press();
  check('back on the top page leaves the app', isLeft(), front());
  await open('again');
  check('it is as it was left', await evaluate(`!!(${TOP})`), await path());

  // By a finger from the edge of the screen, as most phones have it now.
  if (api >= 30) {
    const mode = shell('settings get secure navigation_mode');
    shell('cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.gestural');
    await sleep(3000);
    await follow('/pll', LIST);
    const [width, height] = (shell('wm size').match(/\d+/g) ?? []).map(Number);
    const swipe = async () => { shell(`input swipe 2 ${Math.round(height / 2)} ${Math.round(width * 0.45)} ${Math.round(height / 2)} 220`); await sleep(1500); };
    note('the system\'s gestures', [mode, shell('settings get secure navigation_mode')]);
    await swipe();
    check('the back gesture: the page before', await path() === '/', await path());
    await swipe();
    check('the back gesture on the top page leaves the app', isLeft(), front());
    shell('cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton');
    await sleep(3000);
    await open('again');
  }
});

const SCRAMBLED = `(document.querySelector('[data-ui="ScrambleMoves"]')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5`;
const digits = () => evaluate<string>(`document.querySelector('[data-ui="TimerDigits"]')?.textContent`);
const inFocus = () => evaluate<boolean>(`document.documentElement.hasAttribute('data-timer-focus')`);
const SOLVE = '/solve/cfop/';
/** A finger held on the cube; `during` is done while it is down. */
async function hold(name: string, during?: () => Promise<void>) {
  const cube = await place('[data-ui="VirtualCube"]');
  if (!cube) throw new Error(`no cube to hold (${name})`);
  if (api >= 30) shell(`input motionevent DOWN ${cube[0]} ${cube[1]}`);
  const swipe = api >= 30 ? null : spawn('adb', ['shell', `input swipe ${cube[0]} ${cube[1]} ${cube[0]} ${cube[1]} 4000`], { stdio: 'ignore' });
  await sleep(1100);
  shot(name);
  await during?.();
  if (swipe) await new Promise((done) => { swipe.on('exit', done); if (swipe.exitCode !== null) done(null); });
  else shell(`input motionevent UP ${cube[0]} ${cube[1]}`);
  await sleep(700);
}

await part('back while a solve is timed', async () => {
  await toTop();
  check('Full Solve opens, scrambled', await follow('/solve/cfop', SCRAMBLED));
  await until(`document.querySelector('[data-ui="VirtualCube"] twisty-player')`); await sleep(1500);
  shot('timer');
  await hold('held-to-start', async () => {
    await press(400);
    check('back while a finger holds: nothing', await path() === SOLVE, await path());
  });
  note('after the first hold', [await digits(), await inFocus()]);
  await press();
  check('back in the inspection: nothing', await path() === SOLVE && await inFocus(), [await path(), await inFocus()]);
  await hold('held-in-inspection', async () => {
    await press(400);
    check('back while a finger holds in the inspection: nothing', await path() === SOLVE, await path());
  });
  const first = await digits();
  check('the timer runs', await inFocus() && /\d\.\d/.test(first ?? ''), first);
  await press(); await press();
  const later = await digits();
  shot('timer-running');
  check('back while the timer runs: nothing, and it runs on', await path() === SOLVE && await inFocus() && parseFloat(later ?? '') > parseFloat(first ?? ''), [first, later]);
  shell(`input tap ${view.left + 300} ${view.top + 500}`); await sleep(1500);
  shot('result');
  check('a touch stops it', !await inFocus() && await isShown('[data-ui="SolveResult.tryAgain"]'), await inFocus());
  await press();
  check('back from the result: the page before', await path() === '/', await path());
});

const RECORDS = '/solve/cfop/records';
const records = () => evaluate<number>(`document.querySelectorAll('[data-ui="SolveRow"]').length`);
async function toRecords() {
  await toTop();
  await follow('/solve/cfop', SCRAMBLED);
  await follow(RECORDS, `document.querySelector('[data-ui="SolveRecords"]')`);
  await until(`document.querySelector('[data-ui="SolveRow"]')`, 8000);
}
const theme = () => evaluate<string>('document.documentElement.dataset.theme');
const CHOICE = '[data-ui="SettingRow"] [role="radiogroup"]:has(> [role="radio"]:nth-child(3):last-child)';
/** 1 the system's, 2 light, 3 dark: the settings' theme, found by its three icons. */
async function chooseTheme(nth: 1 | 2 | 3) {
  const mark = await evaluate(`(() => {
    const it = [...document.querySelectorAll(${JSON.stringify(CHOICE)})].find((group) => [...group.children].every((option) => option.querySelector('svg') && !option.textContent.trim()));
    it?.children[${nth - 1}].setAttribute('data-check', 'theme${nth}');
    return !!it;
  })()`);
  if (!mark) throw new Error('the theme\'s choice is not found');
  await tap(`[data-check="theme${nth}"]`); await sleep(1500);
}

await part('the bars and the theme', async () => {
  await toTop();
  await chooseTheme(3);
  check('dark, chosen in the app', await theme() === 'dark', await theme());
  shot('theme-dark-in-light');
  checkBars('dark in the app, the system light', true);
  await restart('restarted in the dark');
  check('dark is kept over a restart', await theme() === 'dark', await theme());
  checkBars('dark in the app after a restart', true);
  shell('cmd uimode night yes'); await sleep(1500);
  await chooseTheme(2);
  shot('theme-light-in-dark');
  checkBars('light in the app, the system dark', false);
  await chooseTheme(1);
  checkBars('as the system, dark', true);
  shell('cmd uimode night no'); await sleep(2000);
  check('the page follows the system', await theme() === 'light', await theme());
  checkBars('as the system, light again', false);
});

const status = () => evaluate<string>(`document.querySelector('dialog[open] [data-ui="SmartCubePanel"] [aria-live]')?.textContent`);
/** Find cubes: the last button of the cube's own row, but those in its text. */
async function findCubes() {
  await evaluate(`(() => {
    document.querySelectorAll('[data-check="find"]').forEach((button) => button.removeAttribute('data-check'));
    const row = document.querySelector('dialog[open] [data-ui="SmartCubePanel"] [data-ui="SettingRow"]');
    [...row.querySelectorAll('button')].filter((button) => !button.closest('[aria-live]')).at(-1)?.setAttribute('data-check', 'find');
  })()`);
  await tap('dialog[open] [data-check="find"]');
  await sleep(1800);
}
async function cubeDialog() {
  if (await isShown('dialog[open] [data-ui="SmartCubePanel"]')) return;
  await toTop();
  await follow('/solve/cfop', SCRAMBLED);
  await tap('[data-ui="CubeConnection"]');
  await until(`document.querySelector('dialog[open] [data-ui="SmartCubePanel"]')`);
  await sleep(1500);
}
const granted = () => shell(`dumpsys package ${APP}`).match(/android\.permission\.(?:BLUETOOTH_\w+|ACCESS_\w+_LOCATION): granted=\w+/g)?.join(' ') ?? 'none';

await part('a cube, and the permissions', async () => {
  await toTop();
  await follow('/solve/cfop', SCRAMBLED);
  check('nothing is asked before a press', !asked() && !/CONNECT: granted=true/.test(granted()), front());
  // The button that opens the dialog looks for cubes at once.
  await cubeDialog();
  if (api >= 31) {
    shot('nearby-asked');
    const question = screen().text;
    check('the system asks for nearby devices', asked() && !/location/i.test(question), question.slice(0, 200));
    note('refused', await answer(DENY));
    shot('nearby-refused');
    check('refused: the dialog says so', /not allowed to find nearby devices/.test(await status() ?? ''), await status());
    await tap('dialog[open] [data-ui="SmartCubePanel"] [aria-live] button'); await sleep(2500);
    shot('nearby-settings');
    check('its button opens the settings', /settings/.test(front()), front());
    await press();
    check('back from the settings: the dialog', front() === APP && await isShown('dialog[open] [data-ui="SmartCubePanel"]'), front());
    await findCubes();
    note('allowed', [asked(), await answer(ALLOW)]);
    check('allowed now', /BLUETOOTH_SCAN: granted=true/.test(granted()), granted());
    check('no location is asked for or held', !/LOCATION: granted=true/.test(granted()), granted());
    await sleep(1500);
    shot('cube-search');
    note('the dialog says', await status());
    check('no word of a refusal any more', !/not allowed/.test(await status() ?? ''), await status());
  } else {
    shot('no-bluetooth');
    check('a device without Bluetooth is told so, with no question', !asked() && /has no Bluetooth/.test(await status() ?? ''), await status());
    // As if it had Bluetooth, to see the questions of Android 10 and 11.
    await restart('with Bluetooth, it says', '--es CFOPBluetooth there');
    await cubeDialog();
    shot('location-explained');
    check('the location is explained before the system asks', !asked() && /location permission/.test(await status() ?? '') && await isShown('[data-ui="SmartCubePanel.continue"]'), await status());
    await tap('[data-ui="SmartCubePanel.continue"]'); await sleep(1800);
    shot('location-asked');
    check('then the system asks', asked() && /location/i.test(screen().text), front());
    note('refused', await answer(DENY));
    shot('location-refused');
    check('refused: the dialog says so', /only with the location permission/.test(await status() ?? ''), await status());
    await findCubes();
    if (await isShown('[data-ui="SmartCubePanel.continue"]')) { await tap('[data-ui="SmartCubePanel.continue"]'); await sleep(1800); }
    note('allowed', [asked(), await answer(ALLOW)]);
    check('allowed now', /FINE_LOCATION: granted=true/.test(granted()), granted());
    shell('settings put secure location_mode 0'); await sleep(1500);
    await findCubes();
    shot('location-off');
    check('the location switched off: the dialog says so', /location is off/.test(await status() ?? ''), await status());
    await tap('dialog[open] [data-ui="SmartCubePanel"] [aria-live] button'); await sleep(2500);
    check('its button opens the settings', /settings/.test(front()), front());
    await press();
    shell('settings put secure location_mode 3'); await sleep(1500);
    await findCubes(); await sleep(1500);
    check('on again: past the location', !/location/i.test(await status() ?? ''), await status());
  }
});

await part('the trial log', async () => {
  await cubeDialog();
  const lines = await evaluate<string>(`document.querySelector('[data-ui="CubeTrialLog.lines"]')?.textContent`);
  note('the log', `\n${lines}`);
  check('the log tells each step', (lines?.split('\n').length ?? 0) >= 3 && /initialize/.test(lines ?? ''), lines?.split('\n').length);
  await tap('[data-ui="CubeTrialLog.copy"]'); await sleep(700);
  shot('trial-log');
  const said = await evaluate<string>(`document.querySelector('[data-ui="CubeTrialLog"] [role="status"]')?.textContent`);
  check('Copy log says it is copied', /^Copied \d+ lines/.test(said ?? ''), said);
  // What was copied, pasted into the dialog's own field.
  await tap('dialog[open] input'); await sleep(1500);
  shot('keyboard');
  const up = () => /mInputShown=true/.test(shell('dumpsys input_method'));
  check('the keyboard is up', up());
  shell('input keyevent 279'); await sleep(600);
  const pasted = await evaluate<string>(`document.querySelector('dialog[open] input').value`);
  check('the copied text is the log, with the phone at its head', /CFOP Trainer 1\.0 .*Android/.test(pasted ?? '') && /initialize/.test(pasted ?? ''), pasted?.slice(0, 200));
  await press();
  check('back with the keyboard up: only the keyboard goes', !up() && await isShown('dialog[open]') && await path() === SOLVE, [up(), await path()]);
  await press();
  check('back in a dialog: only the dialog goes', !await isShown('dialog[open]') && await path() === SOLVE, await path());
});

const KEY = 'sb-check-auth-token';
const SECRET = 'not-a-real-session-é-'.repeat(200);
const bridge = <T,>(method: string, options: object) => evaluate<T>(`Capacitor.nativePromise('NativeBridge', '${method}', ${JSON.stringify(options)}).then((r) => r ?? 'done', (e) => 'refused: ' + (e.message ?? e))`);

await part('kept over a restart', async () => {
  await toRecords();
  check('the solve is among the records', await records() === 1, await records());
  shot('records');
  check('a session is kept', !/refused/.test(String(await bridge('set', { key: KEY, value: SECRET }))));
  check('a key of another kind is refused', /refused/.test(String(await bridge('set', { key: 'other', value: 'x' }))));
  await sleep(600);
  const file = shell(`run-as ${APP} cat shared_prefs/cfop-session.xml`);
  check('and cannot be read from its file', file.includes(KEY) && !file.includes('not-a-real'), file.slice(0, 160));
  // Closed as the system or a swipe closes it: nothing is told beforehand.
  await restart('restarted on the records');
  await until(`document.querySelector('[data-ui="SolveRow"]')`);
  check('it opens where it was left', await path() === `${RECORDS}/`, await path());
  check('the records are kept over a restart', await records() === 1, await records());
  check('the session is kept over a restart', (await bridge<{ value: string }>('get', { key: KEY }))?.value === SECRET);
  await press();
  check('back with no page before: up, to the solve', await path() === SOLVE, await path());
  await press();
  check('and up again: the top page', await path() === '/', await path());
  await press();
  check('and out of the app', isLeft(), front());
});

await part('the page\'s process ends', async () => {
  await open('again');
  await follow('/pll', LIST);
  await tap('[data-ui="PllGrid"] a'); await until(CASE); await sleep(900);
  const at = await path();
  const app = shell(`pidof ${APP}`);
  const crash = () => { socket?.send(JSON.stringify({ id: ++id, method: 'Page.crash' })); };
  crash(); await sleep(3000);
  await attach(); await until(CASE); await sleep(1000);
  shot('new-page');
  check('a new page, where it was', await path() === at && front() === APP && shell(`pidof ${APP}`) === app, [at, await path(), front()]);
  shell('input keyevent KEYCODE_HOME'); await sleep(1500);
  crash(); await sleep(2500);
  check('ended behind the home screen: the app stays', shell(`pidof ${APP}`) === app, shell(`pidof ${APP}`));
  await open('back in front'); await until(CASE);
  check('and has a new page when it is back', await path() === at, await path());
});

await part('the update\'s screens and the store', async () => {
  const config = (minimum: string, latest: string) => `data:application/json;base64,${Buffer.from(JSON.stringify({ ios: { minimumVersion: '9.0', latestVersion: '9.0' }, android: { minimumVersion: minimum, latestVersion: latest } })).toString('base64')}`;
  await restart('a newer version', `--es CFOPVersion 1.0 --es CFOPConfigURL '${config('1.0', '1.1')}'`);
  check('a newer version is told', await until(`document.querySelector('[data-ui="AppUpdate.available"]')`));
  shot('update-available');
  const at = await path();
  await press();
  check('back closes it', !await isShown('[data-ui="AppUpdate.available"]') && await path() === at && front() === APP, await path());
  await restart('too old', `--es CFOPVersion 0.9 --es CFOPConfigURL '${config('1.0', '1.1')}'`);
  check('a version too old is closed off', await until(`document.querySelector('[data-ui="AppUpdate.required"]')`));
  shot('update-required');
  await press();
  check('back leaves it', isLeft(), front());
  await open('again');
  check('and it is still there', await isShown('[data-ui="AppUpdate.required"]'));
  shell('logcat -c');
  await tap('[data-ui="AppUpdate.openStore"]'); await sleep(2500);
  shot('store');
  check('its button opens the store\'s page', logcat().includes(`store page: market://details?id=${APP}`) || logcat().includes(`store page: https://play.google.com/store/apps/details?id=${APP}`) || logcat().includes('nothing here opens https://play.google.com'), [logcat().split('\n').at(-1), front()]);
});

await part('kept over an update of the app', async () => {
  const before = shell(`dumpsys package ${APP}`).match(/versionCode=\d+/)?.[0];
  await restart('before the update'); await toTop(); await chooseTheme(3); await toRecords();
  note('update', adb('install', '-r', LATER).trim());
  const after = shell(`dumpsys package ${APP}`).match(/versionCode=\d+/)?.[0];
  check('it is a later version', before !== after, [before, after]);
  await restart('after the update');
  await until(`document.querySelector('[data-ui="SolveRow"]')`);
  shot('after-update');
  check('the records are kept over an update', await records() === 1, [await path(), await records()]);
  check('the theme too', await theme() === 'dark', await theme());
  check('the session too', (await bridge<{ value: string }>('get', { key: KEY }))?.value === SECRET);
  await bridge('remove', { key: KEY });
  check('and it can be removed', (await bridge<{ value: string | null }>('get', { key: KEY }))?.value === null);
  await toTop(); await chooseTheme(1);
});

await part('turned, offline, in Thai', async () => {
  shell('settings put system accelerometer_rotation 0; settings put system user_rotation 1'); await sleep(2500);
  shot('turned');
  check('turned: the page is there', await evaluate(`!!(${TOP})`));
  shell('settings put system user_rotation 0'); await sleep(1500);
  shell('svc wifi disable; svc data disable');
  await restart('offline');
  check('it opens offline', await evaluate(`!!(${TOP})`), await path());
  shell('svc wifi enable; svc data enable');
  if (api >= 33) {
    stop(); shell(`pm clear ${APP}`); shell(`cmd locale set-app-locales ${APP} --user 0 --locales th-TH`);
    await open('in Thai');
    check('its first start is in the device\'s language', await until(`/[\\u0e00-\\u0e7f]{4}/.test(document.querySelector('main')?.innerText ?? '')`, 20_000));
    const drawn = await seen();
    shot('thai');
    check('and is seen, not only there', drawn !== null, drawn);
  }
});
finish();
