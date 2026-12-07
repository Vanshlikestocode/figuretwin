import { blur, resizeGray, type Gray } from "./image.ts";

// SIFT (Lowe 2004; the patent expired in 2020): difference-of-Gaussian keypoints and 4x4x8 descriptors.
export interface Features {
  n: number;
  x: Float32Array; y: Float32Array; s: Float32Array; a: Float32Array;
  desc: Float32Array;   // n x 128, unit length (RootSIFT)
  sig: Uint32Array;     // n x 4, 128-bit signature for the fast pre-filter
}
const S = 3, SIGMA0 = 1.6, BITS = 128;

const planes = (() => { // fixed random hyperplanes (xorshift, so browser and benchmark agree)
  let z = 0x9e3779b9; const rnd = () => { z ^= z << 13; z ^= z >>> 17; z ^= z << 5; return (z >>> 0) / 2 ** 32 - 0.5; };
  // each bit compares the sums of two random groups of eight descriptor entries
  return Array.from({ length: BITS }, () => Array.from({ length: 16 }, () => Math.floor((rnd() + 0.5) * 128)));
})();

export function signature(desc: Float32Array, n: number): Uint32Array {
  const sig = new Uint32Array(n * 4);
  for (let i = 0; i < n; i++) for (let b = 0; b < BITS; b++) {
    let v = 0; const p = planes[b], o = i * 128;
    for (let j = 0; j < 8; j++) v += desc[o + p[j]] - desc[o + p[j + 8]];
    if (v > 0) sig[i * 4 + (b >> 5)] |= 1 << (b & 31);
  }
  return sig;
}

/** The descriptors the same keypoints would have in a mirror image: flip the cells, reverse the angles. */
export function mirrored(f: Features): { desc: Float32Array; sig: Uint32Array } {
  const desc = new Float32Array(f.n * 128);
  for (let i = 0; i < f.n; i++) for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let o = 0; o < 8; o++)
    desc[i * 128 + ((3 - r) * 4 + c) * 8 + ((8 - o) & 7)] = f.desc[i * 128 + (r * 4 + c) * 8 + o];
  return { desc, sig: signature(desc, f.n) };
}

export function sift(img: Gray, max = 400, contrast = 0.008, skip: Uint8Array | null = null): Features {
  const up = Math.max(img.w, img.h) < 320 ? 2 : 1;
  let base = up === 2 ? resizeGray(img, img.w * 2, img.h * 2) : img;
  base = blur(base, Math.sqrt(Math.max(0.1, SIGMA0 ** 2 - (0.5 * up) ** 2)));
  const K: { x: number; y: number; s: number; a: number; r: number; d: Float32Array }[] = [];
  let mul = 1 / up;
  for (let oct = 0; oct < 5 && Math.min(base.w, base.h) >= 12; oct++, mul *= 2) {
    const G = [base], k = 2 ** (1 / S);
    for (let i = 1; i < S + 3; i++) { const p = SIGMA0 * k ** (i - 1); G.push(blur(G[i - 1], Math.sqrt((p * k) ** 2 - p * p))); }
    const { w, h } = base;
    const D = G.slice(1).map((g, i) => { const o = new Float32Array(w * h); for (let j = 0; j < o.length; j++) o[j] = g.d[j] - G[i].d[j]; return o; });
    for (let l = 1; l <= S; l++) {
      const a = D[l - 1], b = D[l], c = D[l + 1];
      for (let y = 4; y < h - 4; y++) for (let x = 4; x < w - 4; x++) {
        const i = y * w + x, v = b[i];
        if (Math.abs(v) < contrast) continue;
        let ext = true;
        for (let dy = -w; dy <= w && ext; dy += w) for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy + dx;
          if (v > 0 ? (a[j] >= v || c[j] >= v || (j !== i && b[j] >= v)) : (a[j] <= v || c[j] <= v || (j !== i && b[j] <= v))) { ext = false; break; }
        }
        if (!ext) continue;
        const dxx = b[i + 1] + b[i - 1] - 2 * v, dyy = b[i + w] + b[i - w] - 2 * v;
        const dxy = (b[i + w + 1] - b[i + w - 1] - b[i - w + 1] + b[i - w - 1]) / 4;
        const tr = dxx + dyy, det = dxx * dyy - dxy * dxy;
        if (det <= 0 || (tr * tr) / det > 14) continue; // edge-like (r of about 12): blot bands are long, so keep more than usual
        const ox = Math.max(-0.5, Math.min(0.5, (b[i - 1] - b[i + 1]) / 2 / dxx)), oy = Math.max(-0.5, Math.min(0.5, (b[i - w] - b[i + w]) / 2 / dyy));
        const sig = SIGMA0 * k ** l;
        for (const ang of orientations(G[l], x + ox, y + oy, sig)) {
          const d = describe(G[l], x + ox, y + oy, sig, ang);
          if (d) K.push({ x: (x + ox + 0.5) * mul - 0.5, y: (y + oy + 0.5) * mul - 0.5, s: sig * mul, a: ang, r: Math.abs(v), d });
        }
      }
    }
    base = half(G[S]);
  }
  // keep the strongest, spread over an 8 x 8 grid so one bright corner cannot take them all
  if (skip) for (let i = K.length - 1; i >= 0; i--) if (skip[Math.round(K[i].y) * img.w + Math.round(K[i].x)]) K.splice(i, 1);
  K.sort((p, q) => q.r - p.r);
  let keep = K;
  if (K.length > max) {
    const cell = new Map<number, number>(), first: typeof K = [], rest: typeof K = [];
    for (const p of K) {
      const c = Math.floor((p.y / img.h) * 8) * 8 + Math.floor((p.x / img.w) * 8), m = cell.get(c) ?? 0;
      if (m < (max / 64) * 1.5) { cell.set(c, m + 1); first.push(p); } else rest.push(p);
    }
    keep = first.concat(rest).slice(0, max);
  }
  const n = keep.length, f: Features = { n, x: new Float32Array(n), y: new Float32Array(n), s: new Float32Array(n), a: new Float32Array(n), desc: new Float32Array(n * 128), sig: new Uint32Array(0) };
  keep.forEach((p, i) => { f.x[i] = p.x; f.y[i] = p.y; f.s[i] = p.s; f.a[i] = p.a; f.desc.set(p.d, i * 128); });
  f.sig = signature(f.desc, n);
  return f;
}

