// Generates public/models/butterfly.glb: an original, rigged and textured
// monarch that stands in until the downloaded asset is dropped in its place.
//   node scripts/make-standin-butterfly.mjs [output.glb]
// Conventions: glTF +Y up, head towards +Z, units in centimetres.
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const OUT = process.argv[2] ?? fileURLToPath(new URL('../public/models/butterfly.glb', import.meta.url));
const TILE = 1536; // base colour, per wing face
const FIELD = 512; // distance fields; smooth enough to interpolate

// ---------- small helpers ----------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), u = smooth(0, 1, x - xi), v = smooth(0, 1, y - yi);
  return mix(mix(hash(xi, yi), hash(xi + 1, yi), u), mix(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
};
const catmull = (pts, per) => {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t3)));
    }
  }
  out.push(pts.at(-1));
  return out;
};
const polyDist = (line, x, y) => {
  let best = 1e9, at = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = line[i], bx = line[i + 1][0] - ax, by = line[i + 1][1] - ay;
    const t = clamp(((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1));
    const dx = x - ax - bx * t, dy = y - ay - by * t, d = dx * dx + dy * dy;
    if (d < best) { best = d; at = (i + t) / (line.length - 1); }
  }
  return [Math.sqrt(best), at];
};

// ---------- wing anatomy (x outward, z forward) ----------
const FORE = {
  root: [0.2, 0.55],
  costa: [[0.2, 0.95], [0.8, 1.72], [1.7, 2.5], [2.9, 3.3], [4.1, 3.9], [4.85, 4.08], [5.2, 3.88]],
  margin: [[5.2, 3.88], [5.16, 3.4], [4.86, 2.75], [4.5, 2.0], [4.2, 1.3], [3.95, 0.7], [3.6, 0.28]],
  inner: [[3.6, 0.28], [2.9, 0.1], [1.9, 0.08], [0.9, 0.16], [0.2, 0.3]],
  veins: [
    [[0.25, 0.7], [1.4, 1.75], [2.75, 2.62]], [[0.25, 0.55], [1.3, 1.0], [2.45, 1.5]],
    [[2.75, 2.62], [2.86, 2.2], [2.62, 1.86], [2.45, 1.5]],
    [[2.75, 2.62], [3.8, 3.3], [4.85, 3.98]], [[2.8, 2.52], [3.9, 3.05], [5.14, 3.45]],
    [[2.84, 2.3], [3.8, 2.65], [4.95, 2.95]], [[2.78, 2.08], [3.7, 2.2], [4.7, 2.4]],
    [[2.6, 1.8], [3.5, 1.75], [4.45, 1.86]], [[2.45, 1.5], [3.3, 1.28], [4.2, 1.27]],
    [[1.95, 1.27], [2.9, 0.86], [3.95, 0.7]], [[0.25, 0.45], [1.6, 0.4], [3.55, 0.3]],
    [[1.5, 1.85], [2.7, 2.86], [3.75, 3.72]], [[2.2, 2.28], [3.3, 3.22], [4.3, 3.96]], [[3.9, 3.05], [4.5, 3.36], [5.0, 3.72]],
  ],
  mw: 0.36,
};
const HIND = {
  root: [0.2, 0],
  costa: [[0.2, 0.42], [0.9, 0.78], [1.8, 0.88], [2.7, 0.66], [3.3, 0.22]],
  margin: [[3.3, 0.22], [3.66, -0.4], [3.74, -1.1], [3.55, -1.85], [3.1, -2.5], [2.5, -2.95], [1.8, -3.1], [1.15, -2.85]],
  inner: [[1.15, -2.85], [0.7, -2.1], [0.4, -1.2], [0.2, -0.35]],
  veins: [
    [[0.25, 0.15], [1.1, 0.3], [1.95, 0.0]], [[0.25, -0.05], [0.8, -0.55], [1.4, -1.15]],
    [[1.95, 0.0], [1.95, -0.5], [1.75, -0.9], [1.4, -1.15]],
    [[0.9, 0.3], [2.0, 0.5], [3.2, 0.3]], [[1.95, 0.0], [2.8, -0.1], [3.62, -0.35]],
    [[1.97, -0.25], [2.85, -0.6], [3.72, -1.1]], [[1.93, -0.6], [2.7, -1.15], [3.56, -1.8]],
    [[1.78, -0.88], [2.4, -1.65], [3.05, -2.5]], [[1.5, -1.1], [2.0, -2.0], [2.45, -2.95]],
    [[1.2, -0.95], [1.5, -2.0], [1.8, -3.08]], [[0.3, -0.2], [0.75, -1.4], [1.2, -2.8]],
  ],
  mw: 0.42,
};
for (const w of [FORE, HIND]) {
  w.costaL = catmull(w.costa, 14);
  w.marginL = catmull(w.margin, 14).map(([x, z], i, a) => {
    const k = Math.abs(Math.sin((i / (a.length - 1)) * Math.PI * 8)); // soft scallops
    return [x + 0.035 * (k - 0.5), z];
  });
  w.innerL = catmull(w.inner, 10);
  w.outline = [...w.costaL.slice(0, -1), ...w.marginL.slice(0, -1), ...w.innerL];
  w.veinL = w.veins.map((v) => catmull(v, 9));
  w.veinBox = w.veinL.map((v) => [0, 1].flatMap((a) => [Math.min(...v.map((p) => p[a])) - 0.25, Math.max(...v.map((p) => p[a])) + 0.25]));
  const xs = w.outline.map((p) => p[0]), zs = w.outline.map((p) => p[1]);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) * 1.06;
  w.frame = { x: (Math.max(...xs) + Math.min(...xs)) / 2 - size / 2, z: (Math.max(...zs) + Math.min(...zs)) / 2 - size / 2, size };
  // Paired rows of pale spots inside the dark margin.
  w.spots = [];
  const n = w === FORE ? 17 : 19;
  for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) {
    const f = ((i + 0.5 + row * 0.12) / n) * (w.marginL.length - 1), k = Math.floor(f);
    const a = w.marginL[k], b = w.marginL[Math.min(k + 1, w.marginL.length - 1)];
    const tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
    const inset = row ? 0.265 : 0.115;
    w.spots.push([a[0] + (tz / l) * inset, a[1] - (tx / l) * inset, (row ? 0.05 : 0.036) * mix(0.75, 1.2, rnd())]);
  }
}
FORE.patches = [ // [x, z, radius along, radius across, angle, tint 0 white .. 1 orange]
  [3.72, 3.16, 0.24, 0.085, 0.55, 0.55], [4.02, 2.88, 0.24, 0.085, 0.4, 0.6], [4.02, 2.56, 0.17, 0.07, 0.25, 0.4],
  [4.38, 3.52, 0.13, 0.06, 0.5, 0.1], [4.55, 3.2, 0.1, 0.06, 0.4, 0.05], [3.3, 3.2, 0.13, 0.045, 0.6, 0.3], [4.42, 2.78, 0.08, 0.05, 0.2, 0.05],
];
HIND.patches = [];

