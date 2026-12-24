// How far two pictures of one size are apart: the mean and the share of pixels off by more than 24 of 255. node diff.mjs a.png b.png
import { execFileSync } from 'node:child_process';
const raw = (f) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
const [a, b] = process.argv.slice(2, 4).map(raw);
let sum = 0, off = 0, cube = 0;
for (let i = 0; i < a.length; i += 3) {
  const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
  if (Math.abs(a[i] - a[0]) + Math.abs(a[i + 1] - a[1]) > 6 || Math.abs(b[i] - b[0]) > 6) cube++;
  sum += d; if (d > 24) off++;
}
console.log(`mean over the cube ${(sum / cube).toFixed(2)}, off by >24: ${((off / cube) * 100).toFixed(1)}%`);
