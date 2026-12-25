// The frames of a solve that could not be read, kept on the phone when its
// owner has asked for it: a folder a solve in the app's own storage, in the
// form the reader's check takes (NNNNN.jpg and times.json), and what was
// read (solve.json). Never sent, never in a backup (CameraFramesPlugin.swift).

import { scrambleState } from '@/lib/solve/scramble';
import { colourFrame, type ColourHolding } from '@/lib/smart-cube/holding';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { countedId, countedSolve, filmedRecord } from '@/lib/solve/video-solve';
import type { LiveMeasures, LiveStage, LiveThread } from '@/lib/video-reader/live-client';
import type { LiveSolve } from '@/lib/video-reader/live-reader';
import { focalOf } from './camera-view';
import { createFrameKeeper, type FrameKeeper } from './frame-keeper';
import { CameraFrames } from './native-camera';

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** What is in solve.json, as far as it is needed to read the solve again; older ones lack some of it. `id`: its record's, kept at the stop. `hand`: the start and the stop, on the clock of times.json. */
interface About { id?: string; scramble: string; scrambleHolding?: ColourHolding; solvedAt?: string; hand?: { from: number; to: number }; mirrored?: boolean | null; measures?: Pick<LiveMeasures, 'opened'> }

/** A frame in times.json. Of a larger picture (`whole`) it is a small copy, and `near` the part of it where the cube is: the only file of a frame between two of the 15 a second. */
interface KeptFrame { file?: string; time: number; whole?: { width: number; height: number }; near?: { file: string; x: number; y: number; scale: number } }

/** @param about what goes in solve.json beside the frames (`About`, and what was read). */
export async function keepSolve({ keeper, from, to }: { keeper: FrameKeeper; from: number; to: number }, { hand, ...about }: About & Record<string, unknown>): Promise<void> {
  const solve = new Date().toISOString().replace(/[:.]/g, '-');
  const keep = (name: string, bytes: Uint8Array) => CameraFrames.keep({ solve, name, data: base64(bytes) });
  const text = (value: object) => new TextEncoder().encode(JSON.stringify(value));
  const held = (await keeper.list()).filter(({ index }) => index >= from && index <= to);
  const times: KeptFrame[] = [];
  for (const { index, time } of held) {
    const frame = await keeper.file(index);
    if (!frame) continue;
    const { jpeg, whole, cut } = frame, name = String(times.length).padStart(5, '0'), file = jpeg.byteLength ? `${name}.jpg` : undefined, near = `${name}-near.jpg`;
    if (file) await keep(file, new Uint8Array(jpeg));
    if (cut) await keep(near, new Uint8Array(cut.jpeg));
    times.push({ file, time: time - held[0].time, whole, ...(cut && { near: { file: near, x: cut.x, y: cut.y, scale: cut.scale } }) });
  }
  await keep('times.json', text(times));
  const since = held[0]?.time ?? 0;
  await keep('solve.json', text({ ...about, ...(hand && { hand: { from: hand.from - since, to: hand.to - since } }) }));
}

/** When a folder was kept, by its name (keepSolve). */
export function keptAt(name: string): Date | null {
  const at = new Date(name.replace(/^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3}Z)$/, '$1:$2:$3.$4'));
  return Number.isNaN(at.getTime()) ? null : at;
}

/** A record's id made from the solve's folder: read and kept again, on whichever device, it is the same record. */
function idOf(name: string, kind: 'counted' | 'camera'): string {
  const words = [0, 1, 2, 3].map((seed) => {
    let hash = 0x811c9dc5 ^ Math.imul(seed, 0x9e3779b9);
    for (const char of `${kind} ${name} ${seed}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    return (hash ^ (hash >>> 13)) >>> 0;
  });
  const hex = words.map((word) => word.toString(16).padStart(8, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

/** Another reading this far behind (search-between.ts), more than three turns' worth, leaves no doubt of the solve. */
export const CLEAR_LEAD = 15;

export interface ReadAgain {
  read: LiveSolve;
  /** As a solve from the camera, which is counted nowhere. */
  camera: SolveRecord;
  /** As a Full Solve like any other: only where its turns join the scramble shown to the solved cube, and clearly. */
  counted: SolveRecord | null;
  /** The Full Solve it may be in the records already, with its turns or without. */
  recordIds: readonly string[];
}

/** Reads a solve kept on the phone again, from the scramble it was shown to the solved cube. Null once it is left. */
export function readKept(name: string, thread: LiveThread, onProgress: (stage: LiveStage, part: number) => void): { done: Promise<ReadAgain | null>; leave(): void } {
  const keeper = createFrameKeeper();
  let left = false, reading: ReturnType<LiveThread['again']> | null = null;
  const file = async (file: string) => bytesOf((await CameraFrames.read({ solve: name, name: file })).data);
  const json = async <T,>(name: string) => JSON.parse(new TextDecoder().decode(await file(name))) as T;
  const read = async (): Promise<ReadAgain | null> => {
    await thread.ready;
    const about = await json<About>('solve.json'), times = await json<KeptFrame[]>('times.json');
    if (left) return null;
    const { id = idOf(name, 'counted'), scramble, scrambleHolding = { top: 'white', front: 'green' }, mirrored = false, hand } = about;
    const seen = about.measures?.opened?.seen;
    reading = thread.again({
      scrambled: scrambleState(scramble, colourFrame(scrambleHolding)!), flipped: !!mirrored, hand, frames: times.length, onProgress,
      async frame(index) {
        const { file: small, time, whole, near } = times[index];
        const [jpeg, cut] = await Promise.all([small ? file(small) : new Uint8Array(0), near && file(near.file)]);
        keeper.hold(index, time, { jpeg: jpeg.buffer, whole, ...(near && cut && { cut: { x: near.x, y: near.y, scale: near.scale, jpeg: cut.buffer } }) });
        const frame = await keeper.frame(index);
        keeper.forget(index);
        if (!frame) throw new Error('A frame could not be unpacked');
        return { ...frame, ...(seen && { focal: focalOf((whole ?? frame).width, seen.across) }) };
      },
    });
    const solve = await reading.done;
    if (!solve) return null;
    const { lead } = solve;
    const at = about.solvedAt ? new Date(about.solvedAt) : keptAt(name) ?? new Date();
    const made = lead !== undefined ? filmedRecord({ ...solve, scramble, scrambleHolding }, at) : filmedRecord({ ...solve, scrambleHolding: { top: 'white', front: 'green' } }, at);
    if (!made) throw new Error('No record can be made of it');
    const camera: SolveRecord = { ...made.record, id: idOf(name, 'camera'), videoFit: solve.fit, readFrom: 'camera' };
    const sure = lead !== undefined && made.solved && !made.leftOut && lead >= CLEAR_LEAD;
    return { read: solve, camera, counted: sure ? { ...countedSolve(camera), id } : null, recordIds: [id, countedId(camera.id)] };
  };
  return {
    done: read().catch((error) => { if (left) return null; throw error; }).finally(() => keeper.close()),
    leave() {
      left = true;
      reading?.leave();
    },
  };
}