function half(g: Gray): Gray {
  const w = g.w >> 1, h = g.h >> 1, d = new Float32Array(w * h);
  // box-average so coordinates stay centred (no half-pixel drift between octaves)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * g.w + x * 2; d[y * w + x] = (g.d[i] + g.d[i + 1] + g.d[i + g.w] + g.d[i + g.w + 1]) / 4; }
  return { w, h, d };
}

function orientations(g: Gray, x: number, y: number, sigma: number): number[] {
  const hist = new Float32Array(36), s = 1.5 * sigma, r = Math.round(3 * s), cx = Math.round(x), cy = Math.round(y);
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const X = cx + dx, Y = cy + dy;
    if (X < 1 || Y < 1 || X >= g.w - 1 || Y >= g.h - 1) continue;
    const i = Y * g.w + X, gx = g.d[i + 1] - g.d[i - 1], gy = g.d[i + g.w] - g.d[i - g.w];
    const b = ((Math.atan2(gy, gx) / (2 * Math.PI)) * 36 + 36) % 36;
    hist[Math.floor(b) % 36] += Math.hypot(gx, gy) * Math.exp(-(dx * dx + dy * dy) / (2 * s * s));
  }
  for (let t = 0; t < 2; t++) { const p = hist.slice(); for (let i = 0; i < 36; i++) hist[i] = (p[(i + 35) % 36] + p[i] * 2 + p[(i + 1) % 36]) / 4; }
  const m = Math.max(...hist), out: number[] = [];
  for (let i = 0; i < 36 && out.length < 2; i++) {
    const a = hist[(i + 35) % 36], b = hist[i], c = hist[(i + 1) % 36];
    if (b > a && b >= c && b >= 0.8 * m && m > 0) out.push(((i + 0.5 + (a - c) / (2 * (a - 2 * b + c))) / 36) * 2 * Math.PI);
  }
  return out;
}

function describe(g: Gray, x: number, y: number, sigma: number, ang: number): Float32Array | null {
  const d = new Float32Array(128), cell = 3 * sigma, r = Math.round(cell * Math.SQRT2 * 2.5), ca = Math.cos(ang), sa = Math.sin(ang);
  const cx = Math.round(x), cy = Math.round(y);
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const X = cx + dx, Y = cy + dy;
    if (X < 1 || Y < 1 || X >= g.w - 1 || Y >= g.h - 1) continue;
    const u = ((X - x) * ca + (Y - y) * sa) / cell, v = (-(X - x) * sa + (Y - y) * ca) / cell;
    const cb = u + 1.5, rb = v + 1.5;
    if (cb <= -1 || cb >= 4 || rb <= -1 || rb >= 4) continue;
    const i = Y * g.w + X, gx = g.d[i + 1] - g.d[i - 1], gy = g.d[i + g.w] - g.d[i - g.w];
    const mag = Math.hypot(gx, gy) * Math.exp(-(u * u + v * v) / 8);
    const ob = (((Math.atan2(gy, gx) - ang) / (2 * Math.PI)) * 8 + 16) % 8;
    const r0 = Math.floor(rb), c0 = Math.floor(cb), o0 = Math.floor(ob);
    for (let a = 0; a < 2; a++) { const R = r0 + a; if (R < 0 || R > 3) continue; const wr = a ? rb - r0 : 1 - rb + r0;
      for (let b = 0; b < 2; b++) { const C = c0 + b; if (C < 0 || C > 3) continue; const wc = b ? cb - c0 : 1 - cb + c0;
        const m = mag * wr * wc, p = (R * 4 + C) * 8;
        d[p + (o0 & 7)] += m * (1 - ob + o0); d[p + ((o0 + 1) & 7)] += m * (ob - o0); } }
  }
  let s = 0; for (const v of d) s += v * v; s = Math.sqrt(s);
  if (s < 1e-6) return null;
  let l1 = 0; for (let i = 0; i < 128; i++) { d[i] = Math.min(0.2, d[i] / s); l1 += d[i]; }
  for (let i = 0; i < 128; i++) d[i] = Math.sqrt(d[i] / l1);
  return d;
}