const INK = hex('#0d0716'), PALE = hex('#f7f0ff');
/** Distances to margin, leading edge, inner edge and nearest vein, on a coarse grid. */
const fields = (w) => {
  const n = FIELD + 1, out = [0, 1, 2, 3].map(() => new Float32Array(n * n));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = w.frame.x + (i / FIELD) * w.frame.size, z = w.frame.z + (j / FIELD) * w.frame.size, o = j * n + i;
    [w.marginL, w.costaL, w.innerL].forEach((l, k) => (out[k][o] = polyDist(l, x, z)[0]));
    let dv = 0.3;
    for (const [k, v] of w.veinL.entries()) {
      const b = w.veinBox[k];
      if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
      const [d, t] = polyDist(v, x, z);
      dv = Math.min(dv, d - mix(0.05, 0.03, smooth(0, 0.5, t)) - 0.025 * smooth(0.75, 1, t));
    }
    out[3][o] = dv;
  }
  return (k, x, z) => {
    const u = clamp((x - w.frame.x) / w.frame.size, 0, 0.99999) * FIELD, v = clamp((z - w.frame.z) / w.frame.size, 0, 0.99999) * FIELD;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * n + i, f = out[k];
    return mix(mix(f[o], f[o + 1], a), mix(f[o + n], f[o + n + 1], a), b);
  };
};
/** Overlapping rows of scales, fanning out from the wing root. 0 at a scale's base, 1 at its lifted tip. */
const scales = (w, x, z) => {
  const dx = x - w.root[0] + 0.6, dz = z - w.root[1], rad = Math.hypot(dx, dz), ang = Math.atan2(dz, dx);
  const row = rad / 0.04 + 0.35 * noise(x * 9, z * 9), k = Math.floor(row);
  const across = (ang * k * 0.04) / 0.03 + (k & 1) * 0.5, c = Math.floor(across);
  const dome = 1 - Math.abs(across - c - 0.5) * 2;
  return [clamp((row - k) * (0.55 + 0.45 * dome)), hash(k, c)];
};
const paint = (w, field, under, x, z) => {
  const dm = field(0, x, z), dc = field(1, x, z), di = field(2, x, z), dv = field(3, x, z), hind = w === HIND;
  const rootD = Math.hypot(x - w.root[0], z - w.root[1]);
  const wob = (noise(x * 5, z * 5) - 0.5) * 0.08 + (noise(x * 17, z * 17) - 0.5) * 0.03;
  const [lift, id] = scales(w, x, z);
  // deep violet at the root, amethyst mid-wing, lilac towards the edge
  const ramp = under
    ? hind ? ['#8660bf', '#b48dee', '#dcc6fb'] : ['#6a3fae', '#9f6fe6', '#cda9fa']
    : hind ? ['#451585', '#8238dd', '#b97af7'] : ['#3b0f78', '#7429d3', '#ac68f5'];
  const t = smooth(0.1, hind ? 3.3 : 4.2, rootD + (noise(x * 2.3, z * 2.3) - 0.5) * 0.5);
  let col = t < 0.5 ? mix3(hex(ramp[0]), hex(ramp[1]), t * 2) : mix3(hex(ramp[1]), hex(ramp[2]), t * 2 - 1);
  // each cell is lightest along its middle and smoky against its veins
  col = mix3(col, hex(under ? '#5c3a94' : '#260848'), 0.62 * (1 - smooth(0, 0.17, dv)) * (under ? 0.6 : 1));
  col = mix3(col, hex(under ? '#f3e8ff' : '#dba6ff'), 0.24 * smooth(0.14, 0.3, dv));
  if (under && hind) col = mix3(col, hex('#f3e9ff'), 0.4 * (1 - smooth(0.015, 0.07, dv))); // pale halo beside the veins
  // black pattern, with loose scales scattered over its borders
  const loose = (id - 0.5) * 0.045;
  let dark = 1 - smooth(-0.012, 0.018, dv + loose * 0.5);
  const flare = 0.17 * (1 - smooth(0, 0.26, dv)); // margin runs inwards along each vein
  dark = Math.max(dark, 1 - smooth(-0.02, 0.03, dm - w.mw - wob - flare - loose));
  dark = Math.max(dark, 1 - smooth(-0.015, 0.025, dc - (hind ? 0.04 : 0.11) - wob * 0.4 - loose));
  dark = Math.max(dark, 1 - smooth(-0.015, 0.025, di - (hind ? 0.03 : 0.07) - loose));
  if (!hind) dark = Math.max(dark, smooth(0.15, 0.21, (x - 3.18) * 0.62 + (z - 2.62) * 0.78 + wob + loose));
  if (hind) { // scent patch of the male, on the vein nearest the body
    const e = Math.hypot((x - 1.44) / 0.085, (z + 1.62) / 0.16);
    dark = Math.max(dark, 1 - smooth(0.8, 1.1, e + wob * 3));
  }
  const ink = mix3(INK, hex(under ? '#2c1c44' : '#22123a'), 0.55 * noise(x * 3, z * 3) * lift);
  col = mix3(col, ink, dark);
  let pale = 0, tint = 0;
  for (const [sx, sz, sr] of w.spots) {
    const dx = x - sx, dz = z - sz;
    if (Math.abs(dx) > 0.12 || Math.abs(dz) > 0.12) continue;
    const p = 1 - smooth(sr * 0.8, sr * 1.12, Math.hypot(dx, dz) + wob * 0.2 + loose * 0.4);
    if (p > pale) pale = p;
  }
  for (const [px, pz, a, b, ang, tn] of w.patches) {
    const dx = x - px, dz = z - pz, u = dx * Math.cos(ang) + dz * Math.sin(ang), v = -dx * Math.sin(ang) + dz * Math.cos(ang);
    const p = (1 - smooth(0.85, 1.12, Math.hypot(u / a, v / b) + wob * 1.4 + loose * 3)) * smooth(-0.01, 0.02, dv);
    if (p > pale) { pale = p; tint = tn; }
  }
  col = mix3(col, mix3(PALE, hex('#cf9fff'), tint), pale);
  // The membrane lets the room through, most of all mid-cell; the dark lattice holds the shape.
  const membrane = 0.48 - 0.17 * smooth(0.03, 0.22, dv) + 0.05 * lift;
  const opacity = Math.max(mix(membrane, 0.93, dark), 0.9 * pale);
  const grain = 0.86 + 0.17 * lift + 0.1 * (id - 0.5);
  const height = 0.02 * Math.exp(-((Math.max(dv, -0.05) / 0.03) ** 2)) + 0.004 * lift + 0.012 * noise(x * 6, z * 6);
  return [col.map((c) => clamp(c * grain)), height, 0.42 + 0.3 * (1 - dark) + 0.12 * pale, opacity];
};

