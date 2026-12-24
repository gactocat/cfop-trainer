import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { checkNoCamera, checkNoModels, copyModels, modelsFolder, MODELS_VARIABLE, writeCameraConfig } from './video-models.mjs';

// The video reader (docs/video-solve.md) is in the app only when its
// networks' folder is named, for a build that stays on this machine and the
// developers' devices. Without it there is no trace of it.
const models = modelsFolder();
// The camera's native code and usage text, only for a build with them.
writeCameraConfig(models);
// Never package a previous export if the current build fails.
rmSync('out', { recursive: true, force: true });
const result = spawnSync(process.execPath, ['node_modules/next/dist/bin/next', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, CAPACITOR_BUILD: '1', NEXT_PUBLIC_NATIVE_APP: '1', NEXT_PUBLIC_VIDEO_READER: models ? '1' : '' },
});
if (result.status !== 0) process.exit(result.status ?? 1);
// Native assets ship in the app; a service worker must not retain old releases.
rmSync('out/sw.js', { force: true });
// The app reads the update config from cfop.app, never from its bundle.
rmSync('out/app-config.json', { force: true });
if (models) {
  copyModels(models, 'out');
  console.warn(`\n${MODELS_VARIABLE} is set: this build has the video reader's networks. Never upload it (TestFlight, App Store, the website).\n`);
} else {
  checkNoModels(['out']);
  checkNoCamera(['out']);
}
