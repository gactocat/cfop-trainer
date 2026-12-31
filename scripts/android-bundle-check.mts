// Run with Node 24 and Java, after a release build (docs/android.md, A build for Google Play):
// node scripts/android-bundle-check.mts <the bundle, .aab> <its versionCode> [--internal | --release]
//
// What Google Play reads in the app bundle, and what must not be in it: the
// package, its number and name, the Android versions, that a device without
// Bluetooth or location may have it, that it cannot be debugged, its
// signature, and no address or key of a server but the site's public ones the
// build was given (the NEXT_PUBLIC_ variables of accounts and PostHog's key, set
// here too).
// `--internal`: a build for the internal test, signed with the upload key and
// with the smart cube's trial log. `--release`: one for people outside it, signed
// with the same key, without the log and named by its version alone. Without either:
// a release made to look at, signed with any other key.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundletool } from './bundletool.mts';

const [bundle, code, option] = process.argv.slice(2);
if (option && !['--internal', '--release'].includes(option)) throw new Error(`${option}: --internal, --release or neither`);
const internal = option === '--internal', signed = !!option;
/** The version as people see it, from where it is set. */
const VERSION = readFileSync(join(import.meta.dirname, '../android/app/build.gradle'), 'utf8').match(/^def releaseVersion = '(\d+(?:\.\d+){1,2})'$/m)![1];
/** The upload key's certificate, as Play Console shows it (App signing). Not a secret. */
const UPLOAD_CERTIFICATE = 'BC:AD:32:24:9D:74:09:02:25:98:47:73:57:5C:99:22:EA:A2:06:8E:32:DD:78:65:64:1E:E6:CD:33:28:9A:FA';