// ---------- texture atlas: fore up / fore under / hind up / hind under ----------
const SIZE = TILE * 2;
const TILES = [[FORE, false], [FORE, true], [HIND, false], [HIND, true]];
if (!isMainThread) { // each worker paints one tile
  const [w, under] = TILES[workerData], field = fields(w), n = TILE * TILE * 3;
  const colour = new Uint8Array(TILE * TILE * 4), normal = new Uint8Array(n), height = new Float32Array(TILE * TILE), px = w.frame.size / TILE;
  const orm = new Uint8Array(n);
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
    const [c, h, rough, opacity] = paint(w, field, under, w.frame.x + (i + 0.5) * px, w.frame.z + (j + 0.5) * px), o = j * TILE + i;
    for (let k = 0; k < 3; k++) colour[o * 4 + k] = Math.round(c[k] * 255);
    colour[o * 4 + 3] = Math.round((opacity ?? 1) * 255);
    height[o] = h;
    orm[o * 3] = 255; orm[o * 3 + 1] = Math.round(rough * 255);
  }
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
    const at = (a, b) => height[clamp(b, 0, TILE - 1) * TILE + clamp(a, 0, TILE - 1)], o = (j * TILE + i) * 3;
    const nx = -(at(i + 1, j) - at(i - 1, j)) / (2 * px), ny = (at(i, j + 1) - at(i, j - 1)) / (2 * px), l = Math.hypot(nx, ny, 1);
    [nx / l, ny / l, 1 / l].forEach((v, k) => (normal[o + k] = Math.round((v * 0.5 + 0.5) * 255)));
  }
  parentPort.postMessage([colour, normal, orm]);
  process.exit(0);
}
const CHANNELS = [4, 3, 3];
const maps = CHANNELS.map((c) => Buffer.alloc(SIZE * SIZE * c));
await Promise.all(TILES.map((_, n) => new Promise((resolve, reject) => {
  new Worker(new URL(import.meta.url), { workerData: n }).once('error', reject).once('message', (tiles) => {
    tiles.forEach((tile, m) => { const c = CHANNELS[m]; for (let j = 0; j < TILE; j++) maps[m].set(tile.subarray(j * TILE * c, (j + 1) * TILE * c), (((n >> 1) * TILE + j) * SIZE + (n & 1) * TILE) * c); });
    resolve();
  });
})));
const encode = (data, size, quality) => sharp(data, { raw: { width: SIZE, height: SIZE, channels: data.length / SIZE ** 2 } }).resize(size).webp({ quality, smartSubsample: true }).toBuffer();
const images = await Promise.all([encode(maps[0], SIZE, 90), encode(maps[1], 2048, 88), encode(maps[2], 1024, 80)]);

