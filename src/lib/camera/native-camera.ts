import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { SHORT_SIDE } from '@/lib/video-frames/frame-source';
import { CameraError, type CameraFacing, type CameraSource, type OpenedCamera } from './camera-source';
import { focalOf, seenAlong, WIDE_SHORT_SIDE, widestView, type CameraLens, type CameraWidth, type PhoneCamera, type SensorShape } from './camera-view';

// The camera by AVFoundation (CameraFramesPlugin.swift, only in a build with
// the reader's networks): frames are taken on a queue of the app's own, so a
// busy page is late for them but does not miss them. Fetched one by one from
// a scheme of the app's, as a video's are (video-frames/native-frames.ts).

/** iOS's own words for how hot the device is. */
export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical';

export interface KeptSolves { solves: number; bytes: number }

/** The camera as it was set; empty where a video stands in for it. `fov` is across the sensor's own width, `turned` when the upright picture's side is that. */
interface SetCamera {
  id: string;
  name: string;
  lens: CameraLens;
  width: number;
  height: number;
  shape?: SensorShape;
  fov: number;
  turned: boolean;
  straightened: OpenedCamera['straightened'];
}

interface CameraFramesPlugin {
  cameras(): Promise<{ cameras: PhoneCamera[] }>;
  /** Without a camera of those, the wide one at 1280 x 720. */
  open(options: { facing: CameraFacing; shortSide: number; camera?: string; format?: number; shape?: SensorShape }): Promise<Partial<SetCamera>>;
  /** Another camera looks at the user now: a foldable was opened or closed. */
  addListener(event: 'moved', listener: () => void): Promise<PluginListenerHandle>;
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

export async function openNativeCamera(facing: CameraFacing, view: CameraWidth): Promise<CameraSource> {
  const { cameras } = await CameraFrames.cameras().catch(() => ({ cameras: [] as PhoneCamera[] }));
  const choice = view === 'wide' ? widestView(cameras, facing) : null;
  const shortSide = view === 'wide' ? WIDE_SHORT_SIDE : SHORT_SIDE;
  const chosen = choice && { camera: choice.camera.id, format: choice.format.index, ...(choice.shape && { shape: choice.shape }) };
  let set: Partial<SetCamera> | undefined;
  try {
    if (chosen) {
      // A camera that will not be set as it said it could be is better narrow than not at all.
      set = await CameraFrames.open({ facing, shortSide, ...chosen }).catch((error: { code?: string }) => {
        if (error.code === 'denied') throw error;
        console.warn('The widest view could not be opened', error);
        return undefined;
      });
    }
    set ??= await CameraFrames.open({ facing, shortSide });
  } catch (error) {
    const code = (error as { code?: string }).code;
    throw new CameraError(code === 'denied' || code === 'none' ? code : 'failed', error);
  }
  const preview = document.createElement('canvas');
  const context = preview.getContext('2d', { alpha: false })!;
  let closed = false;
  // The reader is told the focal length of a wide view: it takes a usual one otherwise.
  const known = set.fov ? set as SetCamera : null;
  const focalIn = (width: number, height: number) => (known ? focalOf(known.turned ? height : width, known.fov) : null);
  let opened: OpenedCamera | null = null;
  return {
    way: 'native',
    facing,
    preview,
    clock: () => 'taken',
    opened: () => opened,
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
      const focal = focalIn(width, height);
      opened ??= known && focal !== null ? {
        id: known.id, name: known.name, lens: known.lens, format: { width: known.width, height: known.height }, shape: known.shape ?? null,
        seen: { across: seenAlong(width, focal), down: seenAlong(height, focal) }, straightened: known.straightened, cameras,
      } : null;
      return { time: header('X-Time'), width, height, data, ...(view === 'wide' && focal !== null && { focal }) };
    },
    close() {
      if (closed) return;
      closed = true;
      void CameraFrames.close();
    },
  };
}
