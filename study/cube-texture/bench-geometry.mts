import { boxMesh, stickerMesh } from '@/lib/cube-look-study';
for (const [name, f] of [['box .1', () => boxMesh(0.1)], ['sticker c', () => stickerMesh(0.14, 0.032, 0.065, 0.3, 0.93)], ['sticker flat', () => stickerMesh(0.14, 0, 0)]] as const) {
  let t = performance.now(); const g = f(); const first = performance.now() - t;
  t = performance.now(); for (let i = 0; i < 50; i++) f(); const avg = (performance.now() - t) / 50;
  console.log(name, 'verts', g.positions.length / 3, 'first ms', first.toFixed(2), 'avg ms', avg.toFixed(3), 'bytes (pos+normal)', g.positions.length * 4 * 2);
}
