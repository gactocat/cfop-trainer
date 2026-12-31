// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-app-update.mts
//
// The apps' update check (lib/app-update.ts, lib/app-version.ts): versions
// compared as numbers, the config read only when it is as written, the update
// required below the minimum, a newer version told once, nothing otherwise.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAppConfig, updateNotice } from '@/lib/app-update';
import { compareVersions, isVersion, versionAtLeast } from '@/lib/app-version';

assert.ok(compareVersions('1.0', '1.1') < 0);
assert.ok(compareVersions('1.10', '1.9') > 0, 'numbers, not text');
assert.equal(compareVersions('1.0', '1.0.0'), 0);
assert.ok(compareVersions('1.0.1', '1.0') > 0);
assert.ok(compareVersions('2', '1.9.9') > 0);
assert.ok(isVersion('1.0') && isVersion('1.0.1') && !isVersion('1.0-beta') && !isVersion('') && !isVersion(1));
assert.ok(versionAtLeast('1.1', '1.1') && versionAtLeast('1.2', '1.1') && !versionAtLeast('1.0', '1.1'));
assert.ok(!versionAtLeast('', '1.1') && !versionAtLeast('junk', '1.1'));

// The config.
const config = { minimumVersion: '1.0', latestVersion: '1.2' };
assert.deepEqual(parseAppConfig({ ios: config }, 'ios'), config);
// Each app goes by its own part: the other's minimum must never close it off.
const other = { minimumVersion: '2.0', latestVersion: '2.1' };
assert.deepEqual(parseAppConfig({ ios: config, android: other }, 'ios'), config);
assert.deepEqual(parseAppConfig({ ios: config, android: other }, 'android'), other);
assert.equal(parseAppConfig({ ios: other }, 'android'), null, 'no part of its own, nothing asked');
for (const broken of [null, 'x', [], {}, { ios: null }, { ios: { minimumVersion: '1.0' } }, { ios: { minimumVersion: 1, latestVersion: '1.0' } }, { ios: { minimumVersion: '1.0', latestVersion: 'latest' } }]) {
  assert.equal(parseAppConfig(broken, 'ios'), null, JSON.stringify(broken));
}
// The file on cfop.app closes no version off, and tells the latest one nothing.
for (const platform of ['ios', 'android'] as const) {
  const shipped = parseAppConfig(JSON.parse(readFileSync('public/app-config.json', 'utf8')), platform);
  assert.ok(shipped, platform);
  assert.notEqual(updateNotice('1.0', shipped, null)?.kind, 'required', `the shipped config closes ${platform}'s 1.0 off`);
  assert.equal(updateNotice(shipped.latestVersion, shipped, null), null, `the shipped config tells ${platform}'s latest version of an update`);
}
// Nor asks for a version of the Android app that was never made (docs/android.md, For the closed test).
const made = readFileSync('android/app/build.gradle', 'utf8').match(/^def releaseVersion = '([^']*)'$/m)?.[1] ?? '';
assert.ok(versionAtLeast(made, parseAppConfig(JSON.parse(readFileSync('public/app-config.json', 'utf8')), 'android')!.latestVersion), `the Android app is at ${made}`);

// What shows.
assert.deepEqual(updateNotice('1.0', { minimumVersion: '1.1', latestVersion: '1.1' }, null), { kind: 'required' });
assert.deepEqual(updateNotice('1.0', { minimumVersion: '1.1', latestVersion: '1.2' }, '1.2'), { kind: 'required' }, 'required whatever was closed');
assert.deepEqual(updateNotice('1.1', config, null), { kind: 'available', version: '1.2' });
assert.equal(updateNotice('1.1', config, '1.2'), null, 'once per version');
assert.deepEqual(updateNotice('1.1', { minimumVersion: '1.0', latestVersion: '1.3' }, '1.2'), { kind: 'available', version: '1.3' }, 'a later version is told again');
assert.equal(updateNotice('1.2', config, null), null, 'up to date');
assert.equal(updateNotice('1.3', config, null), null, 'newer than the config');
assert.equal(updateNotice('1.0', null, null), null, 'no config, nothing');
assert.equal(updateNotice('', { minimumVersion: '9.0', latestVersion: '9.0' }, null), null, 'unknown version, nothing');

console.log('verify-app-update: ok');