// ---------- meshes ----------
const mesh = () => ({ pos: [], nor: [], uv: [], col: [], joi: [], wei: [], idx: [] });
const finishNormals = (m) => {
  const n = new Float64Array(m.pos.length);
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [m.idx[i] * 3, m.idx[i + 1] * 3, m.idx[i + 2] * 3], p = m.pos;
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const k of [a, b, c]) for (let q = 0; q < 3; q++) n[k + q] += f[q];
  }
  m.nor = [];
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; m.nor.push(n[i] / l, n[i + 1] / l, n[i + 2] / l); }
};

// Joint order: per side (L=+x, R=-x): fore[root,mid,tip], hind[root,mid,tip]
const JX = { fore: [0.2, 1.9, 3.5], hind: [0.2, 1.5, 2.7] }, HINGE = { fore: [0.14, 0.55], hind: [0.1, 0.0] };
const wings = mesh();
for (const [side, s] of [[0, 1], [1, -1]]) for (const [kind, w, off] of [['fore', FORE, 0], ['hind', HIND, 3]]) for (const under of [false, true]) {
  const R = 12, base = wings.pos.length / 3, N = w.outline.length, [xm, xt] = JX[kind].slice(1);
  for (let r = 0; r <= R; r++) for (let i = 0; i < N; i++) {
    const f = r / R, x = mix(w.root[0], w.outline[i][0], f), z = mix(w.root[1], w.outline[i][1], f);
    let dv = 9; for (const v of w.veinL) dv = Math.min(dv, polyDist(v, x, z)[0]);
    const camber = 0.13 * Math.sin(clamp(x / 4.6) * Math.PI) - 0.04 * smooth(0, 0.22, dv);
    wings.pos.push(s * x, HINGE[kind][0] + camber - (kind === 'hind' ? 0.03 : 0), z);
    const tu = under ? 1 : 0, tv = kind === 'fore' ? 0 : 1;
    wings.uv.push((tu + clamp((x - w.frame.x) / w.frame.size, 0.002, 0.998)) / 2, (tv + clamp((z - w.frame.z) / w.frame.size, 0.002, 0.998)) / 2);
    const b1 = smooth(xm - 0.9, xm + 0.7, x), b2 = smooth(xt - 0.8, xt + 0.8, x), j = side * 6 + off;
    wings.joi.push(j, j + 1, j + 2, 0);
    wings.wei.push(1 - b1, b1 * (1 - b2), b1 * b2, 0);
  }
  for (let r = 0; r < R; r++) for (let i = 0; i < N - 1; i++) {
    const a = base + r * N + i, b = a + 1, c = a + N, d = c + 1;
    // outline runs leading edge -> trailing edge; flip per side and face
    const quad = r === 0 ? [[a, c, d]] : [[a, c, d], [a, d, b]];
    for (const [p, q, t] of quad) (s > 0) !== under ? wings.idx.push(p, q, t) : wings.idx.push(p, t, q);
  }
}
// Fringe of hair-scales along the outer margins, black broken by white.
for (const [side, s] of [[0, 1], [1, -1]]) for (const [kind, w, off] of [['fore', FORE, 0], ['hind', HIND, 3]]) {
  const L = w.marginL, count = 420, [xm, xt] = JX[kind].slice(1), white = w.spots[3], ink = [L[20][0] - 0.02, L[20][1]];
  for (let i = 0; i < count; i++) {
    const f = ((i + rnd()) / count) * (L.length - 1.01), k = f | 0, a = L[k], b = L[k + 1], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
    const x = mix(a[0], b[0], f - k), z = mix(a[1], b[1], f - k), len = 0.075 * mix(0.6, 1.15, rnd()), lean = (rnd() - 0.5) * 0.03, half = 0.011;
    const isWhite = Math.sin((i / count) * Math.PI * 2 * 8.5) > 0.45, [ux, uz] = isWhite ? white : ink, base = wings.pos.length / 3, j = side * 6 + off;
    const y = HINGE[kind][0] + 0.13 * Math.sin(clamp(x / 4.6) * Math.PI) - (kind === 'hind' ? 0.03 : 0);
    const nx = -tz / l, nz = tx / l; // outward
    for (const [px, pz] of [[x - (tx / l) * half, z - (tz / l) * half], [x + (tx / l) * half, z + (tz / l) * half], [x + nx * len + lean, z + nz * len]]) {
      wings.pos.push(s * px, y, pz);
      wings.uv.push((ux - w.frame.x) / w.frame.size / 2, ((kind === 'fore' ? 0 : 1) + (uz - w.frame.z) / w.frame.size) / 2);
      const b1 = smooth(xm - 0.9, xm + 0.7, px), b2 = smooth(xt - 0.8, xt + 0.8, px);
      wings.joi.push(j, j + 1, j + 2, 0); wings.wei.push(1 - b1, b1 * (1 - b2), b1 * b2, 0);
    }
    wings.idx.push(...(s > 0 ? [base, base + 1, base + 2] : [base, base + 2, base + 1]));
  }
}
finishNormals(wings);

