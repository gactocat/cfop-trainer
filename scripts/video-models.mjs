// Where the video reader's networks and the camera that uses them may be, and
// where they are not (docs/video-solve.md, docs/camera-solve.md). They may never be in the repository, the website,
// TestFlight or the App Store: their training data's licences do not allow
// it. They come in only by naming their folder in CFOP_VIDEO_MODELS while
// building the iOS app on this machine.
//
// As a script, `node scripts/video-models.mjs [folder or file ...]` fails
// when one is found, whatever it is called: a network is known by how it
// starts. The same for the camera's code and its usage text, which only a
// build with the networks has. With none named it looks through what git
// keeps, `public` and the website's and the iOS app's builds; with
// CFOP_VIDEO_MODELS set the app's build is one with the networks, and must
// have all of it. `--with <folder ...>` asks that of the ones named (a built
// App.app).
import { execFileSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';

export const MODELS_VARIABLE = 'CFOP_VIDEO_MODELS';
const MODELS = ['quad.onnx', 'cell.onnx'];
/** What a build without the networks must not have either: nothing would use it. */
const RUNTIME = 'ort-wasm-simd-threaded.wasm';

/** Read by ios/debug.xcconfig when it is there: the camera's code and its usage text. */
const XCCONFIG = 'ios/video-reader.xcconfig';
const CAMERA_TEXT = 'NSCameraUsageDescription';
/** What the page and the app say of the camera only where they have it: its page, its frames' address, its plugin. */
const CAMERA_MARKS = ['camera-solve', 'cfop-camera', 'CameraFramesPlugin', CAMERA_TEXT];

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

/** Lets Xcode build the camera in, or keeps it out. */
export function writeCameraConfig(models) {
  if (!models) return rmSync(XCCONFIG, { force: true });
  writeFileSync(XCCONFIG, `// Written by scripts/build-ios-web.mjs for a build with the video reader's networks. Never in git.
CFOP_READER_CONDITIONS = CFOP_CAMERA
GENERATE_INFOPLIST_FILE = YES
INFOPLIST_KEY_${CAMERA_TEXT} = カメラの前のソルブを読み取ります。映像が iPhone の外に出ることはありません。
`);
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

const marksIn = (file) => {
  const bytes = readFileSync(file);
  return CAMERA_MARKS.filter((mark) => file.includes(mark) || bytes.includes(mark));
};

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

/** Throws when the camera is in any of these builds. The server's source maps hold the public source, and nobody is sent them. */
export function checkNoCamera(paths) {
  const found = paths.flatMap(filesIn).filter((file) => !(file.includes('.next/server') && file.endsWith('.map'))).map((file) => [file, marksIn(file)]).filter(([, marks]) => marks.length);
  if (existsSync(XCCONFIG)) found.push([XCCONFIG, [CAMERA_TEXT]]);
  if (found.length) throw new Error(`Only a build with the video reader's networks may have the camera:\n${found.map(([file, marks]) => `  ${file}: ${marks.join(', ')}`).join('\n')}`);
}

/** Throws when a build made with the networks lacks one, their runtime or any of these marks of the camera. */
function checkAll(paths, marks) {
  const files = paths.flatMap(filesIn);
  const has = new Set(files.flatMap(marksIn));
  const missing = [...[...MODELS, 'ort.wasm'].filter((name) => !files.some((file) => basename(file) === name)), ...marks.filter((mark) => !has.has(mark))];
  if (missing.length) throw new Error(`${paths.join(', ')}: a build with the video reader's networks lacks ${missing.join(', ')}`);
}

if (import.meta.filename === process.argv[1]) {
  const named = process.argv.slice(2);
  const models = Boolean(process.env[MODELS_VARIABLE]);
  try {
    if (named[0] === '--with') {
      checkAll(named.slice(1), CAMERA_MARKS.slice(2));
      console.log('video-models: the networks and the camera are in it');
    } else if (named.length) {
      const count = checkNoModels(named);
      checkNoCamera(named);
      console.log(`video-models: none in ${count} files`);
    } else {
      const website = ['.next/static', '.next/server'], app = ['out', 'ios/App/App/public'];
      const kept = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter((file) => file && existsSync(file));
      if (kept.includes(XCCONFIG)) throw new Error(`${XCCONFIG} must not be in git`);
      const count = checkNoModels([...(models ? [] : [...website, ...app]), 'public', ...kept]);
      if (models) {
        for (const folder of app) checkAll([folder], CAMERA_MARKS.slice(0, 2));
        if (!marksIn(XCCONFIG).includes(CAMERA_TEXT)) throw new Error(`${XCCONFIG} lacks the camera's usage text`);
      } else checkNoCamera([...website, ...app, 'public', ...kept.filter((file) => /\.(plist|strings|xcconfig)$/.test(file))]);
      console.log(`video-models: none in ${count} files${models ? '; the app build has them, and the camera' : ''}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
