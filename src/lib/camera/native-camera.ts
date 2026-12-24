import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { SHORT_SIDE } from '@/lib/video-frames/frame-source';
import { CameraError, type CameraFacing, type CameraSource, type OpenedCamera } from './camera-source';
import { acrossTheWidth, focalOf, seenAlong, WIDE_SHORT_SIDE, shapeOfFrame, viewFor, type CameraLens, type CameraWidth, type PhoneCamera, type SensorShape } from './camera-view';

// The camera by AVFoundation (CameraFramesPlugin.swift, only in a build with
// the reader's networks): frames are taken on a queue of the app's own, so a
// busy page is late for them but does not miss them. Fetched one by one from
// a scheme of the app's, as a video's are (video-frames/native-frames.ts).

/** iOS's own words for how hot the device is. */
export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical';

/** `names`: those that can be read again, the newest first. */
export interface KeptSolves { solves: number; bytes: number; names: string[] }

/** The camera as it was set; empty where a video stands in for it. `fov` is across the sensor's own width, `turned` when the upright picture's side is that. */
interface SetCamera {
  id: string;
  name: string;
  lens: CameraLens;
  width: number;
  height: number;
  shape?: SensorShape;
  /** The format chosen, by its place in the camera's list; none for the wide camera at 1280 x 720. */
  format?: number;
  fov: number;
  turned: boolean;
  straightened: OpenedCamera['straightened'];
}

interface CameraFramesPlugin {
  cameras(): Promise<{ cameras: PhoneCamera[] }>;
  /** Without a camera of those, the wide one at 1280 x 720. */
  open(options: { facing: CameraFacing; shortSide: number; camera?: string; format?: number; shape?: SensorShape }): Promise<Partial<SetCamera> & { opening: number }>;
  /** Another camera looks at the user now: a foldable was opened or closed. */
  addListener(event: 'moved', listener: () => void): Promise<PluginListenerHandle>;
  /** The camera opened by that number; nothing where another was opened since. */
  close(options: { opening: number }): Promise<void>;
  /** More for the report of an opening (docs/camera-solve.md, "What the phone says"). */
  note(options: { opening: number; name: string; value: object }): Promise<void>;
  /** The battery, 0 to 1, null where it is not told. */
  device(): Promise<{ battery: number | null; thermal: ThermalState }>;
  /** One file of a solve that could not be read, in the app's own storage, never in a backup. */
  keep(options: { solve: string; name: string; data: string }): Promise<void>;
  kept(): Promise<KeptSolves>;
  /** A file kept, as base64. */
  read(options: { solve: string; name: string }): Promise<{ data: string }>;
  forget(): Promise<void>;
  /** The simulator's launch arguments: a scramble, and whether a video stands in for the camera. */
  test(): Promise<{ simulator: boolean; scramble?: string | null; file?: boolean }>;
}

export const CameraFrames = registerPlugin<CameraFramesPlugin>('CameraFrames');

const FRAME_URL = 'cfop-camera://next';

/** What there is to choose from is known first, how the camera was set with its first frame. */
export interface CameraNews { cameras?: PhoneCamera[]; opened?: OpenedCamera }

export async function openNativeCamera(facing: CameraFacing, view: CameraWidth, upright: boolean, onNews: (news: CameraNews) => void = () => {}): Promise<CameraSource> {
  const { cameras: told } = await CameraFrames.cameras().catch(() => ({ cameras: [] as PhoneCamera[] }));
  const cameras = told.map(acrossTheWidth);
  onNews({ cameras });
  const choice = viewFor(view, cameras, facing, upright);
  const shortSide = view === 'standard' ? SHORT_SIDE : WIDE_SHORT_SIDE;
  const chosen = choice && { camera: choice.camera.id, format: choice.format.index, ...(choice.shape && { shape: choice.shape }) };
  let set: Awaited<ReturnType<CameraFramesPlugin['open']>> | undefined;
  try {
    if (chosen) {
      // A camera that will not be set as it said it could be is better narrow than not at all.
      set = await CameraFrames.open({ facing, shortSide, ...chosen }).catch((error: { code?: string }) => {
        // Not after a camera that hangs, nor when another was asked for since.
        if (error.code === 'denied' || error.code === 'slow' || error.code === 'left') throw error;
        console.warn('The widest view could not be opened', error);
        return undefined;
      });
    }
    set ??= await CameraFrames.open({ facing, shortSide });
  } catch (error) {
    const code = (error as { code?: string }).code;
    throw new CameraError(code === 'denied' || code === 'none' ? code : 'failed', error);
  }
  const { opening } = set;
  const preview = document.createElement('canvas');
  const context = preview.getContext('2d', { alpha: false })!;
  let closed = false;
  // The reader is told the focal length of a wide view: it takes a usual one otherwise.
  const known = set.fov ? set as SetCamera : null;
  const format = known && cameras.find(({ id }) => id === known.id)?.formats.find(({ index }) => index === known.format);
  /** As the frames came: the shape may not be the one asked for. */
  const cameAs = (width: number, height: number) => {
    if (!known) return null;
    const [across, down] = known.turned ? [height, width] : [width, height];
    const { shape, fov } = shapeOfFrame(format ?? undefined, across, down) ?? { shape: known.shape ?? null, fov: known.fov };
    return { shape, focal: focalOf(across, fov) };
  };
  let opened: OpenedCamera | null = null;
  return {
    way: 'native',
    facing,
    preview,
    clock: () => 'taken',
    opened: () => opened,
    note: (name, value) => { void CameraFrames.note({ opening, name, value }).catch(() => {}); },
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
      const came = cameAs(width, height), focal = came?.focal ?? null;
      if (known && came && focal !== null && (opened?.frame.width !== width || opened.frame.height !== height)) {
        opened = {
          id: known.id, name: known.name, lens: known.lens, format: { width: known.width, height: known.height }, shape: came.shape, frame: { width, height },
          seen: { across: seenAlong(width, focal), down: seenAlong(height, focal) }, straightened: known.straightened, cameras,
        };
        onNews({ opened });
      }
      return { time: header('X-Time'), width, height, data, ...(view !== 'standard' && focal !== null && { focal }) };
    },
    close() {
      if (closed) return;
      closed = true;
      void CameraFrames.close({ opening });
    },
  };
}
