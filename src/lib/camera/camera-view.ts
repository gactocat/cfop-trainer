// Which of the phone's cameras, and which of its formats, sees the most
// (docs/camera-solve.md, "The widest view"). The app tells what there is
// (CameraFramesPlugin.swift, `cameras`) and is told what to open, so that the
// choice can be checked without the phones (scripts/verify-camera-view.mts).
// Pure.

import type { CameraFacing } from './camera-source';

/** How much is seen: the widest there is, or as other apps take video. */
export type CameraWidth = 'wide' | 'standard';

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
}

/** The short side frames are taken at: a wide view shows the cube less than half as large, and this gives most of its pixels back. */
export const WIDE_SHORT_SIDE = 1080;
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

const choices = (camera: PhoneCamera): CameraChoice[] => camera.formats.flatMap((format): CameraChoice[] => (format.shapes.length
  ? format.shapes.map(({ shape, fov }) => ({ camera, format, shape, fov, ...cutTo(shape, format) }))
  : [{ camera, format, shape: null, fov: format.fov, width: format.width, height: format.height }]))
  .filter(({ fov }) => fov > 0 && fov < 180);

/** Of views alike, the one that costs least for the pixels wanted. */
function cheaper(a: CameraChoice, b: CameraChoice): number {
  const [short, other] = [a, b].map(({ width, height }) => Math.min(width, height));
  const enough = Number(other >= WIDE_SHORT_SIDE) - Number(short >= WIDE_SHORT_SIDE);
  if (enough) return enough;
  // iOS follows the phone being opened and closed with the joined one.
  if (a.camera.joined !== b.camera.joined) return a.camera.joined ? -1 : 1;
  return (short >= WIDE_SHORT_SIDE ? short - other : other - short) || a.width * a.height - b.width * b.height || a.format.fps - b.format.fps;
}

/** The widest view of these cameras; null without any. */
export function widestOf(cameras: readonly PhoneCamera[]): CameraChoice | null {
  const all = cameras.flatMap(choices);
  const most = Math.max(...all.map(wallSeen));
  return all.filter((choice) => wallSeen(choice) >= most * ALIKE).sort(cheaper)[0] ?? null;
}

/**
 * The view to open. A foldable has a front camera on each side, and the one
 * that looks away is not wanted however wide it is; when iOS does not say
 * which that is, the joined one is taken, which it changes by itself.
 */
export function widestView(cameras: readonly PhoneCamera[], facing: CameraFacing): CameraChoice | null {
  return widestOf(cameras.filter((camera) => camera.facing === facing
    && !(facing === 'front' && (camera.lens === 'outer' || camera.lens === 'inner') && camera.towardsUser !== true)));
}
