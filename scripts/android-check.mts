// Run with Node 24 and an emulator running, on the trial branch only:
// node scripts/android-check.mts <the trial's apk> <the same app as a later version> <folder for the pictures>
//
// Goes through the trial app as a finger would (adb's touches and the system's
// own buttons) and checks what only Android does (docs/android.md): back in
// every state, the bars' icons after a change of theme, the page for an old
// WebView, what is kept over a restart and an update of the app, the timer's round
// button, all of it in sight and a second touch after the stop, a permission
// refused and allowed, what the reports of errors would send. A picture of the whole screen beside each part, what
// was seen in notes.txt. Fails at the end when any check did.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { ALLOW, APP, DENY, TOP, adb, answer, api, asked, attach, check, evaluate, findView, finish, front, isLeft, lightness, logcat, note, open, part, path, place, press, restart, screen, seen, send, shell, shot, stop, tap, touch, until, view } from './android-device.mts';

const [APK, LATER] = process.argv.slice(2);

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
    // Android 10 has no language of an app's own: the device's. In the longest ones, on a phone 320 wide.
    for (const [language, tag, title, words] of [
      ['Japanese', 'ja-JP', 'Android System WebView を更新', /Google Play を開く/],
      ['German', 'de-DE', 'Android System WebView aktualisieren', /Google Play öffnen/],
      ['Vietnamese', 'vi-VN', 'Hãy cập nhật Android System WebView', /Mở Google Play/],
      ['Thai', 'th-TH', 'อัปเดต Android System WebView', /เปิด Google Play/],
    ] as const) {
      if (tag === 'de-DE') shell('wm density 360');
      shell(`setprop persist.sys.locale ${tag}; setprop sys.boot_completed 0; stop; sleep 1; start`);
      for (let i = 0; i < 90 && shell('getprop sys.boot_completed') !== '1'; i++) await sleep(1000);
      await sleep(6000);
      shell('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard');
      await look(language, title, words);
      const [wide, high] = shell('wm size').match(/(\d+)x(\d+)\s*$/)!.slice(1).map(Number);
      const boxes = [...shell('cat /sdcard/view.xml').matchAll(/<node [^>]*text="([^"]+)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].map(([, text, ...at]) => ({ text: text.slice(0, 30), at: at.map(Number) }));
      const over = boxes.filter(({ at: [left, top, right, bottom] }) => left <= 0 || top < 0 || right >= wide || bottom > high);
      check(`an old WebView (${language}): all of it is on the screen, ${shell('wm density').split('\n').at(-1)}`, boxes.length >= 3 && over.length === 0, over.length ? over : boxes);
    }
  });
  finish();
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
    // Android 12 makes the app's window anew for this change, and with it the page: the debugging port is another then.
    await attach();
    note('its window made anew', shell('logcat -d -b events | grep -E "(am|wm)_relaunch.*cfoptrainer" | tail -1').slice(0, 200) || 'no');
    check('the page is there with the system\'s gestures', await until(TOP, 25_000), await path());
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
/** Where the timer is: rest, inspection, held, ready, timing, result (lib/solve/solve-screen.ts, TimerStage). */
const stage = () => evaluate<string>(`document.querySelector('main [data-ui="SolveFrame"]')?.dataset.stage`);
const BUTTON = 'main [data-ui="TimerRing.area"]';
const CUBE = `document.querySelector('main [data-ui="ResultCube"] twisty-player')`;
const SOLVE = '/solve/cfop/';
/** A finger held on the timer's round button, or on `on`; `during` is done while it is down. */
async function hold(name: string, during?: () => Promise<void>, on = BUTTON) {
  const at = await place(on);
  if (!at) throw new Error(`nothing to hold (${name}): ${on}`);
  if (api >= 30) shell(`input motionevent DOWN ${at[0]} ${at[1]}`);
  const swipe = api >= 30 ? null : spawn('adb', ['shell', `input swipe ${at[0]} ${at[1]} ${at[0]} ${at[1]} 4000`], { stdio: 'ignore' });
  await sleep(1100);
  shot(name);
  await during?.();
  if (swipe) await new Promise((done) => { swipe.on('exit', done); if (swipe.exitCode !== null) done(null); });
  else shell(`input motionevent UP ${at[0]} ${at[1]}`);
  await sleep(700);
}
type Box = [left: number, top: number, right: number, bottom: number];
/** The timer's parts on the page, and the page's part that is clear of the system's bars, in CSS px. */
const parts = () => evaluate<{ clear: Box; wide: number; panel: Box | null; cube: Box | null; ring: Box | null; time: Box | null; buttons: Box | null }>(`(() => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const [top, right, bottom, left] = ['Top', 'Right', 'Bottom', 'Left'].map((side) => parseFloat(getComputedStyle(probe)['padding' + side]));
  probe.remove();
  const box = (selector) => {
    const part = [...document.querySelectorAll('main [data-ui="SolveFrame"] ' + selector)].find((one) => one.getClientRects().length > 0);
    if (!part) return null;
    const at = part.getBoundingClientRect();
    return [at.left, at.top, at.right, at.bottom].map((n) => Math.round(n * 10) / 10);
  };
  return {
    clear: [left, Math.max(top, document.querySelector('header')?.getBoundingClientRect().bottom ?? 0), innerWidth - right, innerHeight - bottom], wide: document.documentElement.scrollWidth - innerWidth,
    panel: box('.tc-head'), cube: box('[data-ui="ResultCube"]'), ring: box('[data-ui="TimerRing"]'), time: box('[data-ui="ResultTime.digits"]'), buttons: box('[data-ui="ResultTime.buttons"]'),
  };
})()`);
/** All of the timer is to be seen: inside the window, under the header, clear of the system's bars, none over another; `names`: the parts it has now. */
async function inSight(what: string, names: ('panel' | 'cube' | 'ring' | 'time' | 'buttons')[]) {
  const now = await parts();
  const inside = (box: Box | null | undefined) => !!now && !!box && box[0] >= now.clear[0] - 1 && box[1] >= now.clear[1] - 1 && box[2] <= now.clear[2] + 1 && box[3] <= now.clear[3] + 1;
  const apart = (a: Box, b: Box) => a[2] <= b[0] + 1 || b[2] <= a[0] + 1 || a[3] <= b[1] + 1 || b[3] <= a[1] + 1;
  const boxes = names.map((name) => now?.[name]);
  // The cube's box reaches a little into the gaps round it (solve-timer.css), so it is not among those kept apart.
  const kept = names.flatMap((name) => (name !== 'cube' && now?.[name] ? [now[name]] : []));
  check(`${what}: all of it is in sight, clear of the system's bars`, now && now.wide <= 0 && boxes.every(inside) && kept.every((box, i) => kept.slice(i + 1).every((other) => apart(box, other))), now);
  return now;
}
const same = (a: Box | null | undefined, b: Box | null | undefined) => !!a && !!b && a.every((n, i) => Math.abs(n - b[i]) <= 1);
/** What names a key, on the screen or to a screen reader: a phone has none. */
const keysNamed = () => evaluate<string[]>(`[document.querySelector('main').innerText, ...[...document.querySelectorAll('main [aria-label]')].map((one) => one.getAttribute('aria-label'))].filter((words) => /\\bSpace\\b/.test(words)).map((words) => words.slice(0, 80))`);

