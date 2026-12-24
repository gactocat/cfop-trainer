// Which of the phone's cameras, and which of its formats, sees the most
// (docs/camera-solve.md, "The widest view"). The app tells what there is
// (CameraFramesPlugin.swift, `cameras`) and is told what to open, so that the
// choice can be checked without the phones (scripts/verify-camera-view.mts).
// Pure.

import type { CameraFacing } from './camera-source';

/** The shape of a picture on the screen, across to down. */
export type ViewRatio = `${number}:${number}`;
/** How much is seen: the best view there is, as other apps take video, or one of the views by its shape. */
export type CameraWidth = 'wide' | 'standard' | ViewRatio;

/** The camera's shape of picture, from a square sensor that offers several (iOS's dynamic aspect ratio). */
export type SensorShape = '1:1' | '4:3' | '3:4' | '16:9' | '9:16';

/** A format in the reader's colours that gives 30 frames a second. */
export interface CameraFormat {
  /** Its place in the camera's own list. */
  index: number;
  width: number;
  height: number;
  /** Degrees seen across its width, straightened where the camera can be. */
  fov: number;
  /** The most frames a second. */
  fps: number;
  /** The shapes it can be cut to, each with the degrees seen across its width. */
  shapes: { shape: SensorShape; fov: number }[];
  /** Its own frames are 10-bit; read as 8-bit. */
  tenBit?: boolean;
}

export type CameraLens = 'wide' | 'ultra-wide' | 'telephoto' | 'outer' | 'inner' | 'other';

export interface PhoneCamera {
  id: string;
  name: string;
  facing: CameraFacing;
  lens: CameraLens;
  /** Two cameras as one, between which iOS changes (a foldable's front). */
  joined: boolean;
  /** It looks at whoever looks at the app; null when iOS does not say. */
  towardsUser: boolean | null;
  /** Upright on the screen as it stands, the picture's side is the sensor's width: sensors are mounted lying or upright. Null when not told. */
  turned: boolean | null;
  /** Straight lines can be kept straight. */
  straightens: boolean;
  formats: CameraFormat[];
}

export interface CameraChoice {
  camera: PhoneCamera;
  format: CameraFormat;
  shape: SensorShape | null;
  width: number;
  height: number;
  fov: number;
  /** The picture as the screen shows it: its shape, and the degrees across and down it. */
  ratio: ViewRatio;
  seen: { across: number; down: number };
}

/** The short side frames are taken at: a wide view shows the cube less than half as large, and this gives most of its pixels back: at 50 cm of a view of 85° it is about 110 px wide, where 1080 px frames would leave 85, too few to follow. */
export const WIDE_SHORT_SIDE = 1440;
/** Views this much alike count as the same, and the smaller format wins. */
const ALIKE = 0.98;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (angle: number) => (angle * 180) / Math.PI;

/** The focal length in pixels of a side that sees `fov` degrees. */
export const focalOf = (side: number, fov: number) => side / 2 / Math.tan(radians(fov) / 2);
/** The degrees seen along a side. */
export const seenAlong = (side: number, focal: number) => degrees(2 * Math.atan(side / 2 / focal));

/** How much of a wall in front of the camera it sees, however it is held: the wall's area for a distance of 1. */
export function wallSeen({ width, height, fov }: Pick<CameraChoice, 'width' | 'height' | 'fov'>): number {
  const across = 2 * Math.tan(radians(fov) / 2);
  return (across * across * height) / width;
}

/** A square sensor's picture cut to a shape: the longer side stays. */
function cutTo(shape: SensorShape, { width, height }: CameraFormat) {
  const [x, y] = shape.split(':').map(Number), side = Math.min(width, height), long = Math.max(x, y);
  return { width: Math.round((side * x) / long), height: Math.round((side * y) / long) };
}

const RATIOS = [1, 4 / 3, 16 / 9] as const, NAMES = [[1, 1], [4, 3], [16, 9]] as const;
function ratioOf(width: number, height: number): ViewRatio {
  const long = Math.max(width, height) / Math.min(width, height), known = RATIOS.findIndex((ratio) => Math.abs(long / ratio - 1) < 0.03);
  const [x, y] = known < 0 ? [Number(long.toFixed(2)), 1] : NAMES[known];
  return width >= height ? `${x}:${y}` : `${y}:${x}`;
}
/** Wider than tall. */
export const lies = (ratio: ViewRatio) => { const [x, y] = ratio.split(':').map(Number); return x > y; };

/**
 * A square sensor's shapes with the degrees across their own width. iOS gives
 * them across the sensor's on one of an iPhone Duo's front cameras, so its
 * 16:9 would see less across than its 9:16: of the two the lying one sees more.
 */
export function acrossTheWidth(camera: PhoneCamera): PhoneCamera {
  const straight = ({ shapes }: CameraFormat) => shapes.map(({ shape, fov }) => {
    const other = shapes.find((each) => each.shape === shape.split(':').reverse().join(':'))?.fov ?? fov;
    return { shape, fov: lies(shape) ? Math.max(fov, other) : Math.min(fov, other) };
  });
  return { ...camera, formats: camera.formats.map((format) => ({ ...format, shapes: straight(format) })) };
}

