// Run with Node 24, several minutes, at most 2 GB:
// node --import ./scripts/register-src-alias.mjs scripts/verify-video-split.mts <hand-over folder> [--wide] [--only=golden-fast]
//
// Several solves in one video (src/lib/video-reader/several.ts) against the
// reference's numbers for two whole videos: every solve is found and nothing
// else, one read right starts where it should, and as many as before have every turn
// right. With `--wide` the second search with more states is on, and all of
// them do. The folder is Cube Researcher's hand-over, private as
// verify-video-reader.mts says; none of it may be in this repository, so CI
// does not run this.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { applyFaceTurns, SOLVED } from '@/lib/smart-cube/cube-state';
import { FACELET_FACES } from '@/lib/video-reader/cube-tables';
import type { Mat3 } from '@/lib/video-reader/linear';
import { FRAME_COLOURS } from '@/lib/video-reader/read-colours';
import { faceletsOf } from '@/lib/video-reader/reader';
import { netTurns } from '@/lib/video-reader/search-between';
import { findSolves, NOT_WIDE } from '@/lib/video-reader/several';

const args = process.argv.slice(2), folder = args.find((arg) => !arg.startsWith('--'));
assert.ok(folder, 'the hand-over folder');
const wide = args.includes('--wide'), only = args.find((arg) => arg.startsWith('--only='))?.slice(7);
const at = (...names: string[]) => join(resolve(folder), ...names);
const numbers = <T,>(Type: { new(buffer: ArrayBuffer): T }, ...names: string[]) => { const file = readFileSync(at(...names)); return new Type(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer); };
interface Turn { face: string; amount: number; t: number }
interface Info { fps: number; solves: { stretch: [number, number]; first_turn: number; answer: string; files?: [string, string] }[] }
interface Answer { scramble: string; turns: Turn[] }
/** The turns with what does not change them taken out: U U' is none, and R L is L R. */
const net = (turns: readonly Turn[]) => netTurns(turns.map(({ face, amount }) => (FACELET_FACES as readonly string[]).indexOf(face) * 3 + amount - 1));

for (const name of ['golden-split', 'golden-fast']) {
  if (only && only !== name) continue;
  const info = JSON.parse(readFileSync(at(name, 'info.json'), 'utf8')) as Info;
  const facing = numbers(Int8Array, name, 'R.bin'), colours = numbers(Float32Array, name, name === 'golden-fast' ? 'lp.bin' : 'lp_split.bin'), frames = facing.length / 3;
  // One solve was read again by itself: the whole has a seam in it.
  for (const { stretch, files } of info.solves) {
    if (!files) continue;
    const from = Math.round(stretch[0] * info.fps);
    facing.set(numbers(Int8Array, name, files[0]), from * 3);
    colours.set(numbers(Float32Array, name, files[1]), from * FRAME_COLOURS);
  }
  // There are no poses in the reference's numbers: how the cube was held is not checked here.
  const pose = [1, 0, 0, 0, 1, 0, 0, 0, 1] as unknown as Mat3, since = performance.now();
  const found = findSolves({
    times: Array.from({ length: frames }, (_, f) => f / info.fps), facing, poses: Array.from({ length: frames }, () => pose), seen: frames,
    colours: Array.from({ length: frames }, (_, f) => colours.subarray(f * FRAME_COLOURS, (f + 1) * FRAME_COLOURS)),
  }, { wide: { ...NOT_WIDE, upTo: wide ? Infinity : 0 } });
  const answers = info.solves.map(({ answer }) => JSON.parse(readFileSync(at(name, answer), 'utf8')) as Answer);
  assert.equal(found.length, answers.length, `${name}: its solves and nothing else`);
  const right = found.map(({ range, start, turns, score }, i) => {
    const off = range.from - info.solves[i].first_turn;
    const starts = faceletsOf(applyFaceTurns(SOLVED, answers[i].scramble)).every((sticker, k) => sticker === start[k]), same = net(turns) === net(answers[i].turns);
    console.log(`${name} ${i + 1}: start ${off.toFixed(2)} s off, ${starts ? 'the right state' : 'ANOTHER STATE'}, ${same ? 'every turn right' : 'TURNS DIFFER'} (${turns.length}), score ${score.toFixed(3)}`);
    // Of turns read wrong the first may be anywhere.
    assert.ok(Math.abs(off) <= 0.5 || !starts, `${name} ${i + 1}: starts within half a second`);
    return starts && same;
  }).filter(Boolean).length;
  console.log(`${name}: ${right} of ${found.length} right, ${((performance.now() - since) / 1000).toFixed(1)} s`);
  assert.ok(right >= (wide ? 5 : 4), `${name}: as many right as before`);
}