const failed: string[] = [];
function check(what: string, ok: unknown, seen: unknown = '') {
  if (!ok) failed.push(what);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${seen === '' ? '' : `: ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`}`);
}
const run = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 256e6 });

await bundletool('validate', `--bundle=${bundle}`);
const manifest = await bundletool('dump', 'manifest', `--bundle=${bundle}`);
const is = (name: string, value: string) => check(`${name} is ${value}`, manifest.includes(`${name}="${value}"`), manifest.match(new RegExp(`[^:\\s]*${name.split(':').at(-1)}="[^"]*"`))?.[0] ?? 'missing');
is('package', 'com.gactocat.cfoptrainer');
is('android:versionCode', code);
is('android:versionName', internal ? `${VERSION}-internal.${code}` : VERSION);
is('android:minSdkVersion', '29');
is('android:targetSdkVersion', '36');
check('it cannot be debugged', !/android:debuggable="true"/.test(manifest));
check('it asks no server without TLS (a debug app may)', !/networkSecurityConfig|usesCleartextTraffic="true"/.test(manifest));
const features = manifest.match(/<uses-feature[^>]*>/g) ?? [];
check('no hardware is required', features.length >= 5 && features.every((feature) => feature.includes('android:required="false"')), features.map((feature) => feature.match(/name="android\.hardware\.([^"]*)"/)?.[1] ?? feature));
const permissions = (manifest.match(/<uses-permission[^>]*>/g) ?? []).map((line) => `${line.match(/name="(?:android\.permission\.)?([^"]*)"/)?.[1]}${line.match(/maxSdkVersion="(\d+)"/)?.[1].replace(/^/, ' up to ') ?? ''}`);
const KNOWN = /^(INTERNET|BLUETOOTH up to 30|BLUETOOTH_ADMIN up to 30|BLUETOOTH_SCAN|BLUETOOTH_CONNECT|ACCESS_(COARSE|FINE)_LOCATION up to 30|VIBRATE|ACCESS_NETWORK_STATE|com\.gactocat\.cfoptrainer\.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION)$/;
check('it asks for these permissions and no other', permissions.every((permission) => KNOWN.test(permission)), permissions);

check('the signature holds', /jar verified/.test(run('jarsigner', '-verify', bundle)));
const certificate = run('keytool', '-printcert', '-jarfile', bundle).match(/SHA256: ([0-9A-F:]+)/)?.[1];
check(signed ? 'it is signed with the upload key' : 'it is not signed with the upload key', (certificate === UPLOAD_CERTIFICATE) === signed, certificate);

// --- What is in its files
const folder = mkdtempSync(join(tmpdir(), 'bundle-'));
run('unzip', '-q', bundle, '-d', folder);
const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(folder, name)).isFile());
const all = files.map((name) => ({ name, text: readFileSync(join(folder, name), 'latin1') }));
rmSync(folder, { recursive: true });
/** Names of hosts alone stand in the libraries' own code (supabase-js, posthog-js); an address or a key does not, but this one: what auth-js goes by when given no address. */
const OF_A_LIBRARY = '{url:"http://localhost:9999",storageKey:"supabase.auth.token"';
const NEVER: [string, RegExp][] = [
  ['an address on the machine it was built on', /https?:\/\/(127\.0\.0\.1|localhost)|127\.0\.0\.1:\d/],
  ['a Supabase project\'s address', /https:\/\/[a-z0-9]{20}\.supabase\.(co|in)/],
  ['a Supabase key', /sb_(publishable|secret)_[A-Za-z0-9_-]{8,}/],
  ['a token', /eyJ[A-Za-z0-9_-]{15,}\.eyJ|gh[pousr]_[A-Za-z0-9]{30}|github_pat_/],
  ['a PostHog key', /ph[cx]_[A-Za-z0-9]{20,}/],
  ['a Google key or client', /AIza[A-Za-z0-9_-]{30}|\d{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a webhook', /discord(app)?\.com\/api\/webhooks|hooks\.slack\.com/],
  ['a path of the build machine', /\/home\/runner\/|\/Users\/[a-z]/],
];
const GIVEN = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID', 'NEXT_PUBLIC_POSTHOG_KEY'].map((name) => ({ name, value: (process.env[name] ?? '').trim() }));
const [address, key, client, reports] = GIVEN.map(({ value }) => value);
check('the settings of accounts are all given or none', !!address === !!key && (!!address || !client) && (!client || process.env.NEXT_PUBLIC_AUTH_GOOGLE === '1'), GIVEN.slice(0, 3).map(({ name, value }) => `${name} ${value ? 'given' : 'not given'}`));
// The project key alone, which only takes events: a personal one (phx_) reads them.
if (signed || reports) check('it has the key its errors are sent with', reports.startsWith('phc_'), reports ? 'given' : 'not given');
// The publishable key alone: a secret one here would be in every phone.
if (key) check('the key is a publishable one', key.startsWith('sb_publishable_') || /"role":"anon"/.test(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString()));
for (const { name, value } of GIVEN) if (value) check(`${name} is in the pages`, all.some(({ text }) => text.includes(value)));
/** A file without what is meant to be in it. */
const rest = (text: string) => GIVEN.reduce((left, { value }) => (value ? left.replaceAll(value, '') : left), text.replace(OF_A_LIBRARY, ''));
for (const [what, words] of NEVER) {
  const found = all.flatMap(({ name, text }) => rest(text).match(words) ? [name] : []);
  check(`no ${what.replace(/^an? /, '')} in ${files.length} files`, found.length === 0, found.slice(0, 5));
}
const kept = files.filter((name) => /\.(jks|keystore|env|pem|p12)$/.test(name));
check('no keystore or env file', kept.length === 0, kept);
// The build leaves an empty one beside its runtime.
const maps = all.filter(({ name, text }) => name.endsWith('.map') && !/^\{\s*"version": 3,\s*"sources": \[\],\s*"sections": \[\]\s*\}\s*$/.test(text)).map(({ name }) => name);
check('no source map with anything in it', maps.length === 0, maps);
const log = all.some(({ text }) => text.includes('CubeTrialLog'));
check(internal ? 'the smart cube\'s trial log is there' : 'no trial log', log === internal);
check('no native libraries (nothing to align to 16 KB pages)', !files.some((name) => name.endsWith('.so')));

console.log(`${bundle}: ${(statSync(bundle).size / 1e6).toFixed(1)} MB, ${failed.length === 0 ? 'as it should be' : `${failed.length} checks failed`}`);
process.exit(failed.length > 0 ? 1 : 0);