await part('back while a solve is timed', async () => {
  await toTop();
  check('Full Solve opens, scrambled', await follow('/solve/cfop', SCRAMBLED));
  await until(CUBE); await sleep(1500);
  shot('timer');
  const waiting = await inSight('waiting', ['panel', 'cube', 'ring']);
  // An older WebView can work the sizes out otherwise (solve-timer.css, --tc-even).
  const size = (box: Box | null | undefined) => (box ? box[3] - box[1] : 0);
  check('the cube is about as large as the button', size(waiting?.cube) > 0.8 * size(waiting?.ring), [size(waiting?.cube), size(waiting?.ring)]);
  check('no key is named', (await keysNamed())?.length === 0, await keysNamed());
  // The round button alone starts.
  await hold('held-on-the-cube', undefined, 'main [data-ui="ResultCube"]');
  check('a finger held on the cube starts nothing', await stage() === 'rest', await stage());
  await hold('held-on-the-scramble', undefined, 'main [data-ui="ScrambleMoves"]');
  check('nor on the scramble', await stage() === 'rest', await stage());
  await hold('held-to-start', async () => {
    await press(400);
    check('back while a finger holds: nothing', await path() === SOLVE, await path());
  });
  note('after the first hold', [await digits(), await inFocus()]);
  check('the round button starts the inspection', await stage() === 'inspection', await stage());
  await press();
  check('back in the inspection: nothing', await path() === SOLVE && await inFocus(), [await path(), await inFocus()]);
  await hold('held-in-inspection', async () => {
    await press(400);
    check('back while a finger holds in the inspection: nothing', await path() === SOLVE, await path());
  });
  const first = await digits();
  check('the timer runs', await stage() === 'timing' && await inFocus() && /\d\.\d/.test(first ?? ''), first);
  await press(); await press();
  const later = await digits();
  shot('timer-running');
  check('back while the timer runs: nothing, and it runs on', await path() === SOLVE && await inFocus() && parseFloat(later ?? '') > parseFloat(first ?? ''), [first, later]);
  const timing = await inSight('timing', ['cube', 'ring']);
  check('the cube and the ring are where they were', same(waiting?.cube, timing?.cube) && same(waiting?.ring, timing?.ring), [waiting, timing]);
  shell(`input tap ${view.left + 300} ${view.top + 500}`); await sleep(1500);
  shot('result');
  check('a touch stops it', !await inFocus() && await isShown('[data-ui="SolveResult.tryAgain"]'), await inFocus());
  const result = await inSight('the result', ['panel', 'cube', 'time', 'buttons']);
  check('the scramble and the cube are where they were', same(waiting?.panel, result?.panel) && same(waiting?.cube, result?.cube), [waiting, result]);
  check('no key is named on the result', (await keysNamed())?.length === 0, await keysNamed());
  await press();
  check('back from the result: the page before', await path() === '/', await path());
});

