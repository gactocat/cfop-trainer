// Run with Node 24 and Java: node scripts/android-apks.mts <bundle.aab> <to.apks> <keystore>
//
// The APKs Google Play would make of an app bundle, one set for every device,
// signed with a key made for this run (alias run, password of-this-run).
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { bundletool } from './bundletool.mts';

const [bundle, to, keystore] = process.argv.slice(2);
mkdirSync(dirname(to), { recursive: true });
await bundletool('build-apks', `--bundle=${bundle}`, `--output=${to}`, `--ks=${keystore}`, '--ks-key-alias=run', '--ks-pass=pass:of-this-run', '--key-pass=pass:of-this-run');