const revolve = (m, sections, seg, colour) => { // sections: [z, y, rx, ry]
  const base = m.pos.length / 3;
  sections.forEach(([z, y, rx, ry], i) => { for (let k = 0; k <= seg; k++) {
    const a = (k / seg) * Math.PI * 2; m.pos.push(Math.cos(a) * rx, y + Math.sin(a) * ry, z); m.col.push(...colour(i / (sections.length - 1), a, z), 1);
  } });
  for (let i = 0; i < sections.length - 1; i++) for (let k = 0; k < seg; k++) { const a = base + i * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1; m.idx.push(a, b, d, a, d, c); }
};
const tube = (m, pts, radius, colour) => {
  const base = m.pos.length / 3, seg = 6;
  pts.forEach((p, i) => {
    const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)], d = [q[0] - o[0], q[1] - o[1], q[2] - o[2]], l = Math.hypot(...d); d.forEach((_, k) => (d[k] /= l));
    const h = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]]; const ul = Math.hypot(...u); u = u.map((x) => x / ul);
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], r = radius(i / (pts.length - 1));
    for (let k = 0; k <= seg; k++) { const a = (k / seg) * 2 * Math.PI; m.pos.push(...[0, 1, 2].map((e) => p[e] + (u[e] * Math.cos(a) + v[e] * Math.sin(a)) * r)); m.col.push(...colour, 1); }
  });
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < seg; k++) { const a = base + i * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1; m.idx.push(a, b, d, a, d, c); }
};
const ellipsoid = (m, c, r, colour, n = 14) => {
  const secs = []; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; secs.push([c[2] - Math.cos(a) * r[2], c[1], Math.max(1e-3, Math.sin(a) * r[0]), Math.max(1e-3, Math.sin(a) * r[1])]); }
  const from = m.pos.length; revolve(m, secs, 18, colour); for (let i = from; i < m.pos.length; i += 3) m.pos[i] += c[0];
};
const lin = (c) => c.map((x) => Math.pow(x, 2.2));
const BLACK = lin(hex('#17100c')), WHITE = lin(hex('#efe5d2'));
const hairs = (m, c, r, count, len, spot = null) => { for (let i = 0; i < count; i++) {
  const y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, q = Math.sqrt(1 - y * y), n = [q * Math.cos(a), y, q * Math.sin(a)];
  const p = n.map((v, k) => c[k] + v * r[k] * 0.97), t = [-n[2] || 0.1, 0, n[0]], L = len * mix(0.6, 1.2, rnd()), b = m.pos.length / 3, w = 0.011;
  const tip = p.map((v, k) => v + n[k] * L + (k === 2 ? -L * 0.7 : 0)), light = spot?.(0, Math.atan2(y * r[1], n[0] * r[0]), p[2]) === WHITE;
  const shade = lin(light ? hex('#f3ead8') : mix3(hex('#1a110d'), hex('#7a614b'), rnd() ** 2.2));
  m.pos.push(p[0] - t[0] * w, p[1], p[2] - t[2] * w, p[0] + t[0] * w, p[1], p[2] + t[2] * w, ...tip);
  for (let k = 0; k < 3; k++) m.col.push(...shade.map((v) => v * (k === 2 ? 1.25 : 0.7)), 1); m.idx.push(b, b + 1, b + 2);
} };

