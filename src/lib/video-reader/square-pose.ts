// Where a camera sees the cube from its faces' corners: the rotation and
// place that put the corners where they were seen, found by a direct guess
// for one face and then by least squares over every corner. Pure.

import { multiply3, nearestRotation, rotationAbout, rotationOf, solveLinear, type Mat3, type Vec3 } from '@/lib/video-reader/linear';
import { fourPointMap } from '@/lib/video-reader/picture';

/** A camera without distortion: its focal length and the middle of the picture, in pixels. */
export interface Camera {
  focal: number;
  x: number;
  y: number;
}

export interface Pose {
  /** Cube to camera (x right, y down, z away). */
  rotation: Mat3;
  place: Vec3;
  /** How far off the corners are, in pixels (root mean square). */
  error: number;
}

/** Half the cube's side; a cubie's side is 1. */
const HALF = 1.5;
/** A face's corners in its own frame (right, up, out), in the order the network gives them. */
export const FACE_CORNERS: readonly Vec3[] = [[-HALF, HALF, HALF], [HALF, HALF, HALF], [HALF, -HALF, HALF], [-HALF, -HALF, HALF]];
const FLAT_CORNERS: readonly Vec3[] = FACE_CORNERS.map(([x, y]) => [x, y, 0]);

/** Damped Gauss-Newton from a first guess, on the distance between the corners as seen and as they would be. */
function refine(points: readonly Vec3[], seen: ArrayLike<number>, camera: Camera, from: Omit<Pose, 'error'>): Pose {
  const { focal } = camera;
  const project = (m: Mat3, [tx, ty, tz]: Vec3) => {
    const at: number[] = [], miss: number[] = [];
    let error = 0, inFront = true;
    points.forEach(([X, Y, Z], i) => {
      const x = m[0] * X + m[1] * Y + m[2] * Z + tx, y = m[3] * X + m[4] * Y + m[5] * Z + ty, z = m[6] * X + m[7] * Y + m[8] * Z + tz;
      const du = seen[i * 2] - ((focal * x) / z + camera.x), dv = seen[i * 2 + 1] - ((focal * y) / z + camera.y);
      at.push(x, y, z);
      miss.push(du, dv);
      error += du * du + dv * dv;
      inFront &&= z > 0;
    });
    return { at, miss, error, inFront };
  };
  let { rotation, place } = from;
  let now = project(rotation, place);
  let damping = 1e-3;
  for (let round = 0; round < 15; round++) {
    // Normal equations over a small rotation (first three) and a shift.
    const A = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
    const g = new Array<number>(6).fill(0);
    for (let i = 0; i < points.length; i++) {
      const x = now.at[i * 3], y = now.at[i * 3 + 1], z = now.at[i * 3 + 2];
      const rx = x - place[0], ry = y - place[1], rz = z - place[2];
      const f = focal / z, ux = (-focal * x) / (z * z), vy = (-focal * y) / (z * z);
      const rows = [
        [ry * ux, rz * f - rx * ux, -ry * f, f, 0, ux],
        [ry * vy - rz * f, -rx * vy, rx * f, 0, f, vy],
      ];
      rows.forEach((row, k) => {
        for (let a = 0; a < 6; a++) {
          g[a] += row[a] * now.miss[i * 2 + k];
          for (let b = 0; b < 6; b++) A[a][b] += row[a] * row[b];
        }
      });
    }
    const step = solveLinear(A.map((row, a) => row.map((v, b) => (a === b ? v * (1 + damping) : v))), g);
    if (!step) break;
    const rotationNext = multiply3(rotationOf([step[0], step[1], step[2]]), rotation);
    const placeNext: Vec3 = [place[0] + step[3], place[1] + step[4], place[2] + step[5]];
    const next = project(rotationNext, placeNext);
    if (next.error < now.error && next.inFront) {
      const settled = now.error - next.error < 1e-10 * now.error;
      [rotation, place, now] = [rotationNext, placeNext, next];
      damping *= 0.2;
      if (settled) break;
    } else damping *= 8;
  }
  return { rotation, place, error: Math.sqrt(now.error / points.length) };
}

/**
 * The two ways one face can be seen as four corners (a square leaning one
 * way looks much like one leaning the other), the better first. The place is
 * the face's centre, not the cube's.
 */
export function facePoses(corners: ArrayLike<number>, camera: Camera): Pose[] {
  const map = fourPointMap(FLAT_CORNERS.flatMap(([x, y]) => [x, y]), corners);
  if (!map) return [];
  const toRay: Mat3 = [1 / camera.focal, 0, -camera.x / camera.focal, 0, 1 / camera.focal, -camera.y / camera.focal, 0, 0, 1];
  let h = multiply3(toRay, map);
  const size = Math.sqrt(Math.hypot(h[0], h[3], h[6]) * Math.hypot(h[1], h[4], h[7])) * (h[8] < 0 ? -1 : 1);
  h = h.map((v) => v / size);
  const [ax, bx, tx, ay, by, ty, az, bz, tz] = h;
  const guess = nearestRotation([ax, bx, ay * bz - az * by, ay, by, az * bx - ax * bz, az, bz, ax * by - ay * bx]);
  const first = refine(FLAT_CORNERS, corners, camera, { rotation: guess, place: [tx, ty, tz] });
  // The other: half a turn about the line of sight, the face turned over with it.
  const away = Math.hypot(...first.place);
  const sight = first.place.map((v) => v / away) as unknown as Vec3;
  const over = multiply3(multiply3(rotationAbout(sight, Math.PI), first.rotation), [-1, 0, 0, 0, -1, 0, 0, 0, 1]);
  const second = refine(FLAT_CORNERS, corners, camera, { rotation: over, place: first.place });
  return [first, second].filter((pose) => pose.rotation.every(Number.isFinite)).sort((a, b) => a.error - b.error);
}

/**
 * The cube's pose from several faces, the first standing as the cube does:
 * from both ways the first can be seen, the one that fits every corner best.
 */
export function cubePose(points: readonly Vec3[], corners: ArrayLike<number>, camera: Camera): Pose | null {
  let best: Pose | null = null;
  for (const { rotation, place } of facePoses(Array.from(corners).slice(0, 8), camera)) {
    const centre: Vec3 = [place[0] - HALF * rotation[2], place[1] - HALF * rotation[5], place[2] - HALF * rotation[8]];
    const pose = refine(points, corners, camera, { rotation, place: centre });
    if (pose.rotation.every(Number.isFinite) && (!best || pose.error < best.error)) best = pose;
  }
  return best;
}

