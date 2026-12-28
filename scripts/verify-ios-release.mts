// Run with Node 24 before the iOS app is archived, on the web files `npm run
// ios:sync` made, or on a built App.app (it then reads its Info.plist too):
// node scripts/verify-ios-release.mts [ios/App/App/public | <path>/App.app]
//
// What a build for the App Store must have (the settings of .env.local, which
// it is easily made without: docs/app-store/submit-1.1.md), and must not: a
// stand-in's address, the camera's code or permission, or any network's
// weights, whose training data's licences do not allow it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ROOT = process.argv[2] ?? 'ios/App/App/public';
assert.ok(existsSync(ROOT), `${ROOT} is not there: run npm run ios:sync first`);
const app = ROOT.replace(/\/$/, '').endsWith('.app');
const WEB = app ? join(ROOT, 'public') : ROOT;
const files = readdirSync(ROOT, { recursive: true, encoding: 'utf8' }).map((name) => join(ROOT, name)).filter((file) => statSync(file).isFile());
const web = files.filter((file) => file.startsWith(WEB));
const code = web.filter((file) => /\.(js|html)$/.test(file)).map((file) => readFileSync(file, 'utf8'));
const has = (pattern: RegExp) => code.some((text) => pattern.test(text));
const problems: string[] = [];
const need = (ok: boolean, problem: string) => { if (!ok) problems.push(problem); };

// --- The settings built in
need(has(/https:\/\/[a-z0-9]{20}\.supabase\.co/), 'no Supabase host: NEXT_PUBLIC_SUPABASE_URL is missing, so there would be no accounts');
need(has(/sb_publishable_|eyJhbGciOi/), 'no Supabase key: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing');
need(has(/["']phc_[A-Za-z0-9]{30,}["']/), 'no PostHog key: NEXT_PUBLIC_POSTHOG_KEY is missing, so the app would send no errors');
need(readFileSync(join(WEB, 'support/index.html'), 'utf8').includes('PublicPage.contactForm'), 'no contact form: NEXT_PUBLIC_INQUIRY_FORM is not 1');
// A value that is not set stays in the code by its name.
for (const name of ['NEXT_PUBLIC_AUTH_GOOGLE', 'NEXT_PUBLIC_AUTH_APPLE']) need(!has(new RegExp(name)), `no ${name.endsWith('APPLE') ? 'Apple' : 'Google'} sign-in: ${name} is missing`);
need(has(/["']\d+-\w+\.apps\.googleusercontent\.com["']/), 'no Google sign-in: NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID is missing');
// 9999 is a default of the Supabase client, never used.
need(!has(/http:\/\/(localhost|127\.0\.0\.1):(?!9999)\d+/), 'an address on this machine is built in: a build for checks, not for the store');
for (const name of ['sw.js', 'app-config.json']) need(!existsSync(join(WEB, name)), `${name} must not be in the app`);

// --- No weights, no camera
const KINDS = new Set(['.html', '.js', '.css', '.txt', '.json', '.map', '.svg', '.png', '.ico', '.woff2', '.webmanifest', '.ts']);
/** A network by its name or by how it starts, whatever it is called: ONNX, TFLite, GGUF, PyTorch or Core ML in a zip, WebAssembly to run it. */
const NETWORK = /\.(onnx|ort|tflite|mlmodelc?|mlpackage|pt|pth|safetensors|gguf|npz|wasm|bin|weights|h5)$/i;
for (const file of files) {
  const start = readFileSync(file).subarray(0, 64);
  const text = start.toString('latin1');
  const network = NETWORK.test(file) || /^(PK\x03\x04|GGUF|\0asm)/.test(text) || text.slice(4, 8) === 'TFL3' || (start[0] === 0x08 && start[2] === 0x12);
  need(!network, `may be a network's weights: ${relative(ROOT, file)}`);
  if (file.startsWith(WEB)) need(KINDS.has(extname(file)), `a kind of file the app has not had: ${relative(ROOT, file)}`);
}
need(!has(/getUserMedia|CameraSolve\.|cfop-camera:|video-reader\/|onnxruntime/), 'the camera or the video reader is in the web files');
if (app) {
  const info = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(ROOT, 'Info.plist')], { encoding: 'utf8' })) as Record<string, unknown>;
  for (const key of ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription', 'NSPhotoLibraryUsageDescription']) need(!(key in info), `${key} is in Info.plist`);
  need(info.CFBundleName === 'CFOP Trainer', `iOS asks to sign in with Google for “${info.CFBundleName}”`);
  const binary = readFileSync(join(ROOT, String(info.CFBundleExecutable)), 'latin1');
  need(!/AVCaptureSession|CameraFramesPlugin|VideoFramesPlugin|MLModel/.test(binary), 'the camera, the video reader or Core ML is in the app’s code');
  // Only a build signed for a device carries its profile; Apple's sheet fails without the entitlement.
  if (existsSync(join(ROOT, 'embedded.mobileprovision'))) {
    const signed = execFileSync('codesign', ['-d', '--entitlements', '-', '--xml', ROOT], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    need(signed.includes('com.apple.developer.applesignin'), 'signed without Sign in with Apple');
  }
  console.log(`${info.CFBundleIdentifier} ${info.CFBundleShortVersionString} (${info.CFBundleVersion}), ${(info.CFBundleLocalizations as string[]).join(' ')}`);
}

const largest = files.map((file) => ({ file, size: statSync(file).size })).sort((a, b) => b.size - a.size).slice(0, 5);
console.log(`${files.length} files, ${(files.reduce((sum, file) => sum + statSync(file).size, 0) / 1e6).toFixed(1)} MB; the largest:`);
for (const { file, size } of largest) console.log(`  ${(size / 1e6).toFixed(2)} MB  ${relative(ROOT, file)}`);
assert.deepEqual(problems, [], 'not a build for the App Store');
console.log('verify-ios-release: ok');
