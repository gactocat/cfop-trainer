import { FLAT_HALF, playerProjector, type Vec } from '@/lib/flat-cube';

// Where a press starts a solve timed by hand: on the 3D cube as it is drawn,
// not on the empty corners of its square canvas.
// Checked in browsers by scripts/verify-hold-area-browser.mts.

/** How far outside a part a fingertip still counts as on it (CSS px). */
export const START_REACH = 12;

/**
 * The cube's outline in its player, as shares of the player's width and
 * height. A solve's cube is always seen from the same side, however it is
 * held (its player cannot be dragged), so this is worked out once: the six
 * corners round the one nearest the eye, in order.
 */
const project = playerProjector(FLAT_HALF);
const CORNERS: Vec[] = [[1, 1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]];
export const CUBE_OUTLINE: readonly (readonly [number, number])[] = CORNERS.map((corner) => {
  const [x, y] = project([corner[0] * 1.5, corner[1] * 1.5, corner[2] * 1.5]);
  return [(x / FLAT_HALF + 1) / 2, (y / FLAT_HALF + 1) / 2];
});

/** Whether a point is on the cube drawn in the player at `box`, or within `reach` of it. */
export function onDrawnCube(x: number, y: number, box: { left: number; top: number; width: number; height: number }, reach = START_REACH): boolean {
  if (box.width <= 0 || box.height <= 0) return false;
  const points = CUBE_OUTLINE.map(([u, v]) => [box.left + u * box.width, box.top + v * box.height] as const);
  let left = 0;
  let right = 0;
  let nearest = Infinity;
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length];
    const [ex, ey, px, py] = [bx - ax, by - ay, x - ax, y - ay];
    if (ex * py - ey * px >= 0) left++;
    else right++;
    const along = Math.min(1, Math.max(0, (px * ex + py * ey) / (ex * ex + ey * ey)));
    nearest = Math.min(nearest, Math.hypot(px - along * ex, py - along * ey));
  });
  // On the same side of every edge: inside.
  return left === 0 || right === 0 || nearest <= reach;
}
