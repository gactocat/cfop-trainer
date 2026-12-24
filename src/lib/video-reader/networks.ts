// The reader's two networks, run by onnxruntime-web in WebAssembly on one
// thread. `find` finds a cube's faces in a square of the frame (224 px, planes
// R G B); `colours` reads a face made square (60 px, planes B G R, not R G B).
// Their files are never part of the repository, the website or a normal
// build: docs/video-solve.md.

import type { InferenceSession } from 'onnxruntime-web/wasm';
import { CELLS, COLOURS } from '@/lib/video-reader/cube-tables';

/** Side of the finder's input, and of its output's grid. */
export const FIND_SIDE = 224;
export const FIND_GRID = 28;
/** Side of the colour reader's input. */
export const FACE_SIDE = 60;

export interface Networks {
  /** A score plane, then the corners' offsets in 8 planes, 28 x 28 each. */
  find(square: Float32Array): Promise<Float32Array>;
  /** `count` faces in one array; for each its 9 cells' 6 values, before softmax. */
  colours(faces: Float32Array, count: number): Promise<Float32Array>;
  release(): Promise<void>;
}

export interface NetworkFiles {
  find: Uint8Array;
  colours: Uint8Array;
  /** The runtime's WebAssembly (onnxruntime-web's ort-wasm-simd-threaded.wasm). */
  wasm: Uint8Array;
}

export async function openNetworks(files: NetworkFiles): Promise<Networks> {
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.wasmBinary = files.wasm;
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const open = (file: Uint8Array) => ort.InferenceSession.create(file, { executionProviders: ['wasm'] });
  const [finder, reader] = [await open(files.find), await open(files.colours)];
  const run = async (session: InferenceSession, input: Float32Array, dims: number[]) => {
    const tensor = new ort.Tensor('float32', input, dims);
    const output = await session.run({ [session.inputNames[0]]: tensor });
    return output[session.outputNames[0]].data as Float32Array;
  };
  return {
    find: (square) => run(finder, square, [1, 3, FIND_SIDE, FIND_SIDE]),
    async colours(faces, count) {
      const out = await run(reader, faces.subarray(0, count * 3 * FACE_SIDE * FACE_SIDE), [count, 3, FACE_SIDE, FACE_SIDE]);
      if (out.length !== count * CELLS * COLOURS) throw new Error('The colour network gives something else');
      return out;
    },
    async release() {
      await finder.release();
      await reader.release();
    },
  };
}
