// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-native-errors.mts
//
// The apps' error reports (lib/native-error-tracking.ts): the iOS app's from 1.1
// on only, redacted as the website's, the app's own URLs without queries;
// besides them only a smart cube's connection or failure. What leaves the
// apps is read in verify-app-errors.mts.
import assert from 'node:assert/strict';
import { versionAtLeast } from '@/lib/app-version';
import { ERRORS_FROM_VERSION, NATIVE_EVENTS, exceptionProperties, trackNativeCubeEvent } from '@/lib/native-error-tracking';

assert.equal(ERRORS_FROM_VERSION, '1.1');
assert.ok(!versionAtLeast('1.0', ERRORS_FROM_VERSION), '1.0 sends nothing');
assert.ok(versionAtLeast('1.1', ERRORS_FROM_VERSION) && versionAtLeast('1.1.1', ERRORS_FROM_VERSION) && versionAtLeast('2.0', ERRORS_FROM_VERSION));

const id = '123e4567-e89b-12d3-a456-426614174000';
const out = exceptionProperties({
  $current_url: `capacitor://localhost/solve/cfop/records/detail/?id=${id}`,
  $pathname: '/solve/cfop/records/detail/',
  $referrer: 'capacitor://localhost/',
  $app_version: '1.1',
  $exception_list: [{
    type: 'Error',
    value: `failed for a@b.co with ${id} on GAN12345 AB:CD:EF:12:34:56 at capacitor://localhost/s/?d=secret`,
    stacktrace: { frames: [{ filename: 'capacitor://localhost/_next/static/chunks/app.js', lineno: 1 }] },
  }],
});
const text = JSON.stringify(out);
for (const leak of ['a@b.co', id, 'GAN12345', 'AB:CD:EF:12:34:56', 'secret', '?id=', '?d=']) assert.ok(!text.includes(leak), `no ${leak}`);
assert.equal(out.$current_url, 'capacitor://localhost/solve/cfop/records/detail/');
assert.equal(out.$referrer, undefined);
assert.equal(out.$app_version, '1.1');
const exception = (out.$exception_list as { value: string; stacktrace: { frames: { filename: string }[] } }[])[0];
assert.match(exception.value, /\[email\].*\[id\].*\[cube\].*\[mac\]/);
assert.equal(exception.stacktrace.frames[0].filename, 'capacitor://localhost/_next/static/chunks/app.js', 'script files kept to map to source');

// The only events the app sends.
assert.deepEqual([...NATIVE_EVENTS], ['$exception', 'smart_cube_connected', 'smart_cube_connect_failed']);
// A smart cube event keeps its brand, model and stage; its page URL loses the query.
const cube = exceptionProperties({ brand: 'gan', model: 'GANi4', stage: 'not_found', platform: 'ios', $current_url: `capacitor://localhost/pll/random/?x=${id}` });
assert.deepEqual([cube.brand, cube.model, cube.stage, cube.platform], ['gan', 'GANi4', 'not_found', 'ios']);
assert.equal(cube.$current_url, 'capacitor://localhost/pll/random/');
// The Android app's pages are https://localhost: theirs lose the query too, and nobody else's address is touched.
const android = exceptionProperties({ $current_url: `https://localhost/solve/cfop/records/detail/?id=${id}`, message: 'at https://localhost/s/?d=secret and https://localhost.example/a?b=c' });
assert.equal(android.$current_url, 'https://localhost/solve/cfop/records/detail/');
assert.ok(!JSON.stringify(android).includes('secret') && !JSON.stringify(android).includes(id));
// Before tracking has started (iOS below 1.1, or no key), a cube event goes nowhere and does not throw.
trackNativeCubeEvent('smart_cube_connected', { brand: 'gan', model: 'GANi4' });

console.log('verify-native-errors: ok');
