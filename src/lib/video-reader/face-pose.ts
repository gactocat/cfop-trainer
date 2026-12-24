// Step 2: which way each seen face points, and how the cube stands in front
// of the camera. Faces that share an edge in the picture are put together
// into one cube; its frame is then kept the same from frame to frame, so a
// turned hand is seen as a rotation and not as another cube. What colours
// the frame's faces have is not known here: that comes out of the search
// (search-turns.ts). Pure.

import { compose, INVERSE, ROTATION, STANDINGS, standingOf } from '@/lib/video-reader/cube-tables';
import { quadArea, type FoundFace } from '@/lib/video-reader/find-faces';
import { apply3, multiply3, sameness, transpose3, type Mat3, type Vec3 } from '@/lib/video-reader/linear';
import { cubePose, FACE_CORNERS, facePoses, type Camera } from '@/lib/video-reader/square-pose';

/** Faces of one cube a camera can see. */
export const MOST_SEEN = 3;
/** The score a face needs to be used. */
const USED_SCORE = 0.3;
/** The smallest area (px²) of the frame's main face, and of the others. */
const MAIN_AREA = 400;
const OTHER_AREA = 150;
/** Two faces share an edge when its ends are off by less than this part of its length. */
const EDGE_ERROR = 0.3;
/** What a pixel of a pose's error counts against staying near the last frame's pose. */
const ERROR_COST = 0.02;
/** A phone's focal length over the longer side of its picture. */
const FOCAL = 1.1;

export interface SeenFace {
  /** Which way it points: its standing in the tracked frame (cube-tables.ts). */
  facing: number;
  corners: Float64Array;
}

export interface SeenCube {
  faces: SeenFace[];
  /** Tracked frame to camera; null when no face was seen. */
  pose: Mat3 | null;
}

/** `focal` in the picture's pixels, where the camera says it. */
export const cameraOf = (width: number, height: number, focal = Math.max(width, height) * FOCAL): Camera => ({ focal, x: width / 2, y: height / 2 });

// A face's edges in its own frame, from corner i to the next: the way each
// runs, and the way out of the face across it.
const EDGE_ALONG: readonly Vec3[] = [[1, 0, 0], [0, -1, 0], [-1, 0, 0], [0, 1, 0]];
const EDGE_OUT: readonly Vec3[] = [[0, 1, 0], [1, 0, 0], [0, -1, 0], [-1, 0, 0]];
const columns = (a: Vec3, b: Vec3, c: Vec3): Mat3 => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
/** The face over edge i of a face, met at its own edge j (which runs the other way): how it stands in the first one's frame. */
const ACROSS = EDGE_ALONG.map((along, i) => EDGE_ALONG.map((theirs, j) => standingOf(multiply3(
  columns([-along[0], -along[1], -along[2]], [0, 0, 1], EDGE_OUT[i]),
  transpose3(columns(theirs, EDGE_OUT[j], [0, 0, 1])),
))));

const distance = (a: Float64Array, i: number, b: Float64Array, j: number) => Math.hypot(a[i * 2] - b[j * 2], a[i * 2 + 1] - b[j * 2 + 1]);

/** The faces of one frame put together: each with how it stands in the first one's frame. The first is the largest and surest. */
function putTogether(found: readonly FoundFace[]): SeenFace[] {
  const faces = found.filter((face) => face.score > USED_SCORE)
    .map(({ score, corners }) => ({ corners, area: quadArea(corners), score }))
    .sort((a, b) => b.area * b.score - a.area * a.score);
  if (!faces.length || faces[0].area < MAIN_AREA) return [];
  // In the order they are joined; twice, as one may join through another after it.
  const joined = new Map<number, number>([[0, 0]]);
  for (let round = 0; round < 2; round++) {
    for (let b = 1; b < faces.length; b++) {
      if (joined.has(b) || faces[b].area < OTHER_AREA) continue;
      let best = { error: EDGE_ERROR, facing: -1 };
      for (const [a, standing] of joined) {
        for (let i = 0; i < 4; i++) {
          const length = distance(faces[a].corners, i, faces[a].corners, (i + 1) % 4) + 1e-6;
          for (let j = 0; j < 4; j++) {
            const error = (distance(faces[a].corners, i, faces[b].corners, (j + 1) % 4) + distance(faces[a].corners, (i + 1) % 4, faces[b].corners, j)) / (2 * length);
            if (error < best.error) best = { error, facing: compose(standing, ACROSS[i][j]) };
          }
        }
      }
      if (best.facing < 0) continue;
      // Not a side already seen, nor the one opposite it.
      const out = (facing: number) => apply3(ROTATION[facing], [0, 0, 1]);
      const [x, y, z] = out(best.facing);
      const taken = [...joined.values()].some((other) => { const o = out(other); return x * o[0] + y * o[1] + z * o[2] !== 0; });
      if (!taken) joined.set(b, best.facing);
    }
  }
  return [...joined].slice(0, MOST_SEEN).map(([i, facing]) => ({ facing, corners: faces[i].corners }));
}

/** Follows how the cube stands through a video's frames, given in order. */
export function createPoseTracker(camera: Camera) {
  let last: Mat3 | null = null;
  return {
    next(found: readonly FoundFace[]): SeenCube {
      const faces = putTogether(found);
      if (!faces.length) return { faces: [], pose: null };
      let poses: { rotation: Mat3; error: number }[];
      if (faces.length === 1) poses = facePoses(faces[0].corners, camera);
      else {
        const pose = cubePose(
          faces.flatMap(({ facing }) => FACE_CORNERS.map((corner) => apply3(ROTATION[facing], corner))),
          faces.flatMap(({ corners }) => [...corners]),
          camera,
        );
        // The faces agree on one: its error is no reason against it.
        poses = pose ? [{ rotation: pose.rotation, error: 0 }] : [];
      }
      if (!poses.length) return { faces: [], pose: null };
      // The first face may be any of the cube's: of the 24 frames, the one nearest the last.
      let best = { rotation: poses[0].rotation, frame: 0, score: -Infinity };
      if (last) {
        for (const { rotation, error } of poses) {
          const turned = multiply3(transpose3(last), rotation);
          for (let frame = 0; frame < STANDINGS; frame++) {
            const score = sameness(transpose3(turned), ROTATION[frame]) - ERROR_COST * error;
            if (score >= best.score) best = { rotation, frame, score };
          }
        }
      }
      last = multiply3(best.rotation, ROTATION[best.frame]);
      return { faces: faces.map(({ facing, corners }) => ({ facing: compose(INVERSE[best.frame], facing), corners })), pose: last };
    },
  };
}
