// Where the video reader's networks may be, and where they are not
// (docs/video-solve.md). They may never be in the repository, the website,
// TestFlight or the App Store: their training data's licences do not allow
// it. They come in only by naming their folder in CFOP_VIDEO_MODELS while
// building the iOS app on this machine.
//
// As a script, `node scripts/video-models.mjs [folder or file ...]` fails
// when one is found, whatever it is called: a network is known by how it
// starts. With none named it looks through what git keeps, `public` and,
// unless CFOP_VIDEO_MODELS is set (they are that build's), the website's and
// the iOS app's builds.
import { execFileSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';

export const MODELS_VARIABLE = 'CFOP_VIDEO_MODELS';
const MODELS = ['quad.onnx', 'cell.onnx'];
/** What a build without the networks must not have either: nothing would use it. */
const RUNTIME = 'ort-wasm-simd-threaded.wasm';

/** The folder named in the environment, checked; null when none is. */
export function modelsFolder() {
  const folder = process.env[MODELS_VARIABLE];
  if (!folder) return null;
  for (const name of MODELS) if (!existsSync(join(folder, name))) throw new Error(`${MODELS_VARIABLE}: no ${name} in ${folder}`);
  return folder;
}

/** Puts the networks and the runtime where reader-client.ts looks for them. */
export function copyModels(folder, out) {
  const to = join(out, 'video-reader');
  mkdirSync(to, { recursive: true });
  for (const name of MODELS) copyFileSync(join(folder, name), join(to, name));
  copyFileSync(createRequire(import.meta.url).resolve(`onnxruntime-web/${RUNTIME}`), join(to, 'ort.wasm'));
}

function startOf(file) {
  const bytes = Buffer.alloc(256);
  const handle = openSync(file, 'r');
  try { return bytes.subarray(0, readSync(handle, bytes)); } finally { closeSync(handle); }
}

/** Why a file may not be in a normal build; null when it may. */
function unwanted(file) {
  const name = basename(file).toLowerCase();
  if (/\.(onnx|ort|pt|pth|mlmodel|mlpackage|tflite)$/.test(name)) return 'a network';
  if (/^ort[.-].*wasm/.test(name)) return "the networks' runtime";
  // An ONNX file: its format's version, then who wrote it ("pytorch", ...).
  const start = startOf(file);
  if (start[0] === 0x08 && start[2] === 0x12 && start.subarray(3, 32).toString('latin1').match(/pytorch|onnx|skl2onnx|tf2onnx/i)) return 'a network';
  return null;
}

function filesIn(path) {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => (
    entry.isDirectory() ? filesIn(join(path, entry.name)) : entry.isFile() ? [join(path, entry.name)] : []
  ));
}

/** Throws when a network is in any of these. */
export function checkNoModels(paths) {
  const files = paths.flatMap(filesIn);
  const found = files.map((file) => [file, unwanted(file)]).filter(([, why]) => why);
  if (found.length) throw new Error(`The video reader's networks must not be here:\n${found.map(([file, why]) => `  ${file}: ${why}`).join('\n')}`);
  return files.length;
}

if (import.meta.filename === process.argv[1]) {
  const named = process.argv.slice(2);
  const builds = process.env[MODELS_VARIABLE] ? [] : ['.next/static', '.next/server', 'out', 'ios/App/App/public'];
  const paths = named.length ? named : [...builds, 'public',
    ...execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter((file) => file && existsSync(file))];
  try {
    console.log(`video-models: none in ${checkNoModels(paths)} files`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
