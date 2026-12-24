// Frames held for later as JPEGs in memory, on a thread of their own: those
// the reader had no time for, until the solve is over, and all of a solve's
// when its owner wants to keep one that could not be read. About 1 part in
// 15 of a frame's own size.

export type KeeperRequest =
  | { type: 'keep'; index: number; time: number; width: number; height: number; data: ArrayBuffer; part: FramePart | null }
  | { type: 'hold'; index: number; time: number; jpeg: ArrayBuffer }
  /** Those before `index` are not needed. */
  | { type: 'forget'; before: number }
  /** A frame as it was, for the reader. */
  | { type: 'frame'; id: number; index: number }
  /** A frame as it is held. */
  | { type: 'file'; id: number; index: number }
  | { type: 'list'; id: number };

/** A part of a frame, in its pixels. */
export interface FramePart { x: number; y: number; width: number; height: number }
export interface HeldFrame { index: number; time: number }
/** `corner` is where the picture's own is in the frame it was cut from. */
export type HeldPicture = { time: number; width: number; height: number; corner: { x: number; y: number }; data: ArrayBuffer };
export type KeeperResponse =
  | { type: 'size'; frames: number; bytes: number }
  | { type: 'answer'; id: number; value: HeldPicture | ArrayBuffer | HeldFrame[] | null };

/** A whole frame of a wide view is held smaller, 3 times the pixels as it is. */
const QUALITY = 0.92;
const LARGE_QUALITY = 0.8;
const LARGE = 1_000_000;

const held = new Map<number, { time: number; jpeg: ArrayBuffer; corner: { x: number; y: number } }>();
let bytes = 0;
let canvas: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D;
function canvasOf(width: number, height: number): OffscreenCanvas {
  if (canvas?.width === width && canvas.height === height) return canvas;
  canvas = new OffscreenCanvas(width, height);
  context = canvas.getContext('2d', { willReadFrequently: true, alpha: false })!;
  return canvas;
}
const reply = (response: KeeperResponse, transfer: Transferable[] = []) => (postMessage as (message: unknown, transfer: Transferable[]) => void)(response, transfer);

async function answer(request: KeeperRequest): Promise<void> {
  if (request.type === 'keep') {
    const { index, time, width, height, data } = request;
    const part = request.part ?? { x: 0, y: 0, width, height };
    const on = canvasOf(part.width, part.height);
    context.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), -part.x, -part.y);
    const jpeg = await (await on.convertToBlob({ type: 'image/jpeg', quality: part.width * part.height > LARGE ? LARGE_QUALITY : QUALITY })).arrayBuffer();
    held.set(index, { time, jpeg, corner: { x: part.x, y: part.y } });
    bytes += jpeg.byteLength;
    reply({ type: 'size', frames: held.size, bytes });
  } else if (request.type === 'hold') {
    held.set(request.index, { time: request.time, jpeg: request.jpeg, corner: { x: 0, y: 0 } });
    bytes += request.jpeg.byteLength;
  } else if (request.type === 'forget') {
    for (const [index, { jpeg }] of held) {
      if (index >= request.before) continue;
      held.delete(index);
      bytes -= jpeg.byteLength;
    }
  } else if (request.type === 'list') {
    reply({ type: 'answer', id: request.id, value: [...held].map(([index, { time }]) => ({ index, time })).sort((a, b) => a.index - b.index) });
  } else {
    const frame = held.get(request.index);
    if (!frame) reply({ type: 'answer', id: request.id, value: null });
    else if (request.type === 'file') {
      const jpeg = frame.jpeg.slice(0);
      reply({ type: 'answer', id: request.id, value: jpeg }, [jpeg]);
    } else {
      const image = await createImageBitmap(new Blob([frame.jpeg], { type: 'image/jpeg' }));
      const { width, height } = image;
      canvasOf(width, height);
      context.drawImage(image, 0, 0);
      image.close();
      const data = context.getImageData(0, 0, width, height).data.buffer as ArrayBuffer;
      reply({ type: 'answer', id: request.id, value: { time: frame.time, width, height, corner: frame.corner, data } }, [data]);
    }
  }
}

let turn = Promise.resolve();
addEventListener('message', (event: MessageEvent<KeeperRequest>) => {
  turn = turn.then(() => answer(event.data)).catch((error) => {
    console.warn('A frame could not be kept', error);
    if ('id' in event.data) reply({ type: 'answer', id: event.data.id, value: null });
  });
});
