// The frames of a solve that could not be read, kept on the phone when its
// owner has asked for it: a folder a solve in the app's own storage, in the
// form the reader's check takes (NNNNN.jpg and times.json), and what was
// read (solve.json). Never sent, never in a backup (CameraFramesPlugin.swift).

import type { FrameKeeper } from './frame-keeper';
import { CameraFrames } from './native-camera';

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** @param about what goes in solve.json beside the frames. */
export async function keepSolve({ keeper, from, to }: { keeper: FrameKeeper; from: number; to: number }, about: object): Promise<void> {
  const solve = new Date().toISOString().replace(/[:.]/g, '-');
  const keep = (name: string, bytes: Uint8Array) => CameraFrames.keep({ solve, name, data: base64(bytes) });
  const text = (value: object) => new TextEncoder().encode(JSON.stringify(value));
  const held = (await keeper.list()).filter(({ index }) => index >= from && index <= to);
  const times: { file: string; time: number }[] = [];
  for (const { index, time } of held) {
    const jpeg = await keeper.file(index);
    if (!jpeg) continue;
    const file = `${String(times.length).padStart(5, '0')}.jpg`;
    await keep(file, new Uint8Array(jpeg));
    times.push({ file, time: time - held[0].time });
  }
  await keep('times.json', text(times));
  await keep('solve.json', text(about));
}
