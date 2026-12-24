import { registerPlugin } from '@capacitor/core';
import { CameraError, type CameraFacing, type CameraSource } from './camera-source';

// The camera by AVFoundation (CameraFramesPlugin.swift, only in a build with
// the reader's networks): frames are taken on a queue of the app's own, so a
// busy page is late for them but does not miss them. Fetched one by one from
// a scheme of the app's, as a video's are (video-frames/native-frames.ts).

/** iOS's own words for how hot the device is. */
export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical';

export interface KeptSolves { solves: number; bytes: number }

interface CameraFramesPlugin {
  open(options: { facing: CameraFacing }): Promise<void>;
  close(): Promise<void>;
  /** The battery, 0 to 1, null where it is not told. */
  device(): Promise<{ battery: number | null; thermal: ThermalState }>;
  /** One file of a solve that could not be read, in the app's own storage, never in a backup. */
  keep(options: { solve: string; name: string; data: string }): Promise<void>;
  kept(): Promise<KeptSolves>;
  forget(): Promise<void>;
  /** The simulator's launch arguments: a scramble, and whether a video stands in for the camera. */
  test(): Promise<{ simulator: boolean; scramble?: string | null; file?: boolean }>;
}

export const CameraFrames = registerPlugin<CameraFramesPlugin>('CameraFrames');

const FRAME_URL = 'cfop-camera://next';

export async function openNativeCamera(facing: CameraFacing): Promise<CameraSource> {
  try {
    await CameraFrames.open({ facing });
  } catch (error) {
    const code = (error as { code?: string }).code;
    throw new CameraError(code === 'denied' || code === 'none' ? code : 'failed', error);
  }
  const preview = document.createElement('canvas');
  const context = preview.getContext('2d', { alpha: false })!;
  let closed = false;
  return {
    way: 'native',
    facing,
    preview,
    clock: () => 'taken',
    async next() {
      if (closed) return null;
      const response = await fetch(FRAME_URL);
      if (closed || response.status === 204) return null;
      if (!response.ok) throw new CameraError('failed', await response.text());
      const header = (name: string) => Number(response.headers.get(name));
      const width = header('X-Width'), height = header('X-Height');
      const data = new Uint8ClampedArray(await response.arrayBuffer());
      if (preview.width !== width || preview.height !== height) Object.assign(preview, { width, height });
      context.putImageData(new ImageData(data, width, height), 0, 0);
      return { time: header('X-Time'), width, height, data };
    },
    close() {
      if (closed) return;
      closed = true;
      void CameraFrames.close();
    },
  };
}