function choiceOf(camera: PhoneCamera, format: CameraFormat, shape: SensorShape | null, width: number, height: number, fov: number): CameraChoice {
  const along = seenAlong(height, focalOf(width, fov)), turned = camera.turned ?? shape === null;
  return { camera, format, shape, width, height, fov, ratio: turned ? ratioOf(height, width) : ratioOf(width, height), seen: turned ? { across: along, down: fov } : { across: fov, down: along } };
}
const choices = (camera: PhoneCamera): CameraChoice[] => camera.formats.flatMap((format): CameraChoice[] => (format.shapes.length
  ? format.shapes.map(({ shape, fov }) => {
    const { width, height } = cutTo(shape, format);
    return choiceOf(camera, format, shape, width, height, fov);
  })
  : [choiceOf(camera, format, null, format.width, format.height, format.fov)]))
  .filter(({ fov }) => fov > 0 && fov < 180);

/** Of views alike, the one that costs least for the pixels wanted. */
function cheaper(a: CameraChoice, b: CameraChoice): number {
  const [short, other] = [a, b].map(({ width, height }) => Math.min(width, height));
  const enough = Number(other >= WIDE_SHORT_SIDE) - Number(short >= WIDE_SHORT_SIDE);
  if (enough) return enough;
  if (!a.format.tenBit !== !b.format.tenBit) return a.format.tenBit ? 1 : -1;
  // iOS follows the phone being opened and closed with the joined one.
  if (a.camera.joined !== b.camera.joined) return a.camera.joined ? -1 : 1;
  return (short >= WIDE_SHORT_SIDE ? short - other : other - short) || a.width * a.height - b.width * b.height || a.format.fps - b.format.fps;
}

/** Of these, the ones that see most, or as good as. */
function widest(all: readonly CameraChoice[]): CameraChoice[] {
  const most = Math.max(...all.map(wallSeen));
  return all.filter((choice) => wallSeen(choice) >= most * ALIKE);
}

/** The widest view of these cameras, however it lies; null without any. */
export function widestOf(cameras: readonly PhoneCamera[]): CameraChoice | null {
  return widest(cameras.flatMap(choices)).sort(cheaper)[0] ?? null;
}

/**
 * The cameras to choose from. A foldable has a front camera on each side, and
 * the one that looks away is not wanted however wide it is; when iOS does not
 * say which that is, the joined one is taken, which it changes by itself.
 */
const wanted = (cameras: readonly PhoneCamera[], facing: CameraFacing) => cameras.filter((camera) => camera.facing === facing
  && !(facing === 'front' && (camera.lens === 'outer' || camera.lens === 'inner') && camera.towardsUser !== true));

/** What 標準 sees, as near as the list tells: the wide camera at 1280 x 720. */
export function standardView(cameras: readonly PhoneCamera[], facing: CameraFacing): CameraChoice | null {
  const [wide] = cameras.filter((camera) => camera.facing === facing && camera.lens === 'wide');
  return wide ? choices(wide).filter(({ format }) => format.width === 1280 && format.height === 720).sort((a, b) => b.fov - a.fov)[0] ?? null : null;
}

/** Half a degree is not less. */
const LESS = 0.5;

/**
 * The view to open on a screen that is `upright` or lies: what sees the
 * largest part of a wall, but never a lying picture on an upright screen, nor
 * one that sees less than 標準 across or down. Of views that see the same, one
 * that stands as the screen does. Null: 標準 is best.
 */
export function widestView(cameras: readonly PhoneCamera[], facing: CameraFacing, upright = true): CameraChoice | null {
  const standard = standardView(cameras, facing)?.seen;
  const all = wanted(cameras, facing).flatMap(choices).filter(({ ratio, seen }) => !(upright && lies(ratio))
    && (!standard || (seen.across >= standard.across - LESS && seen.down >= standard.down - LESS)));
  const across = ({ ratio }: CameraChoice) => Number(!upright && ratio !== '1:1' && !lies(ratio));
  return widest(all).sort((a, b) => across(a) - across(b) || cheaper(a, b))[0] ?? null;
}

/** The different views of the camera in use, the best one first, then as much as they see, those that do not stand as the screen does last. */
export function viewsOf(cameras: readonly PhoneCamera[], facing: CameraFacing, upright = true): CameraChoice[] {
  const best = widestView(cameras, facing, upright) ?? widestOf(wanted(cameras, facing));
  if (!best) return [];
  const shapes = new Map<ViewRatio, CameraChoice[]>();
  for (const choice of choices(best.camera)) shapes.set(choice.ratio, [...shapes.get(choice.ratio) ?? [], choice]);
  const last = ({ ratio }: CameraChoice) => Number(ratio !== '1:1' && lies(ratio) === upright);
  return [...shapes.values()].map((all) => widest(all).sort(cheaper)[0])
    .sort((a, b) => Number(b.ratio === best.ratio) - Number(a.ratio === best.ratio) || last(a) - last(b) || wallSeen(b) - wallSeen(a));
}

/** The view a setting asks for; null: 標準. */
export function viewFor(width: CameraWidth, cameras: readonly PhoneCamera[], facing: CameraFacing, upright = true): CameraChoice | null {
  if (width === 'standard') return null;
  return viewsOf(cameras, facing, upright).find(({ ratio }) => ratio === width) ?? widestView(cameras, facing, upright);
}

/** The shape frames came in and its degrees across the sensor's width, where that is not the shape asked for. */
export function shapeOfFrame(format: CameraFormat | undefined, width: number, height: number): CameraFormat['shapes'][number] | null {
  return format?.shapes.find(({ shape }) => {
    const [x, y] = shape.split(':').map(Number);
    return Math.abs(width / height / (x / y) - 1) < 0.02;
  }) ?? null;
}
