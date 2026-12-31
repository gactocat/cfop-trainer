// Run with Node 24, Java and an emulator running, by android-internal.yml:
// node scripts/android-play-check.mts <folder with two sets of APKs, <versionCode>.apks> <folder for the pictures> --internal|--release
//
// The app as Google Play hands it out, from its bundle (docs/android.md, A
// build for Google Play): installed, one solve timed, closed, the solve among
// the records, and there still after an update to a later version. A release
// cannot be looked into, so all is read and pressed from the system's side,
// as a screen reader has it. Fails at the end when any check did.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { bundletool } from './bundletool.mts';

const [SETS, OUT, option] = process.argv.slice(2);
const APP = 'com.gactocat.cfoptrainer';
mkdirSync(OUT, { recursive: true });
const [first, later] = readdirSync(SETS).flatMap((name) => name.match(/^(\d+)\.apks$/)?.[1] ?? []).map(Number).sort((a, b) => a - b);

const adb = (...args: string[]) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64e6, timeout: 120_000 });
const shell = (command: string) => { try { return adb('shell', command).trim(); } catch (error) { return `failed: ${String(error).slice(0, 200)}`; } };
const started = Date.now();
const note = (what: string, seen: unknown = '') => {
  const line = `[${((Date.now() - started) / 1000).toFixed(1)}] ${what}${seen === '' ? '' : `: ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`}`;
  console.log(line);
  appendFileSync(join(OUT, 'notes.txt'), `${line}\n`);
};
const failed: string[] = [];
function check(what: string, ok: unknown, seen: unknown = '') {
  if (!ok) failed.push(what);
  note(`${ok ? 'ok  ' : 'FAIL'} ${what}`, seen);
}
let count = 0;
const shot = (name: string) => writeFileSync(join(OUT, `${String(++count).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6, timeout: 60_000 }));

interface Part { words: string; at: [number, number]; height: number }
/** What is on the screen: its words, those said to a screen reader too, each with its middle. */
function screen(): Part[] {
  shell('rm -f /sdcard/view.xml; uiautomator dump /sdcard/view.xml');
  return (shell('cat /sdcard/view.xml').match(/<node [^>]*>/g) ?? []).flatMap((node) => {
    const of = (name: string) => (node.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? '').replace(/&#10;/g, '\n').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&');
    const [left, top, right, bottom] = (of('bounds').match(/\d+/g) ?? []).map(Number);
    const at: [number, number] = [Math.round((left + right) / 2), Math.round((top + bottom) / 2)];
    // Some WebViews give a link its address's last word as its text, and its name beside it.
    return [...new Set([of('text'), of('content-desc')])].filter(Boolean).map((words) => ({ words, at, height: bottom - top }));
  });
}
async function find(words: RegExp, ms = 30_000): Promise<Part | null> {
  let seen: Part[] = [];
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) {
    seen = screen();
    const part = seen.find((one) => one.height > 0 && words.test(one.words));
    if (part) return part;
  }
  note(`${words} is not on the screen`, seen.map((one) => one.words).join(' | ').slice(0, 800));
  return null;
}
async function tap(words: RegExp) {
  const part = await find(words);
  if (!part) throw new Error(`nothing to press: ${words}`);
  shell(`input tap ${part.at[0]} ${part.at[1]}`);
  await sleep(1500);
}
/** Whether the screen is black but for the system's own signs: a window open but not drawn. */
function black(): boolean {
  const raw = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 128e6, timeout: 60_000 });
  const width = raw.readUInt32LE(0);
  const height = raw.readUInt32LE(4);
  const start = raw.length - width * height * 4;
  let dark = 0;
  let all = 0;
  for (let at = start; at + 4 <= raw.length; at += 4 * 97, all += 1) if (raw[at] < 8 && raw[at + 1] < 8 && raw[at + 2] < 8) dark += 1;
  return dark / all > 0.9;
}
/** The page can be read by a screen reader and pressed by no finger while its window is black. */
async function drawn(what: string) {
  const from = Date.now();
  while (black() && Date.now() - from < 20_000) await sleep(300);
  const never = black();
  check(`${what} is drawn`, !never, `${((Date.now() - from) / 1000).toFixed(1)} s`);
  if (never) throw new Error(`${what} is black`);
}
/** After a failure: the windows and layers as they are, and whether the system's own settings are drawn. */
async function tell() {
  for (const [name, command] of [['windows', 'dumpsys window -a'], ['layers', 'dumpsys SurfaceFlinger'], ['touches', 'dumpsys input'], ['transitions', 'dumpsys activity service SystemUIService WMShell']])
    writeFileSync(join(OUT, `went-wrong-${name}.txt`), shell(command));
  const app = black();
  shell('am start -W -a android.settings.SETTINGS'); await sleep(4000);
  note(`the app's screen is ${app ? 'black' : 'drawn'}, the system's settings over it ${black() ? 'black too' : 'drawn'}`);
  shot('settings');
}
const open = () => note('opened', shell(`am start -W -n ${APP}/.MainActivity`).match(/TotalTime: \d+/)?.[0] ?? 'no time');
const installed = () => shell(`dumpsys package ${APP}`);
function finish(): never {
  const crashes = shell('logcat -d -b crash');
  check('no crash of the app', !crashes.includes(APP), crashes.slice(0, 1500));
  note(failed.length === 0 ? 'every check passed' : `${failed.length} checks failed: ${failed.join('; ')}`);
  process.exit(failed.length > 0 ? 1 : 0);
}

try {
  shell('settings put system screen_off_timeout 1800000');
  note('Android', `${shell('getprop ro.build.version.release')} (API ${shell('getprop ro.build.version.sdk')}), ${shell('dumpsys webviewupdate').match(/Current WebView package[^\n]*/)?.[0]}`);
  await bundletool('install-apks', `--apks=${join(SETS, `${first}.apks`)}`);
  const files = shell(`pm path ${APP}`).split('\n').map((line) => line.trim().split('/').at(-1));
  check('installed as a set of APKs, those for this device', files.length > 1, files);
  const is = installed();
  const named = option === '--release' ? /versionName=\d+(\.\d+){1,2}\s/ : new RegExp(`versionName=\\d+(\\.\\d+){1,2}-internal\\.${first}\\s`);
  check('its number and name', is.includes(`versionCode=${first} minSdk=29 targetSdk=36`) && named.test(is), is.match(/version(Code|Name)=[^\n]*/g));
  check('it cannot be debugged', !/flags=\[[^\]]*DEBUGGABLE/.test(is), is.match(/ flags=\[[^\]]*\]/)?.[0]);

  open();
  check('the top page is there', await find(/^Full( solve)?$/i));
  await drawn('the top page');
  shot('top');
  await tap(/^Full( solve)?$/i);
  const move = await find(/^[RLUDFB]['’2]?( |$)/);
  if (!move) throw new Error('no scramble');
  await sleep(1500);
  shot('scramble');
  const hold = ({ at }: Part) => shell(`input swipe ${at[0]} ${at[1]} ${at[0]} ${at[1]} 1200`);
  // The round button alone starts, and is where it was in the inspection.
  hold(move); await sleep(1500);
  const button = await find(/^Tap to inspect$/);
  check('a finger held on the scramble starts nothing', button);
  if (!button) throw new Error('no round button');
  check('no key is named', !screen().some((one) => /\bSpace\b/.test(one.words)));
  hold(button); await sleep(1500);
  shot('inspection');
  hold(button); await sleep(2500);
  shot('timed');
  shell(`input tap ${move.at[0]} ${move.at[1] + 300}`); await sleep(2000);
  shot('result');
  check('one solve is timed', await find(/\d*\.\d{3}/));
  check('and its result is there', await find(/^Try again$/));
  shell('input keyevent KEYCODE_BACK'); await sleep(1500);
  await tap(/^Full( solve)?$/i);
  // Its scramble is there: the header is its own, not the top page's any more.
  if (!await find(/^[RLUDFB]['’2]?( |$)/)) throw new Error('no scramble again');
  await tap(/^Stats$/i);
  /** Stats shows the solve's time, in its figures and among its solves; there is no other on a fresh install. */
  const TIME = /(?:^|\s)(\d{1,2}\.\d{3})(?=\s|$)/;
  const time = (await find(TIME))?.words.match(TIME)?.[1];
  check('it is among the records', time && Number(time) > 1 && Number(time) < 60, time);
  if (!time) throw new Error('no record');
  const row = new RegExp(`(^|\\s)${time.replace('.', '\\.')}(\\s|$)`);
  shot('records');

  shell('input keyevent KEYCODE_HOME'); await sleep(1500);
  shell(`am force-stop ${APP}`); await sleep(1000);
  open();
  check('closed and opened again: the record is there', await find(row));
  shot('opened-again');

  await bundletool('install-apks', `--apks=${join(SETS, `${later}.apks`)}`);
  check('updated to the later version', installed().includes(`versionCode=${later} `), installed().match(/versionCode=\d+/)?.[0]);
  open();
  check('after the update: the record is there', await find(row));
  shot('after-update');
} catch (error) {
  shot('went-wrong');
  check('it went through', false, String(error).slice(0, 500));
  await tell().catch((why) => note('nothing more to tell', String(why).slice(0, 200)));
}
finish();
