// Run with Node 24 and an emulator running, on the trial branch only:
// node scripts/android-look.mts <app-debug.apk> <folder for the pictures>
//
// Opens the debug app and goes through its main screens as a finger would
// (adb's touches), with a picture of the whole screen of each, the system's
// bars too. What a picture does not tell (the WebView, the room left for the
// bars, what the back button did, errors) goes to notes.txt. It fails on
// nothing: it is for looking.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const [APK, OUT] = process.argv.slice(2);
const APP = 'com.gactocat.cfoptrainer';
mkdirSync(OUT, { recursive: true });

const adb = (...args: string[]) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64e6, timeout: 90_000 });
const shell = (command: string) => { try { return adb('shell', command).trim(); } catch (error) { return `failed: ${String(error).slice(0, 200)}`; } };
const started = Date.now();
const note = (what: string, value: unknown = '') => {
  const line = `[${((Date.now() - started) / 1000).toFixed(1)}] ${what}${value === '' ? '' : `: ${typeof value === 'string' ? value : JSON.stringify(value)}`}`;
  console.log(line);
  appendFileSync(`${OUT}/notes.txt`, `${line}\n`);
};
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
  note('did not come', code);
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
const back = () => shell('input keyevent KEYCODE_BACK');
const path = () => evaluate<string>('location.pathname');
const front = () => shell('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[^\n]*/)?.[0].slice(0, 140) ?? 'unknown';
async function open(what = 'start') {
  note(what, shell(`am start -W -n ${APP}/.MainActivity`).match(/TotalTime: \d+/)?.[0] ?? 'no time');
  await attach();
}

// --- The look
shell('settings put system screen_off_timeout 1800000');
shell('settings put secure immersive_mode_confirmations confirmed');
note('install', adb('install', '-r', '-g', APK).trim());
// -g gives every permission: Bluetooth is asked for as on a phone.
for (const p of ['BLUETOOTH_SCAN', 'BLUETOOTH_CONNECT', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION']) shell(`pm revoke ${APP} android.permission.${p}`);
note('Android', `${shell('getprop ro.build.version.release')} (API ${api}), ${shell('wm size')}, ${shell('wm density')}`);
note('WebView', shell('dumpsys webviewupdate').match(/Current WebView package[^\n]*/)?.[0] ?? 'unknown');
await open();
const drawn = await until(`document.querySelector('a[href="/pll/"], a[href="/pll"]')`, 25_000);
await sleep(1500);
const room = async (where: string) => note(`room (${where})`, await evaluate(`(() => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const insets = getComputedStyle(probe).padding; probe.remove();
  return [innerWidth, innerHeight, insets];
})()`));
note('the page', await evaluate(`(() => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const insets = getComputedStyle(probe).padding; probe.remove();
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return { agent: navigator.userAgent, size: [innerWidth, innerHeight], dpr: devicePixelRatio, insets, lang: navigator.language, transitions: 'startViewTransition' in document, gl: gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : null, bluetooth: 'bluetooth' in navigator, share: 'share' in navigator, vibrate: 'vibrate' in navigator, native: !!window.Capacitor?.isNativePlatform?.(), body: document.body.innerText.slice(0, 80) };
})()`) ?? 'nothing');
findView();
shot('top');

if (drawn) {
  // What becomes of a press on a page just opened: one was lost in an earlier run.
  await evaluate(`window.presses = []; for (const type of ['pointerdown', 'pointercancel', 'click']) addEventListener(type, (e) => presses.push([type, Math.round(performance.now()), e.target.closest?.('a')?.getAttribute('href') ?? e.target.tagName]), true)`);
  for (let tries = 1; tries <= 3; tries++) {
    note('press on PLL', [tries, await evaluate('Math.round(performance.now())')]);
    await tap('a[href="/pll/"], a[href="/pll"]');
    const open = await until(`document.querySelector('[data-ui="PllGrid"] a')`, 8000);
    note('the page heard', await evaluate('presses'));
    if (open) break;
  }
  await sleep(1200);
  note('the list', await path());
  await room('list');
  shot('pll-list');
  await tap('[data-ui="PllGrid"] a');
  await until(`document.querySelector('[data-ui="AlgorithmRow.play"]')`);
  await sleep(1000);
  shot('case');
  await tap('[data-ui="AlgorithmRow.play"]');
  await until(`document.querySelector('[data-ui="CaseDetail"] twisty-player')`);
  await evaluate('scrollTo(0, 0)');
  await sleep(2500);
  shot('case-3d-playing');
  await sleep(9000);
  shot('case-3d-end');
  const at = await path();
  back(); await sleep(1500);
  note('back from a case', `${at} -> ${await path()}`);
  back(); await sleep(1500);
  note('back from the list', await path());

  // A page opened by its address, not through a link: the server's own answer.
  note('a page by its address', await evaluate(`fetch('/oll/').then((r) => r.text()).then((t) => [t.length, (t.match(/<title>[^<]*/) || [''])[0]])`));

  await tap('a[href="/solve/cfop/"], a[href="/solve/cfop"]');
  await until(`(document.querySelector('[data-ui="ScrambleMoves"]')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5`, 25_000);
  await until(`document.querySelector('[data-ui="VirtualCube"] twisty-player')`);
  await sleep(2500);
  await room('timer');
  shot('timer-before');
  const hold = async (name: string) => {
    const cube = await place('[data-ui="VirtualCube"]');
    if (!cube) { note('no cube to hold', name); return; }
    if (api >= 30) shell(`input motionevent DOWN ${cube[0]} ${cube[1]}`);
    else execFileSync('sh', ['-c', `adb shell input swipe ${cube[0]} ${cube[1]} ${cube[0]} ${cube[1]} 2500 &`]);
    await sleep(api >= 30 ? 900 : 1300);
    shot(name);
    if (api >= 30) shell(`input motionevent UP ${cube[0]} ${cube[1]}`);
    else await sleep(2000);
    await sleep(900);
  };
  await hold('inspection-held');
  await hold('timer-held');
  note('the timer runs', await evaluate(`[document.documentElement.hasAttribute('data-timer-focus'), document.querySelector('[data-ui="TimerDigits"]')?.textContent]`));
  note('screen kept on', /KEEP_SCREEN_ON/.test(shell('dumpsys window windows | grep -E "fl=|mAttrs"')));
  shot('timer-running');
  shell(`input tap ${view.left + 300} ${view.top + 500}`);
  await sleep(1500);
  shot('timer-result');
  note('after the stop', await evaluate(`[document.documentElement.hasAttribute('data-timer-focus'), !!document.querySelector('[data-ui="SolveFrame"], [data-ui="SolveResult"]'), document.querySelector('main')?.innerText.slice(0, 80)]`));

  // Back while the timer runs, from the page it was opened from.
  back(); await sleep(1500);
  note('back from a result', await path());
  if (!/solve/.test(await path() ?? '')) { await tap('a[href="/solve/cfop/"], a[href="/solve/cfop"]'); await until(`(document.querySelector('[data-ui="ScrambleMoves"]')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5`); await sleep(1500); }
  await hold('inspection-again');
  await hold('timer-held-again');
  const ran = await evaluate(`document.querySelector('[data-ui="TimerDigits"]')?.textContent`);
  back(); await sleep(1500);
  note('back while the timer runs', [ran, await path(), await evaluate(`document.documentElement.hasAttribute('data-timer-focus')`)]);
  if (!/solve/.test(await path() ?? '')) { await tap('a[href="/solve/cfop/"], a[href="/solve/cfop"]'); await until(`document.querySelector('[data-ui="CubeConnection"]')`); await sleep(1500); }

  await tap('[data-ui="CubeConnection"]');
  await sleep(2500);
  shot('cube-permission');
  note('in front', front());
  // Whatever is asked, allowed, up to twice.
  for (let i = 0; i < 2; i++) {
    shell('uiautomator dump /sdcard/view.xml');
    const button = shell('cat /sdcard/view.xml').match(/resource-id="[^"]*(?:permission_allow_foreground_only_button|permission_allow_button)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (!button) break;
    shell(`input tap ${(Number(button[1]) + Number(button[3])) / 2} ${(Number(button[2]) + Number(button[4])) / 2}`);
    await sleep(1500);
  }
  shot('cube-dialog');
  note('the dialog says', await evaluate(`document.querySelector('dialog[open]')?.innerText.replace(/\\s+/g, ' ').slice(0, 300)`));
  note('permissions', shell(`dumpsys package ${APP}`).match(/android\.permission\.(?:BLUETOOTH_\w+|ACCESS_\w+_LOCATION): granted=\w+/g)?.join(' ') ?? 'none');
  // Asked as the app asks, and as Android 12 and later would have it asked.
  for (const options of ['{}', '{ androidNeverForLocation: true }']) {
    note(`Bluetooth, asked with ${options}`, await evaluate(`Promise.race([
      Capacitor.nativePromise('BluetoothLe', 'initialize', ${options}).then(() => Capacitor.nativePromise('BluetoothLe', 'isEnabled', {})).then((r) => ['ready, on:', r.value], (e) => String(e.message ?? e)),
      new Promise((r) => setTimeout(() => r('no answer'), 5000))])`));
  }
  await tap('dialog[open] input');
  await sleep(1800);
  shot('keyboard');
  note('with the keyboard', await evaluate(`({ inner: innerHeight, visual: visualViewport.height, field: document.activeElement?.getBoundingClientRect().bottom })`));
  back(); await sleep(1000);
  note('back with the keyboard up', [await path(), await evaluate(`!!document.querySelector('dialog[open]')`)]);
  back(); await sleep(1500);
  note('back in the dialog', [await path(), await evaluate(`!!document.querySelector('dialog[open]')`)]);

  // Out of the app from the top page.
  for (let i = 0; i < 6 && await path() !== '/'; i++) { back(); await sleep(1000); }
  note('at the top page', [await path(), await evaluate('history.length')]);
  back(); await sleep(1500);
  note('back on the top page: in front', front());

  // Turned, and dark.
  await open('again');
  shell('settings put system accelerometer_rotation 0'); shell('settings put system user_rotation 1');
  await sleep(2500); await room('turned'); shot('turned');
  shell('settings put system user_rotation 0'); await sleep(1500);
  shell('cmd uimode night yes'); await sleep(2000); shot('dark');
  note('dark', await evaluate(`[document.documentElement.dataset.theme, matchMedia('(prefers-color-scheme: dark)').matches]`));
  shell(`am force-stop ${APP}`); await open('start in the dark'); await sleep(6000); shot('dark-start');
  shell('cmd uimode night no');

  // Ended and started without a connection.
  shell('svc wifi disable; svc data disable'); shell(`am force-stop ${APP}`);
  await open('start offline');
  await until(`document.querySelector('main')`);
  await sleep(2000); shot('offline');
  await sleep(8000); await room('offline, later'); shot('offline-later');
  shell('svc wifi enable; svc data enable');

  // Thai, whose marks stand above and below its letters.
  if (api >= 33) {
    shell(`pm clear ${APP}`);
    shell(`cmd locale set-app-locales ${APP} --user 0 --locales th-TH`);
    await open('start in Thai');
    await until(`document.documentElement.lang === 'th'`);
    // The page is hidden until the language's words are here.
    const words = Date.now();
    note('its words', [await until(`/[\\u0e00-\\u0e7f]{4}/.test(document.querySelector('main')?.innerText ?? '')`, 20_000), Date.now() - words]);
    await sleep(2000); shot('thai');
    await sleep(8000); shot('thai-later');
    note('language', await evaluate('[navigator.language, document.documentElement.lang]'));
  }
}
note('memory', shell(`dumpsys meminfo ${APP}`).match(/TOTAL(?: PSS)?:?\s+\d+/)?.[0] ?? 'unknown');
note('crashes', shell('logcat -d -b crash').slice(0, 1500) || 'none');
(socket as WebSocket | null)?.close();
process.exit(0);
