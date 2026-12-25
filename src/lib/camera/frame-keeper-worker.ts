// Frames held for later as JPEGs in memory, on a thread of their own: those
// the reader had no time for, until the solve is over, and all of a solve's
// when its owner wants to keep one that could not be read. About 1 part in
// 15 of a frame's own size.

export type KeeperRequest =
  /** `part`: of the frame, only this is held. `cut`: what came with it (VideoFrameData), held beside it. */
  | { type: 'keep'; index: number; time: number; width: number; height: number; data: ArrayBuffer; part: FramePart | null; whole?: Size; cut?: Cut & Size & { data: ArrayBuffer } }
  | { type: 'hold'; index: number; time: number; jpeg: ArrayBuffer; whole?: Size; cut?: HeldCut }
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
interface Size { width: number; height: number }
interface Cut { x: number; y: number; scale: number }
/** A frame's cut as a JPEG. */
export type HeldCut = Cut & { jpeg: ArrayBuffer };
/** A frame's JPEGs. */
export interface HeldFile { jpeg: ArrayBuffer; whole?: Size; cut?: HeldCut }
/** `corner` is where the picture's own is in the frame it was cut from. */
export type HeldPicture = { time: number; width: number; height: number; corner: { x: number; y: number }; data: ArrayBuffer; whole?: Size; cut?: Cut & Size & { data: ArrayBuffer } };
export type KeeperResponse =
  | { type: 'size'; frames: number; bytes: number }
  | { type: 'answer'; id: number; value: HeldPicture | HeldFile | HeldFrame[] | null };

/** A whole frame of a wide view is held smaller, 3 times the pixels as it is. */
const QUALITY = 0.92;
const LARGE_QUALITY = 0.8;
const LARGE = 1_000_000;

const held = new Map<number, HeldFile & { time: number; corner: { x: number; y: number } }>();
const sizeOf = ({ jpeg, cut }: HeldFile) => jpeg.byteLength + (cut?.jpeg.byteLength ?? 0);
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

async function jpegOf({ width, height, data }: Size & { data: ArrayBuffer }, part: FramePart): Promise<ArrayBuffer> {
  // Of a frame between two only the part round the cube came.
  if (!data.byteLength) return data;
  const on = canvasOf(part.width, part.height);
  context.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), -part.x, -part.y);
  return (await on.convertToBlob({ type: 'image/jpeg', quality: part.width * part.height > LARGE ? LARGE_QUALITY : QUALITY })).arrayBuffer();
}
async function pictureOf(jpeg: ArrayBuffer): Promise<Size & { data: ArrayBuffer }> {
  if (!jpeg.byteLength) return { width: 0, height: 0, data: jpeg.slice(0) };
  const image = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
  const { width, height } = image;
  canvasOf(width, height);
  context.drawImage(image, 0, 0);
  image.close();
  return { width, height, data: context.getImageData(0, 0, width, height).data.buffer as ArrayBuffer };
}

async function answer(request: KeeperRequest): Promise<void> {
  if (request.type === 'keep') {
    const { index, time, width, height, whole, cut } = request;
    const part = request.part ?? { x: 0, y: 0, width, height };
    const frame = {
      time, whole, corner: { x: part.x, y: part.y }, jpeg: await jpegOf(request, part),
      ...(cut && { cut: { x: cut.x, y: cut.y, scale: cut.scale, jpeg: await jpegOf(cut, { x: 0, y: 0, width: cut.width, height: cut.height }) } }),
    };
    held.set(index, frame);
    bytes += sizeOf(frame);
    reply({ type: 'size', frames: held.size, bytes });
  } else if (request.type === 'hold') {
    const { index, time, jpeg, whole, cut } = request, frame = { time, jpeg, whole, cut, corner: { x: 0, y: 0 } };
    held.set(index, frame);
    bytes += sizeOf(frame);
  } else if (request.type === 'forget') {
    for (const [index, frame] of held) {
      if (index >= request.before) continue;
      held.delete(index);
      bytes -= sizeOf(frame);
    }
  } else if (request.type === 'list') {
    reply({ type: 'answer', id: request.id, value: [...held].map(([index, { time }]) => ({ index, time })).sort((a, b) => a.index - b.index) });
  } else {
    const frame = held.get(request.index);
    if (!frame) reply({ type: 'answer', id: request.id, value: null });
    else if (request.type === 'file') {
      const jpeg = frame.jpeg.slice(0), cut = frame.cut && { ...frame.cut, jpeg: frame.cut.jpeg.slice(0) };
      reply({ type: 'answer', id: request.id, value: { jpeg, whole: frame.whole, cut } }, cut ? [jpeg, cut.jpeg] : [jpeg]);
    } else {
      const { time, corner, whole } = frame, picture = await pictureOf(frame.jpeg);
      const cut = frame.cut && { x: frame.cut.x, y: frame.cut.y, scale: frame.cut.scale, ...await pictureOf(frame.cut.jpeg) };
      reply({ type: 'answer', id: request.id, value: { time, corner, whole, cut, ...picture } }, cut ? [picture.data, cut.data] : [picture.data]);
    }
  }
}

let turn = Promise.resolve();
addEventListener('message', (event: MessageEvent<KeeperRequest>) => {
  turn = turn.then(() => answer(event.data)).catch((error) => {
    console.warn('A frame could not be kept', error);
    if (event.data.type === 'keep') reply({ type: 'size', frames: held.size, bytes });
    if ('id' in event.data) reply({ type: 'answer', id: event.data.id, value: null });
  });
});
