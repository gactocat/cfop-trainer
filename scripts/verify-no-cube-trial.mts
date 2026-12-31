// Run after an app build: node scripts/verify-no-cube-trial.mts out [--there]
//
// The Android trial build's log of a smart cube (lib/smart-cube/cube-trial.ts)
// names devices nearby and MACs. It must be in no build but the one made for
// it: nothing of it is in the files given. `--there`: it is, for the trial's own build.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder = 'out', option] = process.argv.slice(2);
/** Words of the log's screen and of its first lines, as they stand in the source. */
const WORDS = ['CubeTrialLog', 'Copy log', 'MACs to try', 'packets: ', 'the cube is lost (', 'the reader does not use', 'solve ended, ms after', 'prepared ahead', 'the result finds ', 'the result’s way, ms after', 'first cube frame begun'];
const scripts = readdirSync(join(folder, '_next'), { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.js'));
if (scripts.length === 0) throw new Error(`No scripts in ${folder}: build the app first (npm run build:ios:web)`);
const all = scripts.map((name) => ({ name, text: readFileSync(join(folder, '_next', name), 'utf8') }));
const found = WORDS.map((word) => ({ word, files: all.filter(({ text }) => text.includes(word)).map(({ name }) => name) }));
const wrong = found.filter(({ files }) => (option === '--there' ? files.length === 0 : files.length > 0));
for (const { word, files } of wrong) console.error(option === '--there' ? `The trial build has no "${word}"` : `"${word}" is in ${files.join(', ')}`);
if (wrong.length > 0) process.exit(1);
console.log(option === '--there' ? 'The trial log is in this build.' : `No trial log in ${scripts.length} scripts.`);
