import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { ScrambleReport } from '@/lib/video-reader/scramble-log';
import { CameraError, type CameraFacing, type CameraSource, type OpenedCamera } from './camera-source';
import { acrossTheWidth, cameraOptions, chosenOption, facingOf, focalOf, seenAlong, shapeOfFrame, type CameraKind, type CameraLens, type CameraOption, type OldView, type PhoneCamera, type SensorShape } from './camera-view';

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
  /**
   * Without a camera of those, the wide one at 1280 x 720. Frames are made
   * smaller to `shortSide`; `parts`: a larger picture's come with the part
   * asked for (FRAME_URL). `kind` and `reach` are for the report.
   */
  open(options: { facing: CameraFacing; shortSide: number; parts: boolean; camera?: string; format?: number; shape?: SensorShape; kind?: CameraKind; reach?: number }): Promise<Partial<SetCamera> & { opening: number }>;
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

/** How the cube was seen with each camera since the app was opened, for the report: of each opening what was said last. */
type Seen = Pick<ScrambleReport, 'seconds' | 'size' | 'trouble'>;
const seenWith = new Map<CameraKind, Map<number, Seen>>();
function byCamera(kind: CameraKind, opening: number, { seconds, size, trouble }: Seen) {
  const openings = seenWith.get(kind) ?? new Map<number, Seen>();
  seenWith.set(kind, openings.set(opening, { seconds, size, trouble }));
  return Object.fromEntries([...seenWith].map(([kind, openings]) => {
    const all = [...openings.values()], frames: Record<string, number> = {};
    for (const { trouble } of all) for (const [what, count] of Object.entries(trouble)) frames[what] = (frames[what] ?? 0) + count;
    return [kind, { openings: all.length, seconds: all.reduce((sum, { seconds }) => sum + seconds, 0), sizes: all.flatMap(({ size }) => (size ? [size.median] : [])), trouble: frames }];
  }));
}

/** The next frame; `?x=&y=&side=` in the whole picture's pixels says where the cube is looked for, `more=` (MoreFrames) that those between the 15 a second are wanted, from the next frame taken on. */
const FRAME_URL = 'cfop-camera://next';
/** The short side of the copy of a whole picture: enough to find the cube by, and for the eye. */
const SMALL_SIDE = 720;

/** What there is to choose from is known first, how the camera was set with its first frame. */
export interface CameraNews { options?: CameraOption[]; kind?: CameraKind | null; opened?: OpenedCamera }

export async function openNativeCamera(chosen: { camera: CameraKind | null } & OldView, upright: boolean, onNews: (news: CameraNews) => void = () => {}): Promise<CameraSource> {
  const { cameras: told } = await CameraFrames.cameras().catch(() => ({ cameras: [] as PhoneCamera[] }));
  const cameras = told.map(acrossTheWidth), options = cameraOptions(cameras, upright);
  const option = chosenOption(options, chosen.camera, chosen), facing = option ? facingOf(option.kind) : chosen.facing;
  onNews({ options, kind: option?.kind ?? null });
  const { choice, kind, reach } = option ?? {};
  const format = choice && { camera: choice.camera.id, format: choice.format.index, ...(choice.shape && { shape: choice.shape }), kind, reach };
  let set: Awaited<ReturnType<CameraFramesPlugin['open']>> | undefined;
  try {
    if (format) {
      // A camera that will not be set as it said it could be is better narrow than not at all.
      set = await CameraFrames.open({ facing, shortSide: SMALL_SIDE, parts: true, ...format }).catch((error: { code?: string }) => {
        // Not after a camera that hangs, nor when another was asked for since.
        if (error.code === 'denied' || error.code === 'slow' || error.code === 'left') throw error;
        console.warn('The camera could not be opened as chosen', error);
        return undefined;
      });
    }
    set ??= await CameraFrames.open({ facing, shortSide: SMALL_SIDE, parts: true, kind });
  } catch (error) {
    const code = (error as { code?: string }).code;
    throw new CameraError(code === 'denied' || code === 'none' ? code : 'failed', error);
  }
  const { opening } = set;
  const preview = document.createElement('canvas');
  const context = preview.getContext('2d', { alpha: false })!;
  let closed = false;
  // The reader is told the focal length: it takes a usual one otherwise.
  const known = set.fov ? set as SetCamera : null;
  const its = known && cameras.find(({ id }) => id === known.id)?.formats.find(({ index }) => index === known.format);
  /** As the frames came: the shape may not be the one asked for. */
  const cameAs = (width: number, height: number) => {
    if (!known) return null;
    const [across, down] = known.turned ? [height, width] : [width, height];
    const { shape, fov } = shapeOfFrame(its ?? undefined, across, down) ?? { shape: known.shape ?? null, fov: known.fov };
    return { shape, focal: focalOf(across, fov) };
  };
  let opened: OpenedCamera | null = null, followed: Record<string, string> = {}, asked = {};
  return {
    way: 'native',
    facing,
    preview,
    clock: () => 'taken',
    opened: () => opened,
    follow(box) { followed = box ? { x: box.x.toFixed(0), y: box.y.toFixed(0), side: box.side.toFixed(0) } : {}; },
    more(which) { asked = { more: which }; },
    note(name, value) {
      void CameraFrames.note({ opening, name, value }).catch(() => {});
      if (name === 'guide' && kind) void CameraFrames.note({ opening, name: 'byCamera', value: byCamera(kind, opening, value as ScrambleReport) }).catch(() => {});
    },
    async next() {
      if (closed) return null;
      const response = await fetch(`${FRAME_URL}?${new URLSearchParams({ ...followed, ...asked })}`);
      if (closed || response.status === 204) return null;
      if (!response.ok) throw new CameraError('failed', await response.text());
      const header = (name: string) => (response.headers.get(name) ?? '').split(',').map(Number);
      const [width] = header('X-Width'), [height] = header('X-Height'), bytes = await response.arrayBuffer(), length = width * height * 4;
      const data = new Uint8ClampedArray(bytes.slice(0, length));
      const extra = response.headers.has('X-Extra');
      if (!extra) {
        if (preview.width !== width || preview.height !== height) Object.assign(preview, { width, height });
        context.putImageData(new ImageData(data, width, height), 0, 0);
      }
      // Only a larger picture's.
      const larger = response.headers.has('X-Whole'), [across, down] = larger ? header('X-Whole') : [width, height];
      const [x, y, scale, partWidth, partHeight] = response.headers.has('X-Part') ? header('X-Part') : [];
      const came = cameAs(across, down), focal = came?.focal ?? null;
      if (known && came && focal !== null && (opened?.frame.width !== across || opened.frame.height !== down)) {
        opened = {
          id: known.id, name: known.name, lens: known.lens, format: { width: known.width, height: known.height }, shape: came.shape, frame: { width: across, height: down },
          seen: { across: seenAlong(across, focal), down: seenAlong(down, focal) }, straightened: known.straightened, cameras,
        };
        onNews({ opened });
      }
      return {
        time: header('X-Time')[0], width, height, data, ...(focal !== null && { focal }), ...(extra && { extra }),
        ...(larger && { whole: { width: across, height: down } }),
        ...(scale && { part: { x, y, scale, width: partWidth, height: partHeight, data: new Uint8ClampedArray(bytes.slice(length)) } }),
      };
    },
    close() {
      if (closed) return;
      closed = true;
      void CameraFrames.close({ opening });
    },
  };
}
