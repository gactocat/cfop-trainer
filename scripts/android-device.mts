// The trial app on an emulator, for the checks that run there (android-check.mts,
// android-sign-in-check.mts): its page through the WebView's debugging port,
// touches and the system's own buttons and screens through adb, and what was
// seen. The last argument is the folder for the pictures and notes.txt.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const OUT = process.argv.at(-1)!;
export const APP = 'com.gactocat.cfoptrainer';
mkdirSync(OUT, { recursive: true });

export const adb = (...args: string[]) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64e6, timeout: 120_000 });
export const shell = (command: string) => { try { return adb('shell', command).trim(); } catch (error) { return `failed: ${String(error).slice(0, 200)}`; } };
const started = Date.now();
export const note = (what: string, value: unknown = '') => {
  const line = `[${((Date.now() - started) / 1000).toFixed(1)}] ${what}${value === '' ? '' : `: ${typeof value === 'string' ? value : JSON.stringify(value)}`}`;
  console.log(line);
  appendFileSync(`${OUT}/notes.txt`, `${line}\n`);
};
let passed = 0;
const failed: string[] = [];
export function check(what: string, ok: unknown, seen: unknown = '') {
  if (ok) passed += 1;
  else failed.push(what);
  note(`${ok ? 'ok  ' : 'FAIL'} ${what}`, seen);
}
/** A part of the run: what goes wrong in it does not keep the next ones from running. */
export async function part(name: string, run: () => Promise<void>) {
  note(`-- ${name}`);
  try { await run(); } catch (error) { check(`${name}: went through`, false, String(error).slice(0, 300)); shot('went-wrong'); }
}
let count = 0;
export const shot = (name: string) => {
  writeFileSync(`${OUT}/${String(++count).padStart(2, '0')}-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6, timeout: 60_000 }));
};
export const api = Number(shell('getprop ro.build.version.sdk'));

// --- The page, through the WebView's own debugging port (any version has Runtime.evaluate)
let socket: WebSocket | null = null;
let id = 0;
const waiting = new Map<number, (value: { result?: { result?: { value?: unknown }; exceptionDetails?: unknown } }) => void>();
export async function attach() {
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
export async function evaluate<T>(code: string): Promise<T | undefined> {
  if (!socket || socket.readyState !== WebSocket.OPEN) return undefined;
  const mine = ++id;
  const answer = new Promise<Awaited<Parameters<Parameters<typeof waiting.set>[1]>[0]>>((resolve) => { waiting.set(mine, resolve); });
  socket.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression: code, returnByValue: true, awaitPromise: true } }));
  const message = await Promise.race([answer, sleep(8000).then(() => null)]);
  if (!message) return undefined;
  if (message.result?.exceptionDetails) note('evaluate failed', JSON.stringify(message.result.exceptionDetails).slice(0, 200));
  return message.result?.result?.value as T;
}
export async function until(code: string, ms = 15_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await evaluate(`!!(${code})`)) return true;
  note('did not come', code.slice(0, 160));
  return false;
}

// --- Touches, at a page's place turned into the screen's
export type Place = [number, number];
export let view = { left: 0, top: 0 };
/** Where the WebView stands on the screen: older ones are kept clear of the system's bars. */
export function findView() {
  shell('uiautomator dump /sdcard/view.xml');
  const box = shell('cat /sdcard/view.xml').match(/class="android\.webkit\.WebView"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (box) view = { left: Number(box[1]), top: Number(box[2]) };
  note('the WebView on the screen', box ? box.slice(1).join(',') : 'not found');
}
export async function place(selector: string): Promise<Place | null> {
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
export async function tap(selector: string): Promise<boolean> {
  const at = await place(selector);
  if (!at) { note('nothing to tap', selector); return false; }
  shell(`input tap ${at[0]} ${at[1]}`);
  return true;
}
/** Tells the page's debugging port, waiting for no answer. */
export const send = (method: string) => { socket?.send(JSON.stringify({ id: ++id, method })); };
/** A touch at a place of the page (CSS px), told to the debugging port and not waited for: closer to the next one than adb's. */
export const touch = ([x, y]: Place) => {
  for (const [type, touchPoints] of [['touchStart', [{ x, y }]], ['touchEnd', []]] as const) socket?.send(JSON.stringify({ id: ++id, method: 'Input.dispatchTouchEvent', params: { type, touchPoints } }));
};
export const path = async () => (await evaluate<string>('location.pathname')) ?? 'no page';

// --- The system around the page
/** The app in front: its package. */
export const front = () => shell('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[^\n]*? ([\w.]+)\/[\w.$]+/)?.[1] ?? 'unknown';
export const press = async (wait = 1300) => { shell('input keyevent KEYCODE_BACK'); await sleep(wait); };
/** The app left by back: not in front, and not ended either. */
export const isLeft = () => front() !== APP && /^\d+$/.test(shell(`pidof ${APP}`));
export const logcat = () => shell('logcat -d -s cfop:*');
export async function open(what: string, extras = '') {
  note(what, shell(`am start -W -n ${APP}/.MainActivity ${extras}`).match(/TotalTime: \d+/)?.[0] ?? 'no time');
  await attach();
}
export const stop = () => shell(`am force-stop ${APP}`);
/** Drawn, and React has it. */
export const TOP = `location.pathname === '/' && document.querySelector('a[href="/pll/"], a[href="/pll"]')`;
export const restart = async (what: string, extras = '') => { stop(); await open(what, extras); await until(`document.querySelector('main')?.innerText.trim()`, 25_000); await sleep(1500); };

export interface Button { text: string; id: string; at: Place }
/** What the system's own screens show, for the pages know nothing of them. */
export function screen(): { text: string; buttons: Button[] } {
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
export async function answer(ids: RegExp): Promise<string | null> {
  for (let tries = 0; tries < 8; tries++, await sleep(700)) {
    const button = screen().buttons.find(({ id: name }) => ids.test(name));
    if (!button) continue;
    shell(`input tap ${button.at[0]} ${button.at[1]}`);
    await sleep(1500);
    return button.text;
  }
  return null;
}
export const ALLOW = /^permission_allow_(foreground_only_)?button$/;
export const DENY = /^permission_deny(_and_dont_ask_again)?_button$/;
export const asked = () => /permissioncontroller|packageinstaller/.test(front());

/** The lightness (0 to 255) of the screen's points between two heights, from the picture itself, every `step`th. */
export function lightness(from: number, to: number, step = 1): number[] {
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
export async function seen(ms = 20_000): Promise<number | null> {
  const from = Date.now();
  while (Date.now() - from < ms) {
    const lights = lightness(200, 1000, 4);
    const ground = lights[0];
    if (lights.filter((light) => Math.abs(light - ground) > 60).length > lights.length / 200) return Date.now() - from;
    await sleep(300);
  }
  return null;
}

export function finish(): never {
  note('memory', shell(`dumpsys meminfo ${APP}`).match(/TOTAL(?: PSS)?:?\s+\d+/)?.[0] ?? 'unknown');
  const crashes = shell('logcat -d -b crash');
  check('no crash of the app', !crashes.includes(APP), crashes.slice(0, 1500));
  note(`${passed} checks passed, ${failed.length} failed`);
  for (const what of failed) note(`  ${what}`);
  socket?.close();
  process.exit(failed.length > 0 ? 1 : 0);
}