await part('a practice', async () => {
  await toTop();
  await follow('/pll', LIST);
  check('Random opens a case', await follow('/pll/random', `document.querySelector(${JSON.stringify(BUTTON)})`), await path());
  await until(CUBE); await sleep(1500);
  shot('practice');
  const waiting = await inSight('a practice, waiting', ['panel', 'cube', 'ring']);
  check('no key is named in a practice', (await keysNamed())?.length === 0, await keysNamed());
  await hold('practice-held');
  check('the practice runs', await stage() === 'timing', await stage());
  shot('practice-running');
  const timing = await parts();
  check('its cube and its ring are where they were', same(waiting?.cube, timing?.cube) && same(waiting?.ring, timing?.ring), [waiting, timing]);
  shell(`input tap ${view.left + 300} ${view.top + 500}`); await sleep(1500);
  await until(CUBE); await sleep(1500);
  shot('practice-result');
  check('a touch anywhere stops it', await stage() === 'result', await stage());
  await inSight('a practice\'s result', ['panel', 'cube', 'time', 'buttons']);
  const NEXT = 'main [data-ui="PracticeResult.next"]';
  const at = await evaluate<[number, number]>(`(() => { const { left, right, top, bottom } = document.querySelector(${JSON.stringify(NEXT)}).getBoundingClientRect(); return [(left + right) / 2, (top + bottom) / 2]; })()`);
  if (!at) throw new Error('no Next on the result');

  // A second touch within half a second of the stop, on Next as it comes: two adb commands are further apart, so
  // both touches are the WebView's debugging port's.
  await evaluate(`(() => { window.__downs = []; addEventListener('pointerdown', (event) => { if (event.isTrusted) window.__downs.push(event.timeStamp); }, true); })()`);
  let gap = Infinity;
  for (let tries = 0; tries < 4 && gap >= 500; tries++) {
    await tap(NEXT); await until(`document.querySelector(${JSON.stringify(BUTTON)})`); await sleep(1200);
    check('Next brings the next case', await stage() === 'rest', await stage());
    await hold('practice-again');
    check('and it runs again', await stage() === 'timing', await stage());
    await evaluate('window.__downs.length = 0');
    touch(at); await sleep(140); touch(at); await sleep(1500);
    const downs = await evaluate<number[]>('window.__downs') ?? [];
    gap = downs.length === 2 ? downs[1] - downs[0] : Infinity;
    note('the two touches', [downs.length, Math.round(gap)]);
  }
  check('two touches within half a second', gap < 500, gap);
  check('the second presses nothing of the result', await stage() === 'result' && await isShown(NEXT), await stage());
  shot('practice-touched-twice');
  // An emulator can say it hovers, as with a mouse, and then draws a finger's last place as hovered; a phone says it does not.
  const look = await evaluate<{ pressed: boolean; hovers: boolean; hovered: boolean }>(`(() => { const next = document.querySelector(${JSON.stringify(NEXT)}); return { pressed: next.hasAttribute('data-pressed'), hovers: matchMedia('(hover: hover)').matches, hovered: next.matches(':hover') }; })()`);
  check('and it does not stay pressed', look && !look.pressed, look);
  await tap(NEXT); await sleep(1200);
  check('later the same place is Next', await stage() === 'rest', await stage());
  await toTop();
});

