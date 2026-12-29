// Android's back button and gesture (lib/android-back.ts, lib/back-stack.ts):
// what is open closes, the last opened first, then nothing while a solve is
// timed or a finger holds, then the page before, and on the top page the app is
// left. Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-android-back.mts
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(`data:text/javascript,${encodeURIComponent(`
  const app = 'data:text/javascript,' + encodeURIComponent('export const App = globalThis.__app;');
  export async function resolve(specifier, context, next) {
    if (specifier === '@capacitor/app') return { url: app, shortCircuit: true };
    return next(specifier, context);
  }
`)}`);

let did: string[] = [];
let press: (event: { canGoBack: boolean }) => void = () => {};
const location = { pathname: '/' };
let up: { pathname: string; search: string } | null = null;
Object.assign(globalThis, {
  __app: {
    minimizeApp: async () => { did.push('leave'); },
    addListener: async (_name: string, listener: typeof press) => { press = listener; },
  },
  window: { location, history: { back: () => did.push('back') } },
  document: { querySelector: () => up },
});
const { startAndroidBack, setBackRouter } = await import('@/lib/android-back');
const { backHeld, holdBack, openLayer } = await import('@/lib/back-stack');
await startAndroidBack();
setBackRouter((href) => did.push(`to ${href}`));
const back = (pathname: string, canGoBack = true) => {
  did = [];
  location.pathname = pathname;
  press({ canGoBack });
  return did.join();
};

// The top page: left, even with pages behind it; in its other languages and with the account dialog too.
for (const path of ['/', '/account', '/account/', '/ja', '/ja/', '/zh-hant/']) assert.equal(back(path), 'leave', path);
// Elsewhere: the page before.
for (const path of ['/pll/', '/ja/pll/Aa/', '/solve/cfop/']) assert.equal(back(path), 'back', path);
// The app opened on this page: up, in place of it.
up = { pathname: '/pll/', search: '' };
assert.equal(back('/pll/Aa/', false), 'to /pll/');
up = { pathname: '/ja/solve/cfop/records/', search: '?a=1' };
assert.equal(back('/solve/cfop/records/detail/', false), 'to /solve/cfop/records/?a=1');
up = null;
assert.equal(back('/contact/', false), 'to /');

// What is open closes first, the last opened before the others, and only it.
const closed: string[] = [];
const dialog = openLayer({ close: () => closed.push('dialog') });
const menu = openLayer({ close: () => { closed.push('menu'); menu(); } });
assert.equal(back('/'), '');
assert.deepEqual(closed, ['menu']);
assert.equal(back('/pll/'), '');
assert.deepEqual(closed, ['menu', 'dialog']);
dialog();
menu();
assert.equal(back('/pll/'), 'back', 'closed twice does no harm');
// An app too old to use is left, wherever it stands.
const required = openLayer('leave');
assert.equal(back('/pll/'), 'leave');
required();

// Timed, or a finger down: what lies over the timer closes, and no page is left.
const timed = holdBack();
const finger = holdBack();
const open = openLayer({ close: () => { closed.push('over the timer'); open(); } });
assert.equal(back('/solve/cfop/'), '');
assert.equal(closed.at(-1), 'over the timer');
for (const path of ['/', '/solve/cfop/']) assert.equal(back(path), '', path);
finger();
finger();
assert.ok(backHeld(), 'let go twice counts once');
assert.equal(back('/solve/cfop/'), '');
timed();
assert.equal(back('/solve/cfop/'), 'back');

console.log("Android's back: what is open, then nothing while timed, then the page before, and out from the top page.");
