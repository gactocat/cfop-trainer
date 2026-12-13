// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-native-errors.mts
//
// The iOS app's error reports (lib/native-error-tracking.ts): sent from 1.1
// on only, redacted as the website's, the app's own URLs without queries.
import assert from 'node:assert/strict';
import { versionAtLeast } from '@/lib/app-version';
import { ERRORS_FROM_VERSION, exceptionProperties } from '@/lib/native-error-tracking';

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

console.log('verify-native-errors: ok');
