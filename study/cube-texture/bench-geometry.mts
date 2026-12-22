// Vertex counts, buffer bytes and build time of each look's shared geometry.
import { boxMesh, stickerMesh } from '@/lib/cube-look-study';
const cases = [
  ['today box (n=8, positions only)', () => ({ positions: boxMesh(0.06, 8).positions, normals: [] as number[] })],
  ['today sticker (positions only)', () => ({ positions: stickerMesh(0.14, 0, 0).positions, normals: [] as number[] })],
  ['a box (n=8 + normals)', () => boxMesh(0.06, 8)],
  ['a sticker (flat + normals)', () => stickerMesh(0.14, 0, 0)],
  ['b box lite (n=6)', () => boxMesh(0.07, 6)],
  ['b sticker lite', () => stickerMesh(0.14, 0.03, 0.06, 0.2, 0.97, true)],
  ['c/d box lite (n=6)', () => boxMesh(0.1, 6)],
  ['c/d sticker lite', () => stickerMesh(0.14, 0.032, 0.065, 0.3, 0.93, true)],
  ['c sticker full', () => stickerMesh(0.14, 0.032, 0.065, 0.3, 0.93, false)],
] as const;
for (const [name, f] of cases) {
  let t = performance.now(); const g = f(); const first = performance.now() - t;
  t = performance.now(); for (let i = 0; i < 50; i++) f(); const avg = (performance.now() - t) / 50;
  const v = g.positions.length / 3;
  console.log(`${name}: ${v} verts, ${v / 3} tris, ${((g.positions.length + g.normals.length) * 4 / 1024).toFixed(1)} KiB, first build ${first.toFixed(2)} ms, warm ${avg.toFixed(3)} ms`);
}
