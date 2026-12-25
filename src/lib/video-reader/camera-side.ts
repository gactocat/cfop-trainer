// Which side of the cube a video's camera looks at. The picture does not say
// it: the same solve filmed from the front, with a B where an F was made,
// looks alike. So the reader takes the camera to be opposite the solver, and
// who made the video can say otherwise: every hold then turns about the
// upright axis, which changes the moves' names and no turn. The camera stays
// where it is, so one answer is for all solves of a video. Pure.

import { colourFrame, frameColours, rotateFrame } from '@/lib/smart-cube/holding';
import type { Hold } from '@/lib/smart-cube/holds';
import { FACE_AXIS } from '@/lib/video-reader/cube-tables';
import { apply3, multiply3, rotationAbout, transpose3, type Mat3, type Vec3 } from '@/lib/video-reader/linear';

const DEGREES = 180 / Math.PI;
const round = (degrees: number) => ((degrees % 360) + 360) % 360;
/** How far apart two directions are. */
const apart = (a: number, b: number) => 180 - Math.abs(180 - round(a - b));

/**
 * The direction of the camera as the solver sees it, about their upright
 * axis: 0 is F, 90 R, 180 B, 270 L. `view` takes the solver's axes to the
 * camera's (right, down, away from it). Seen from straight above, it is the side at the
 * bottom of the picture.
 */
export function cameraDirection(view: Mat3): number {
  const x = view[3] - view[6], z = view[5] - view[8];
  return round(Math.atan2(x, z) * DEGREES);
}

/** The camera as it is taken to be until somebody says otherwise. */
export const OPPOSITE_THE_SOLVER = 180;

/** The quarter turns (0 to 3) of the holds after which a camera at `from` is nearest to `to`. */
export const quartersTo = (from: number, to: number): number => [0, 1, 2, 3].reduce((best, quarters) => (apart(from - quarters * 90, to) < apart(from - best * 90, to) ? quarters : best));

/** The holds with the cube turned about the solver's upright axis: after one quarter their R is their F. */
export function turnedHolds(holds: readonly Hold[], quarters: number): Hold[] {
  return holds.map(({ t, holding }) => ({ t, holding: frameColours(rotateFrame(colourFrame(holding)!, 'y', quarters)) }));
}

const SIDES = ['F', 'FR', 'R', 'BR', 'B', 'BL', 'L', 'FL'] as const;
export type CameraSide = (typeof SIDES)[number];
/** The four answers there are for a camera at `direction`, by what is nearest to it: each with its own direction. */
export function sideChoices(direction: number): { side: CameraSide; direction: number }[] {
  return [0, 1, 2, 3].map((quarters) => round(direction + quarters * 90))
    .map((at) => ({ side: SIDES[Math.round(at / 45) % 8], direction: at }))
    .sort((a, b) => SIDES.indexOf(a.side) - SIDES.indexOf(b.side));
}

/**
 * The view with the solver's top where `top`, a face of the cube, was on these
 * frames: after the cross that is the side opposite it, whatever the camera's
 * height made of it. Their front stays as near as it can to where the camera is not.
 */
export function uprightView(view: Mat3, poses: readonly (Mat3 | null)[], top: number): Mat3 {
  const sum = [0, 0, 0], toSolver = transpose3(view);
  for (const pose of poses) if (pose) apply3(multiply3(toSolver, pose), FACE_AXIS[top]).forEach((v, i) => { sum[i] += v; });
  const size = Math.hypot(...sum), [x, y, z] = sum.map((v) => v / (size || 1));
  const along = (axis: Vec3) => axis[0] * x + axis[1] * y + axis[2] * z;
  const up = FACE_AXIS.reduce((best, axis) => (along(axis) > along(best) ? axis : best));
  if (up[1] === 1) return view;
  // A rotation that takes the solver's real top to where `up` was.
  const tilt = up[1] === -1 ? rotationAbout([1, 0, 0], Math.PI) : rotationAbout([up[2], 0, -up[0]], Math.PI / 2);
  return turnedView(multiply3(view, tilt), OPPOSITE_THE_SOLVER);
}

/** The view with the camera as near to `direction` as quarter turns bring it. */
export function turnedView(view: Mat3, direction: number): Mat3 {
  const quarters = quartersTo(cameraDirection(view), direction);
  return quarters ? multiply3(view, rotationAbout([0, 1, 0], (quarters * Math.PI) / 2)) : view;
}