const STATS = '/solve/cfop/stats';
const records = () => evaluate<number>(`document.querySelectorAll('[data-ui="SolveRow"]').length`);
/** Full Solve's Stats, whose card shows the newest solves. */
async function toRecords() {
  await toTop();
  await follow('/solve/cfop', SCRAMBLED);
  await follow(STATS, `document.querySelector('[data-ui="StatsSolves"]')`);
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
  // Whether the finger reached the page, and what it was on: a touch the system loses is told from a choice not made.
  await evaluate(`(() => {
    window.__fingers = [];
    const note = (event) => { if (event.isTrusted) window.__fingers.push(event.type + ' on ' + (event.target.closest?.('[data-check]')?.dataset.check ?? event.target.nodeName)); };
    for (const type of ['pointerdown', 'pointercancel', 'click']) addEventListener(type, note, { capture: true, once: true });
  })()`);
  await tap(`[data-check="theme${nth}"]`); await sleep(1500);
  note('the finger on the theme', await evaluate<string[]>('window.__fingers') ?? 'no page');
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
  // The system's own parts take their new colours too: pressed once they have, as uiautomator waits for that.
  shell('cmd uimode night yes'); await sleep(1500); shell('uiautomator dump /sdcard/view.xml');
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

await part('the reports of errors, which a debug build writes down and never sends', async () => {
  shell('logcat -c');
  await restart('with an error of its own', `--es CFOPTestError 'broken for someone@example.test at C4:19:D1:7E:31:0C'`);
  /** Each event as it would go, put together from the log's parts. */
  const events = () => {
    const parts = new Map<string, string[]>();
    for (const [, id, at, text] of logcat().matchAll(/error-tracking (\S+) (\d+) (.*)/g)) (parts.get(id) ?? parts.set(id, []).get(id)!)[Number(at)] = text;
    return [...parts.values()].flatMap((texts) => { try { return [JSON.parse(texts.join('')) as { event: string; properties: Record<string, unknown> }]; } catch { return []; } });
  };
  const wait = async (count: number) => { for (let tries = 0; tries < 80 && events().length < count; tries++) await sleep(500); };
  await wait(2);
  await follow('/solve/cfop', SCRAMBLED);
  await cubeDialog();
  // No emulator has a cube nearby: looking for one ends without.
  await wait(3);
  const seen = events();
  note('the reports', JSON.stringify(seen).slice(0, 6000));
  check('an error, a rejection and the cube that was not found, once each, and nothing else', seen.map(({ event }) => event).join() === '$exception,$exception,smart_cube_connect_failed', seen.map(({ event }) => event));
  const phone = [shell('getprop ro.product.model'), shell('getprop ro.build.version.release')];
  check('each is Android\'s, with the phone\'s model and version', seen.every(({ properties }) => properties.app_platform === 'android' && properties.$device_model === phone[0] && properties.$os_version === phone[1]), phone);
  check('no address and no MAC in them', seen.length > 0 && !/someone@|C4:19/i.test(JSON.stringify(seen)) && /\[email\].*\[mac\]/.test(JSON.stringify(seen)));
  const lines = await evaluate<string>(`document.querySelector('[data-ui="CubeTrialLog.lines"]')?.textContent`);
  check('the trial log goes on beside them', /screen:/.test(lines ?? ''), lines);
  await press();
});

const KEY = 'sb-check-auth-token';
const SECRET = 'not-a-real-session-é-'.repeat(200);
const bridge = <T,>(method: string, options: object) => evaluate<T>(`Capacitor.nativePromise('NativeBridge', '${method}', ${JSON.stringify(options)}).then((r) => r ?? 'done', (e) => 'refused: ' + (e.message ?? e))`);

/** Whether one of the words the system reads from the screen is `these`: a WebView gives them only once asked, so not to the first look. */
async function said(these: (words: string) => boolean) {
  let words: string[] = [];
  for (const end = Date.now() + 30_000; Date.now() < end; await sleep(500)) {
    shell('rm -f /sdcard/view.xml; uiautomator dump /sdcard/view.xml');
    words = [...shell('cat /sdcard/view.xml').matchAll(/ (?:text|content-desc)="([^"]+)"/g)].map(([, one]) => one.replace(/&#10;/g, '\n'));
    if (words.some(these)) return { found: true, words: words.find(these) };
  }
  return { found: false, words: words.join(' | ').slice(0, 600) };
}

await part('kept over a restart', async () => {
  await toRecords();
  check('the solve is among the records', await records() === 1, await records());
  shot('records');
  // The internal build's check knows the app by its words alone (android-play-check.mts).
  const time = await evaluate<string>(`document.querySelector('[data-ui="SolveRow"] .font-semibold')?.textContent`);
  const timed = await said((words) => !!time && words.split(/\s/).includes(time));
  check('its time is among the words the system reads', timed.found, [time, timed.words]);
  check('a session is kept', !/refused/.test(String(await bridge('set', { key: KEY, value: SECRET }))));
  check('a key of another kind is refused', /refused/.test(String(await bridge('set', { key: 'other', value: 'x' }))));
  await sleep(600);
  const file = shell(`run-as ${APP} cat shared_prefs/cfop-session.xml`);
  check('and cannot be read from its file', file.includes(KEY) && !file.includes('not-a-real'), file.slice(0, 160));
  // Closed as the system or a swipe closes it: nothing is told beforehand.
  await restart('restarted on Stats');
  await until(`document.querySelector('[data-ui="SolveRow"]')`);
  check('it opens where it was left', await path() === `${STATS}/`, await path());
  check('the records are kept over a restart', await records() === 1, await records());
  check('the session is kept over a restart', (await bridge<{ value: string }>('get', { key: KEY }))?.value === SECRET);
  await press();
  check('back with no page before: up, to the solve', await path() === SOLVE, await path());
  const stats = await said((words) => /^Stats$/i.test(words));
  check('the way to Stats is among them there', stats.found, stats.words);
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
  const crash = () => { send('Page.crash'); };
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

await part('back from a solve through its list and Stats', async () => {
  // Stats leads to the list with more than five solves: the one there is, five times more.
  const copied = await evaluate<number>(`new Promise((done, fail) => {
    const asked = indexedDB.open('cfop-solves', 1);
    asked.onerror = () => fail(asked.error);
    asked.onsuccess = () => {
      const kept = asked.result.transaction('solves', 'readwrite');
      const solves = kept.objectStore('solves');
      const all = solves.getAll();
      all.onsuccess = () => { for (let i = 1; i <= 5; i++) solves.put({ ...all.result[0], id: crypto.randomUUID(), recordedAt: new Date(Date.parse(all.result[0].recordedAt) - i * 3600000).toISOString() }); };
      kept.oncomplete = () => { asked.result.close(); done(all.result.length); };
      kept.onerror = () => fail(kept.error);
    };
  })`);
  await restart('with six solves'); await toTop();
  await follow('/solve/cfop', SCRAMBLED);
  await until(CUBE); await sleep(1500);
  await hold('list-inspection'); await hold('list-timer'); await sleep(1000);
  shell(`input tap ${view.left + 300} ${view.top + 500}`); await sleep(1500);
  const words = () => evaluate<string>(`document.querySelector('main')?.innerText`);
  const result = await words();
  check('a result to come back to', copied === 1 && await isShown('[data-ui="SolveResult.tryAgain"]'), [copied, result]);
  check('the result leads to Stats', await follow(STATS, `document.querySelector('[data-ui="StatsSolves.all"]')`), await path());
  shot('stats');
  await tap('[data-ui="StatsSolves.all"]'); await until(`document.querySelector('[data-ui="SolveRecords"] [data-ui="SolveRow"]')`); await sleep(900);
  check('Stats leads to every solve', await path() === '/solve/cfop/records/' && await records() === 7, [await path(), await records()]);
  shot('list');
  await tap('[data-ui="SolveRecords"] [data-ui="SolveRow"] a'); await until(`document.querySelector('[data-ui="RecordNeighbours"]')`); await sleep(900);
  check('and the list to one', await path() === '/solve/cfop/records/detail/', await path());
  await press();
  check('back from a solve: the list', await path() === '/solve/cfop/records/' && await records() === 7, [await path(), await records()]);
  await press();
  check('back from the list: Stats', await path() === `${STATS}/` && await isShown('[data-ui="StatsSolves.all"]'), await path());
  await press();
  const again = await words();
  check('back from Stats: the result as it was', await path() === SOLVE && !!result && again === result, [await path(), result, again]);
  shot('result-again');
  await press();
  check('back from the result: the top page', await path() === '/', await path());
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
