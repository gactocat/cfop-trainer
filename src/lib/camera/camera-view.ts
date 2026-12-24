// The phone's cameras to choose from, and the format each is read in, from how
// far (docs/camera-solve.md, "The cameras"). The app tells what there is
// (CameraFramesPlugin.swift, `cameras`) and is told what to open, so that the
// choice can be checked without the phones (scripts/verify-camera-view.mts).
// Pure.

import type { CameraFacing } from './camera-source';

/** The shape of a picture on the screen, across to down. */
export type ViewRatio = `${number}:${number}`;
/** A camera to choose: a foldable's front ones of a kind are one. */
export type CameraKind = 'front-wide' | 'front-ultra-wide' | 'back-wide' | 'back-ultra-wide' | 'back-telephoto';
export const CAMERA_KINDS: readonly CameraKind[] = ['front-wide', 'front-ultra-wide', 'back-wide', 'back-ultra-wide', 'back-telephoto'];
export const facingOf = (kind: CameraKind): CameraFacing => (kind.startsWith('front') ? 'front' : 'back');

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

/** The cube seen, across, and the pixels it needs of it to be read for certain. In a video made smaller it is read at 65. */
const CUBE_CM = 7;
const CUBE_PX = 90;
/** No format of more pixels than 4K video. */
const MOST_PIXELS = 3840 * 2160;
/** Of what a camera sees at its widest, this much is wanted: more of its pixels on less may read a cube twice as far away. */
const ENOUGH = 0.65;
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

/** Of views alike, the one that costs least. */
function cheaper(a: CameraChoice, b: CameraChoice): number {
  if (!a.format.tenBit !== !b.format.tenBit) return a.format.tenBit ? 1 : -1;
  return a.width * a.height - b.width * b.height || a.format.fps - b.format.fps;
}

/** Of these, the ones that see most, or as good as. */
function widest(all: readonly CameraChoice[]): CameraChoice[] {
  const most = Math.max(...all.map(wallSeen));
  return all.filter((choice) => wallSeen(choice) >= most * ALIKE);
}

/** The widest view of these cameras, however it lies, for the measurements; null without any. */
export function widestOf(cameras: readonly PhoneCamera[]): CameraChoice | null {
  return widest(cameras.flatMap(choices)).sort(cheaper)[0] ?? null;
}

/**
 * The cameras of a side. A foldable has a front camera on each side, and
 * the one that looks away is not wanted however wide it is; when iOS does not
 * say which that is, the joined one is taken, which it changes by itself.
 */
const wanted = (cameras: readonly PhoneCamera[], facing: CameraFacing) => cameras.filter((camera) => camera.facing === facing
  && !(facing === 'front' && (camera.lens === 'outer' || camera.lens === 'inner') && camera.towardsUser !== true));

const lensOf = (kind: CameraKind) => kind.slice(kind.indexOf('-') + 1);
/** A foldable's front cameras of a side are ultra-wide ones. */
const isOf = (kind: CameraKind) => (camera: PhoneCamera) => (camera.lens === 'outer' || camera.lens === 'inner' ? 'ultra-wide' : camera.lens) === lensOf(kind);

/** How far away the cube can be read (cm). */
const reachOf = ({ width, fov }: CameraChoice) => (focalOf(width, fov) * CUBE_CM) / CUBE_PX;

/**
 * The format that reads the cube from farthest away, of those that see most of
 * what the camera can: on an upright screen never a lying picture, of formats
 * that reach as far the one that sees more, then the smaller one.
 */
function farthest(camera: PhoneCamera, upright: boolean): CameraChoice | null {
  // Of a square sensor's formats those without a square are for photos, or cut out of it with degrees said across either side.
  const whole = ({ format }: CameraChoice) => format.shapes.some(({ shape }) => shape === '1:1'), each = choices(camera);
  const all = each.some(whole) ? each.filter(whole) : each, standing = all.filter(({ ratio }) => !(upright && lies(ratio))), possible = standing.length ? standing : all;
  const video = possible.filter(({ width, height }) => width * height <= MOST_PIXELS), wide = video.length ? video : possible;
  if (!wide.length) return null;
  const most = Math.max(...wide.map(wallSeen)), seeing = wide.filter((choice) => wallSeen(choice) >= most * ENOUGH);
  const far = Math.max(...seeing.map(reachOf));
  // Of views alike, on a screen on its side, one that lies.
  const stands = ({ ratio }: CameraChoice) => Number(!upright && ratio !== '1:1' && !lies(ratio));
  return widest(seeing.filter((choice) => reachOf(choice) >= far * ALIKE)).sort((a, b) => stands(a) - stands(b) || cheaper(a, b))[0];
}

export interface CameraOption {
  kind: CameraKind;
  choice: CameraChoice;
  /** The cube is read from as far as this (cm), rounded down to 10. */
  reach: number;
}

/** The phone's cameras to choose from, each as it is opened. */
export function cameraOptions(cameras: readonly PhoneCamera[], upright = true): CameraOption[] {
  return CAMERA_KINDS.flatMap((kind) => {
    // A foldable's joined one, which iOS changes as the phone is opened, unless the one that looks at the user sees more.
    const all = wanted(cameras, facingOf(kind)).filter(isOf(kind)).flatMap((camera) => widestOf([camera]) ?? []);
    const [first] = widest(all).sort((a, b) => Number(b.camera.joined) - Number(a.camera.joined)), choice = first && farthest(first.camera, upright);
    return choice ? [{ kind, choice, reach: Math.floor(reachOf(choice) / 10) * 10 }] : [];
  });
}

/** What was chosen before there was a choice of cameras: a side, and its widest view or 標準. */
export interface OldView { facing: CameraFacing; view: string }

/** The option chosen: a phone without that camera has the widest one of the same side, as one nobody has chosen on. */
export function chosenOption(options: readonly CameraOption[], kind: CameraKind | null, { facing, view }: OldView): CameraOption | null {
  const side = kind ? facingOf(kind) : facing, named = kind ?? (view === 'standard' ? `${side}-wide` as const : null);
  const beside = options.filter((option) => facingOf(option.kind) === side && lensOf(option.kind) !== 'telephoto');
  return options.find((option) => option.kind === named) ?? [...beside].sort((a, b) => wallSeen(b.choice) - wallSeen(a.choice))[0] ?? options[0] ?? null;
}

/** The shape frames came in and its degrees across the sensor's width, where that is not the shape asked for. */
export function shapeOfFrame(format: CameraFormat | undefined, width: number, height: number): CameraFormat['shapes'][number] | null {
  return format?.shapes.find(({ shape }) => {
    const [x, y] = shape.split(':').map(Number);
    return Math.abs(width / height / (x / y) - 1) < 0.02;
  }) ?? null;
}
