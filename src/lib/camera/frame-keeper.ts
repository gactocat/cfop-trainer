// The page's side of the frame keeper (frame-keeper-worker.ts).

import type { VideoFrameData } from '@/lib/video-frames/frame-source';
import type { FramePart, HeldFrame, HeldPicture, KeeperRequest, KeeperResponse } from './frame-keeper-worker';

export interface FrameKeeper {
  /** Takes the frame's data with it; holds only the part asked for. */
  keep(index: number, frame: VideoFrameData, part?: FramePart | null): void;
  /** Holds a frame that is a JPEG already. */
  hold(index: number, time: number, jpeg: ArrayBuffer): void;
  forget(before: number): void;
  frame(index: number): Promise<VideoFrameData & Pick<HeldPicture, 'corner'> | null>;
  /** The JPEG it is held as. */
  file(index: number): Promise<ArrayBuffer | null>;
  list(): Promise<HeldFrame[]>;
  /** The most bytes held at once, and how many a frame. */
  most(): { bytes: number; perFrame: number };
  close(): void;
}

export function createFrameKeeper(): FrameKeeper {
  const worker = new Worker(new URL('./frame-keeper-worker.ts', import.meta.url), { type: 'module' });
  const asked = new Map<number, (value: never) => void>();
  let id = 0;
  let most = 0, perFrame = 0;
  worker.addEventListener('message', ({ data }: MessageEvent<KeeperResponse>) => {
    if (data.type === 'size') {
      most = Math.max(most, data.bytes);
      if (data.frames) perFrame = data.bytes / data.frames;
      return;
    }
    asked.get(data.id)?.(data.value as never);
    asked.delete(data.id);
  });
  const send = (request: KeeperRequest, transfer: Transferable[] = []) => worker.postMessage(request, transfer);
  const ask = <T,>(request: (id: number) => KeeperRequest) => new Promise<T>((resolve) => {
    asked.set(++id, resolve as (value: never) => void);
    send(request(id));
  });
  return {
    keep(index, { time, width, height, data }, part = null) {
      const buffer = data.buffer as ArrayBuffer;
      send({ type: 'keep', index, time, width, height, data: buffer, part }, [buffer]);
    },
    hold: (index, time, jpeg) => send({ type: 'hold', index, time, jpeg }, [jpeg]),
    forget: (before) => send({ type: 'forget', before }),
    async frame(index) {
      const frame = await ask<HeldPicture | null>((id) => ({ type: 'frame', id, index }));
      return frame && { ...frame, data: new Uint8ClampedArray(frame.data) };
    },
    file: (index) => ask((id) => ({ type: 'file', id, index })),
    list: () => ask((id) => ({ type: 'list', id })),
    most: () => ({ bytes: most, perFrame }),
    close: () => worker.terminate(),
  };
}