const body = mesh();
const dots = (spots) => (f, a, z) => spots.some(([sa, sz, r]) => Math.hypot((Math.atan2(Math.sin(a - sa), Math.cos(a - sa))) * 0.33, z - sz) < r) ? WHITE : BLACK;
const thoraxDots = dots([[0.55, 0.78, 0.075], [2.59, 0.78, 0.075], [0.2, 0.5, 0.08], [2.94, 0.5, 0.08], [0.1, 0.12, 0.07], [3.04, 0.12, 0.07], [-0.4, 0.6, 0.08], [3.54, 0.6, 0.08], [-0.5, 0.25, 0.08], [3.64, 0.25, 0.08]]);
const headDots = dots([[1.05, 1.24, 0.045], [2.09, 1.24, 0.045], [1.1, 1.06, 0.045], [2.04, 1.06, 0.045]]);
const eyes = mesh();
ellipsoid(body, [0, 0, 0.35], [0.34, 0.34, 0.68], thoraxDots, 40);
ellipsoid(body, [0, 0.02, 1.16], [0.2, 0.19, 0.2], headDots, 24);
for (const s of [1, -1]) {
  ellipsoid(eyes, [s * 0.15, 0.04, 1.23], [0.105, 0.13, 0.13], (f, a) => lin(mix3(hex('#1b0e08'), hex('#5a3018'), 0.5 + 0.5 * Math.sin(a) * Math.sin(f * Math.PI))), 20);
  tube(body, [[s * 0.06, -0.06, 1.3], [s * 0.07, -0.02, 1.4], [s * 0.065, 0.08, 1.45]], (t) => mix(0.045, 0.012, t), WHITE.map((v) => v * 0.5)); // palps
  const an = []; for (let i = 0; i <= 16; i++) { const t = i / 16; an.push([s * (0.07 + 0.85 * t ** 1.15), 0.15 + 0.5 * t - 0.12 * t * t, 1.3 + 1.35 * t]); }
  tube(body, an, (t) => mix(0.017, 0.013, t) + 0.03 * smooth(0.86, 0.95, t) * (1 - smooth(0.97, 1.04, t)), BLACK);
  for (const [z0, dx, dz] of [[0.62, 0.42, 0.42], [0.35, 0.55, 0.02], [0.1, 0.45, -0.42]]) tube(body, [[s * 0.16, -0.24, z0], [s * (0.16 + dx * 0.75), -0.3, z0 + dz * 0.5], [s * (0.16 + dx * 0.72), -0.62, z0 + dz * 0.8], [s * (0.16 + dx * 0.5), -0.92, z0 + dz]], (t) => mix(0.032, 0.014, t), BLACK);
}
tube(body, Array.from({ length: 15 }, (_, i) => { const a = i / 14 * 5.2, r = 0.1 * (1 - i / 22); return [0, -0.12 - 0.08 + Math.cos(a) * r - 0.02, 1.3 + Math.sin(a) * r]; }), () => 0.014, BLACK);
hairs(body, [0, 0, 0.35], [0.34, 0.34, 0.68], 4200, 0.15, thoraxDots); hairs(body, [0, 0.02, 1.16], [0.2, 0.19, 0.2], 900, 0.075, headDots);
finishNormals(body); finishNormals(eyes);
const abdomen = mesh(), secs = [];
for (let i = 0; i <= 44; i++) { const t = i / 44, seg = 1 - 0.07 * Math.abs(Math.sin(t * Math.PI * 7)) ** 6, r = 0.245 * Math.sin(Math.PI * clamp(0.16 + t * 0.84)) ** 0.62 * mix(1, 0.72, t) * seg; secs.push([-2.05 * (1 - t) , -0.1 * (1 - t) ** 2, Math.max(0.004, 0.245 * Math.sin(Math.PI * clamp(0.02 + t * 0.72)) ** 0.6 * seg), Math.max(0.004, r && 0.235 * Math.sin(Math.PI * clamp(0.02 + t * 0.72)) ** 0.6 * seg)]); }
revolve(abdomen, secs, 20, (t, a) => { const side = Math.sin(a) < 0 ? 1 : 0; return side && Math.abs(Math.sin(t * Math.PI * 7)) < 0.22 ? lin(hex('#8d7d66')) : lin(mix3(hex('#1b120d'), hex('#2d211a'), Math.abs(Math.sin(t * Math.PI * 7)))); });
hairs(abdomen, [0, 0.02, -0.25], [0.24, 0.24, 0.4], 700, 0.1);
hairs(abdomen, [0, -0.03, -1.05], [0.225, 0.22, 0.95], 1300, 0.045);
finishNormals(abdomen);

