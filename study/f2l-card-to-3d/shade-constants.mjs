// The light of cube-look.ts's shader at a sticker's and a body's flat parts,
// for each face in view: a colour comes out as base * k + add. The numbers
// in src/lib/lit-cube.ts are these. Also how much it varies over a face, and
// at the rims.
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const KEY = norm([-0.3, 0.55, 0.78]);
const STICKER = { ambient: 0.76, diffuse: 0.3, spec: 0.3, shine: 64, sheen: 0.07, sheenShine: 16, edge: 0.4, env: 0.18, fresnel: 0.5 };
const BODY = { ambient: 0.62, diffuse: 0.46, spec: 0.3, shine: 30, sheen: 0, sheenShine: 8, edge: 0.3, env: 0.2, fresnel: 0.6 };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lat = 35 * Math.PI / 180, lon = 30 * Math.PI / 180;
const back = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
const right = [Math.cos(lon), 0, -Math.sin(lon)];
const up = [-Math.sin(lat) * Math.sin(lon), Math.cos(lat), -Math.sin(lat) * Math.cos(lon)];
const view = (p) => [dot(p, right), dot(p, up), dot(p, back)];
function light(n0, p, s) {
  const n = norm(view(n0)); const at = view(p); const v = norm([-at[0], -at[1], 18 - at[2]]);
  let k = s.ambient + s.diffuse * (0.5 + 0.5 * dot(n, KEY));
  const nh = Math.max(dot(n, norm(KEY.map((x, i) => x + v[i]))), 0);
  const spec = s.spec * nh ** s.shine + s.sheen * nh ** s.sheenShine;
  const nv = Math.min(1, Math.max(0, dot(n, v)));
  k *= 1 - s.edge + s.edge * smooth(0, 0.45, nv);
  const r = n.map((x, i) => 2 * nv * x - v[i]);
  const box = smooth(0.15, 0.75, r[1]) * (0.75 + 0.25 * smooth(-0.6, 0.4, -r[0]));
  const env = s.env * (box + 0.08 * smooth(0, -0.8, r[1])) * (0.15 + s.fresnel * (1 - nv) ** 4);
  return { k, add: spec + 0.97 * env, addB: spec + env };
}
const f = (x) => x.toFixed(3);
const hex = (h, l) => '#' + [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c, i) => Math.round(255 * Math.min(1, c * l.k + (i === 2 ? l.addB : l.add))).toString(16).padStart(2, '0')).join('');
const axes = { U: [[0, 1, 0], [1, 0, 0], [0, 0, 1]], F: [[0, 0, 1], [1, 0, 0], [0, 1, 0]], R: [[1, 0, 0], [0, 0, 1], [0, 1, 0]] };
for (const [face, [n, a, b]] of Object.entries(axes)) {
  const c = n.map((x) => x * 1.5);
  const s = light(n, c, STICKER), y = light(n, c, BODY);
  console.log(face, 'sticker', f(s.k), f(s.add), f(s.addB), 'body', f(y.k), f(y.add), f(y.addB));
  console.log('  corners', [-1.4, 1.4].flatMap((i) => [-1.4, 1.4].map((j) => hex('#ee6262', light(n, c.map((x, m) => x + a[m] * i + b[m] * j), STICKER)))).join(' '));
  console.log('  ignored', hex('#babac1', s), hex('#71717a', s), 'body', hex('#71717b', y), hex('#3f3f46', y), 'red', hex('#ee6262', s), 'blue', hex('#4779e8', s));
  for (const [name, d] of [['+a', a], ['-a', a.map((x) => -x)], ['+b', b], ['-b', b.map((x) => -x)]]) {
    const rim = (deg) => { const t = deg * Math.PI / 180; return light(norm(n.map((x, m) => x * 0.03 * Math.sin(t) + d[m] * 0.018 * Math.cos(t))), c, STICKER); };
    const edge = light(norm(n.map((x, m) => x + d[m])), c, BODY);
    console.log('   rim', name, [15, 45, 75].map((t) => `${f(rim(t).k)}+${f(rim(t).add)}`).join('  '), 'red', hex('#ee6262', rim(45)), 'piece edge', hex('#71717b', edge), hex('#3f3f46', edge));
  }
}
