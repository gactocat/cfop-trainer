// The little linear algebra the video reader needs: 3x3 matrices (row by
// row) and vectors, small systems of equations, and the rotation nearest to
// a matrix. Pure.

/** Nine numbers, row by row. */
export type Mat3 = readonly number[];
export type Vec3 = readonly [number, number, number];

export const IDENTITY3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function multiply3(a: Mat3, b: Mat3): Mat3 {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  }
  return out;
}

export const transpose3 = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

export const apply3 = (m: Mat3, [x, y, z]: Vec3): Vec3 => [
  m[0] * x + m[1] * y + m[2] * z,
  m[3] * x + m[4] * y + m[5] * z,
  m[6] * x + m[7] * y + m[8] * z,
];

/** trace(aᵀ b): 3 for the same rotation, less the further apart. */
export function sameness(a: Mat3, b: Mat3): number {
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += a[i] * b[i];
  return sum;
}

const DEGREES = 180 / Math.PI;

/** The angle between two rotations, degrees. */
export const angleBetween = (a: Mat3, b: Mat3): number => Math.acos(Math.min(1, Math.max(-1, (sameness(a, b) - 1) / 2))) * DEGREES;

/** The rotation about `axis` (a unit vector) by `radians`, right-handed. */
export function rotationAbout([x, y, z]: Vec3, radians: number): Mat3 {
  const c = Math.cos(radians), s = Math.sin(radians), k = 1 - c;
  return [
    c + x * x * k, x * y * k - z * s, x * z * k + y * s,
    y * x * k + z * s, c + y * y * k, y * z * k - x * s,
    z * x * k - y * s, z * y * k + x * s, c + z * z * k,
  ];
}

/** The rotation a rotation vector stands for (its axis, as long as its angle). */
export function rotationOf(v: Vec3): Mat3 {
  const angle = Math.hypot(...v);
  return angle < 1e-12 ? IDENTITY3 : rotationAbout([v[0] / angle, v[1] / angle, v[2] / angle], angle);
}

/** x with A x = b, by elimination; `a` is n rows of n and is used up, as is `b`. Null when there is none. */
export function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (!(Math.abs(a[pivot][col]) > 0)) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let r = col + 1; r < n; r++) {
      const f = a[r][col] / a[col][col];
      if (f === 0) continue;
      for (let c = col; c < n; c++) a[r][c] -= f * a[col][c];
      b[r] -= f * b[col];
    }
  }
  const x = new Array<number>(n);
  for (let r = n - 1; r >= 0; r--) {
    let sum = b[r];
    for (let c = r + 1; c < n; c++) sum -= a[r][c] * x[c];
    x[r] = sum / a[r][r];
  }
  return x;
}

/**
 * The rotation nearest to a matrix (the one with the largest trace(Rᵀ M)),
 * by Horn's quaternion: the eigenvector of the largest eigenvalue of a
 * symmetric 4x4 matrix, found with Jacobi rotations.
 */
export function nearestRotation(m: Mat3): Mat3 {
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = m;
  const a = [
    [xx + yy + zz, zy - yz, xz - zx, yx - xy],
    [zy - yz, xx - yy - zz, xy + yx, xz + zx],
    [xz - zx, xy + yx, yy - xx - zz, yz + zy],
    [yx - xy, xz + zx, yz + zy, zz - xx - yy],
  ];
  const v = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0, size = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { if (i === j) size += a[i][i] ** 2; else off += a[i][j] ** 2; }
    if (off <= 1e-30 * size) break;
    for (let p = 0; p < 3; p++) {
      for (let q = p + 1; q < 4; q++) {
        if (a[p][q] === 0) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < 4; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]];
        for (let k = 0; k < 4; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]];
        for (let k = 0; k < 4; k++) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]];
      }
    }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (a[i][i] > a[best][best]) best = i;
  const [w, x, y, z] = v.map((row) => row[best]);
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}