// ---------- glTF assembly ----------
const parts = [], views = [], acc = []; let offset = 0;
const view = (buf, target) => { const pad = (4 - (buf.length % 4)) % 4; parts.push(buf, Buffer.alloc(pad)); views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(target && { target }) }); offset += buf.length + pad; return views.length - 1; };
const accessor = (arr, Type, type, target, bounds) => {
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type], ta = Type.from(arr);
  const a = { bufferView: view(Buffer.from(ta.buffer), target), componentType: { Float32Array: 5126, Uint16Array: 5123, Uint8Array: 5121, Uint32Array: 5125 }[Type.name], count: ta.length / n, type };
  if (bounds) { a.min = Array(n).fill(Infinity); a.max = Array(n).fill(-Infinity); ta.forEach((v, i) => { a.min[i % n] = Math.min(a.min[i % n], v); a.max[i % n] = Math.max(a.max[i % n], v); }); }
  acc.push(a); return acc.length - 1;
};
const prim = (m, material) => ({ material, indices: accessor(m.idx, Uint32Array, 'SCALAR', 34963), attributes: {
  POSITION: accessor(m.pos, Float32Array, 'VEC3', 34962, true), NORMAL: accessor(m.nor, Float32Array, 'VEC3', 34962),
  ...(m.uv.length && { TEXCOORD_0: accessor(m.uv, Float32Array, 'VEC2', 34962) }), ...(m.col.length && { COLOR_0: accessor(m.col, Float32Array, 'VEC4', 34962) }),
  ...(m.joi.length && { JOINTS_0: accessor(m.joi, Uint8Array, 'VEC4', 34962), WEIGHTS_0: accessor(m.wei, Float32Array, 'VEC4', 34962) }),
} });
const meshes = [{ name: 'Wings', primitives: [prim(wings, 0)] }, { name: 'Body', primitives: [prim(body, 1), prim(eyes, 2)] }, { name: 'Abdomen', primitives: [prim(abdomen, 1)] }];

const nodes = [{ name: 'Monarch', children: [1, 2] }, { name: 'Wings', mesh: 0, skin: 0 }, { name: 'Thorax', children: [3, 4] }, { name: 'Body', mesh: 1 }, { name: 'Abdomen', mesh: 2, translation: [0, 0, -0.05] }];
const joints = [], ibm = [], animated = [];
for (const [side, s] of [['L', 1], ['R', -1]]) for (const kind of ['fore', 'hind']) {
  let parent = 2, px = 0, py = 0, pz = 0;
  JX[kind].forEach((x, i) => {
    const [y, z] = HINGE[kind], id = nodes.length;
    nodes.push({ name: `${kind}wing_${side}_${i}`, translation: [s * x - px, y - py, z - pz] });
    (nodes[parent].children ??= []).push(id);
    [px, py, pz, parent] = [s * x, y, z, id];
    joints.push(id); ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -s * x, -y, -z, 1);
    animated.push({ id, s, kind, i });
  });
}
const skins = [{ joints, inverseBindMatrices: accessor(ibm, Float32Array, 'MAT4'), skeleton: 2 }];

const DUR = 0.42, K = 32, times = Array.from({ length: K + 1 }, (_, i) => (i / K) * DUR), tAcc = accessor(times, Float32Array, 'SCALAR', undefined, true);
const samplers = [], channels = [];
const track = (node, path, values, type) => { samplers.push({ input: tAcc, output: accessor(values, Float32Array, type), interpolation: 'LINEAR' }); channels.push({ sampler: samplers.length - 1, target: { node, path } }); };
const TAU = Math.PI * 2, wave = (p) => Math.cos(TAU * p + 0.32 * Math.sin(TAU * p)); // quick downstroke, softer recovery
const qz = (a, b) => { // rotateZ(a) then feather around X(b)
  const [sa, ca, sb, cb] = [Math.sin(a / 2), Math.cos(a / 2), Math.sin(b / 2), Math.cos(b / 2)]; return [ca * sb, sa * sb, sa * cb, ca * cb]; };
for (const { id, s, kind, i } of animated) {
  const lag = kind === 'hind' ? 0.045 : 0, amp = kind === 'hind' ? 0.8 : 0.92;
  track(id, 'rotation', times.flatMap((t) => {
    const p = t / DUR;
    if (i === 0) return qz(s * (0.4 + amp * wave(p - lag)), 0.13 * Math.sin(TAU * (p - lag)));
    return qz(s * (i === 1 ? 0.13 : 0.17) * Math.sin(TAU * (p - lag) - 0.35 * i) * -1, 0);
  }), 'VEC4');
}
track(2, 'translation', times.flatMap((t) => [0, -0.17 * wave(t / DUR - 0.08), 0]), 'VEC3');
track(4, 'rotation', times.flatMap((t) => { const a = 0.07 * Math.sin(TAU * (t / DUR) - 0.5); return [Math.sin(a / 2), 0, 0, Math.cos(a / 2)]; }), 'VEC4');

const imageViews = images.map((b) => view(b));
const gltf = {
  asset: { version: '2.0', generator: 'FlutterPlay stand-in monarch' }, scene: 0, scenes: [{ nodes: [0] }], extensionsUsed: ['EXT_texture_webp'], extensionsRequired: ['EXT_texture_webp'], nodes, meshes, skins,
  materials: [
    { name: 'WingScales', alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 }, metallicFactor: 0, roughnessFactor: 1 },
      normalTexture: { index: 1, scale: 0.8 }, emissiveTexture: { index: 0 }, emissiveFactor: [0.13, 0.11, 0.09] }, // light coming through the membrane
    { name: 'Chitin', doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.7 } },
    { name: 'Eye', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.12 } },
  ],
  textures: images.map((_, source) => ({ sampler: 0, extensions: { EXT_texture_webp: { source } } })), images: imageViews.map((bufferView) => ({ bufferView, mimeType: 'image/webp' })), samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
  animations: [{ name: 'Fly', samplers, channels }], accessors: acc, bufferViews: views, buffers: [{ byteLength: offset }],
};
let json = Buffer.from(JSON.stringify(gltf)); json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
const bin = Buffer.concat(parts), head = Buffer.alloc(20), bh = Buffer.alloc(8);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + bin.length, 8); head.writeUInt32LE(json.length, 12); head.write('JSON', 16);
bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4);
writeFileSync(OUT, Buffer.concat([head, json, bh, bin]));
console.log(`${OUT} ${((28 + json.length + bin.length) / 1e6).toFixed(2)} MB, ${(wings.idx.length + body.idx.length + abdomen.idx.length) / 3} triangles`);
