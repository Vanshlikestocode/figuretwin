import { cropScaled, resizeGray, sample, stretchedGray, blur, type Box, type Gray, type Rgba } from "./image.ts";
import { mirrored, sift, type Features } from "./sift.ts";
import type { Kind, PanelBox } from "./split.ts";
import { MODEL } from "./model.ts";

/** Maps a point of panel A (A's working pixels) to panel B: x' = a x + b y + c, y' = d x + e y + f */
export type Affine = [number, number, number, number, number, number];

export interface Panel {
  kind: Kind; box: Box; fig: number;
  scale: number;              // working pixels per source pixel
  g: Gray;                    // stretched grey, longest side <= 384
  dark: boolean;              // light on black, like fluorescence
  rgb: [number, number, number]; // chroma direction of the bright part, to spot colour-channel views
  skip: Uint8Array | null;    // label and scale-bar pixels, ignored everywhere
  f: Features; mir: { desc: Float32Array; sig: Uint32Array };
  soft: Gray;                 // longest side 64, for a cheap first look
  thumb: Float32Array;        // 16x16, zero mean, unit length
  tone: { w: number; h: number; d: Uint8ClampedArray | Uint8Array }; // small colour copy, longest side 96
  horiz: number;              // how band-like: share of gradient energy across rows
}
export type Verdict = "check" | "expected";
export interface Match {
  score: number; verdict: Verdict; reason?: "channel" | "zoom";
  t: Affine;                  // A -> B in SOURCE pixels, relative to each panel's own corner
  areaA: Box; areaB: Box;     // the matching area, source pixels, relative to each panel's corner
  rotation: number; mirror: boolean; zoom: number; overlap: number; agree: number; blocks: Blocks;
  feats: number[];
}

const SIDE = 384;

export function prepPanel(src: Rgba, p: PanelBox, fig = 0): Panel {
  const inset = Math.min(3, Math.floor(Math.min(p.w, p.h) * 0.02)); // drop the frame line
  const box = trim(src, { x: p.x + inset, y: p.y + inset, w: p.w - 2 * inset, h: p.h - 2 * inset });
  const scale = Math.min(1, SIDE / Math.max(box.w, box.h));
  const im = cropScaled(src, box, scale), skip = p.kind === "photo" ? hideLabels(im) : null, g = stretchedGray(im);
  const f = sift(g, 400, 0.008, skip);
  let gx = 0, gy = 0;
  for (let y = 1; y < g.h; y++) for (let x = 1; x < g.w; x++) { const i = y * g.w + x; gx += (g.d[i] - g.d[i - 1]) ** 2; gy += (g.d[i] - g.d[i - g.w]) ** 2; }
  let lum = 0; for (let i = 0; i < im.w * im.h; i++) lum += Math.max(im.d[i * 4], im.d[i * 4 + 1], im.d[i * 4 + 2]);
  let R = 0, G = 0, B = 0; // weighted to strong colour
  for (let i = 0; i < im.w * im.h; i++) {
    const r = im.d[i * 4], gg = im.d[i * 4 + 1], b = im.d[i * 4 + 2], mn = Math.min(r, gg, b), w = Math.max(r, gg, b) - mn;
    R += (r - mn) * w; G += (gg - mn) * w; B += (b - mn) * w;
  }
  const L = Math.hypot(R, G, B), strong = L / (im.w * im.h) > 150;
  const tone = cropScaled(src, box, Math.min(1, 96 / Math.max(box.w, box.h)));
  const ss = Math.min(1, 64 / Math.max(g.w, g.h));
  return { kind: p.kind, box, fig, scale, g, skip, tone, soft: blur(resizeGray(g, Math.max(4, Math.round(g.w * ss)), Math.max(4, Math.round(g.h * ss))), 0.8), dark: lum / (im.w * im.h) < 110, rgb: strong ? [R / L, G / L, B / L] : [0, 0, 0], f, mir: mirrored(f), thumb: unit(resizeGray(g, 16, 16).d), horiz: gy / (gx + gy + 1e-9) };
}

/** Shave off frame lines and slivers of paper or a neighbouring panel: edge rows that are nearly all white or all black. */
function trim(src: Rgba, b: Box): Box {
  const o = { ...b }, lx = Math.floor(b.w * 0.1), ly = Math.floor(b.h * 0.1);
  const edge = (x: number, y: number, dx: number, dy: number, n: number) => {
    let white = 0, black = 0;
    for (let i = 0; i < n; i++) { const k = ((y + dy * i) * src.w + x + dx * i) * 4, r = src.d[k], g = src.d[k + 1], bl = src.d[k + 2]; if (Math.min(r, g, bl) > 225) white++; else if (Math.max(r, g, bl) < 40) black++; }
    return [white / n, black / n];
  };
  // the line must differ from what lies just inside it, or a dark micrograph would be eaten away
  const side = (max: number, at: (i: number) => number[], len: () => number) => {
    let cut = 0;
    for (let i = 0; i < max; i++) { const [w, k] = at(i), [W, K] = at(Math.min(len() - 1, max + 2)); if ((w > 0.6 && W < 0.4) || (k > 0.6 && K < 0.4)) cut = i + 1; }
    return cut && Math.min(max, cut + 1);
  };
  const t = side(ly, (i) => edge(b.x, b.y + i, 1, 0, b.w), () => b.h), bt = side(ly, (i) => edge(b.x, b.y + b.h - 1 - i, 1, 0, b.w), () => b.h);
  const l = side(lx, (i) => edge(b.x + i, b.y, 0, 1, b.h), () => b.w), r = side(lx, (i) => edge(b.x + b.w - 1 - i, b.y, 0, 1, b.h), () => b.w);
  o.x += l; o.w -= l + r; o.y += t; o.h -= t + bt;
  return o;
}

/** Finds lettering and scale bars (pure white on dark pictures, pure black on bright ones), paints them over, returns where. */
function hideLabels(im: Rgba): Uint8Array | null {
  const { w, h, d } = im, n = w * h, hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])]++;
  let med = 0; for (let c = 0; med < 255 && (c += hist[med]) < n / 2; med++);
  const m = new Uint8Array(n); let k = 0;
  for (let i = 0; i < n; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mn = Math.min(r, g, b), mx = Math.max(r, g, b);
    if (med < 110 ? mn > 170 : mx < 45) { m[i] = 1; k++; }
  }
  if (!k || k > n * 0.06) return null; // too much of it to be lettering
  const R = Math.max(2, Math.round(Math.max(w, h) / 100)), o = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x])
    for (let Y = Math.max(0, y - R); Y <= Math.min(h - 1, y + R); Y++) o.fill(1, Y * w + Math.max(0, x - R), Y * w + Math.min(w, x + R + 1));
  // paint with the average of the nearest clean pixels left and right, so no new edge appears
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!o[y * w + x]) continue;
    let e = x; while (e < w && o[y * w + e]) e++;
    for (let c = 0; c < 3; c++) {
      const l = x > 0 ? d[(y * w + x - 1) * 4 + c] : e < w ? d[(y * w + e) * 4 + c] : 0, r = e < w ? d[(y * w + e) * 4 + c] : l;
      for (let q = x; q < e; q++) d[(y * w + q) * 4 + c] = l + ((r - l) * (q - x + 1)) / (e - x + 1);
    }
    x = e;
  }
  return o;
}

function unit(d: Float32Array): Float32Array {
  let m = 0; for (const v of d) m += v; m /= d.length;
  let s = 0; const o = new Float32Array(d.length);
  for (let i = 0; i < d.length; i++) { o[i] = d[i] - m; s += o[i] * o[i]; }
  s = Math.sqrt(s) || 1; for (let i = 0; i < o.length; i++) o[i] /= s;
  return o;
}

const pop = (v: number) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

interface Pair { i: number; j: number; dot: number }
function nearest(A: Features, sig: Uint32Array, desc: Float32Array, n: number): Pair[] {
  const out: Pair[] = [], a = A.sig;
  for (let i = 0; i < A.n; i++) {
    const p = i * 4; let b1 = 45, b2 = 45, b3 = 45, j1 = -1, j2 = -1, j3 = -1;
    for (let j = 0, q = 0; j < n; j++, q += 4) {
      const h = pop(a[p] ^ sig[q]) + pop(a[p + 1] ^ sig[q + 1]); if (h >= b3) continue;
      const H = h + pop(a[p + 2] ^ sig[q + 2]) + pop(a[p + 3] ^ sig[q + 3]);
      if (H < b1) { b3 = b2; j3 = j2; b2 = b1; j2 = j1; b1 = H; j1 = j; } else if (H < b2) { b3 = b2; j3 = j2; b2 = H; j2 = j; } else if (H < b3) { b3 = H; j3 = j; }
    }
    for (const j of [j1, j2, j3]) {
      if (j < 0) continue;
      let dot = 0; for (let k = 0, u = i * 128, v = j * 128; k < 128; k++) dot += A.desc[u + k] * desc[v + k];
      if (dot > 0.8) out.push({ i, j, dot });
    }
  }
  return out.sort((x, y) => y.dot - x.dot).slice(0, 160);
}

/** Candidate alignments from keypoints: every match proposes a similarity; keep the ones others agree with. */
function keypointCandidates(a: Panel, b: Panel, mirror: boolean): { t: Affine; inl: number }[] {
  const m = mirror ? nearest(a.f, b.mir.sig, b.mir.desc, b.f.n) : nearest(a.f, b.f.sig, b.f.desc, b.f.n);
  if (m.length < 3) return [];
  const out: { t: Affine; inl: number; set: Pair[] }[] = [], A = a.f, B = b.f;
  for (const p of m.slice(0, 90)) {
    const s = B.s[p.j] / A.s[p.i]; if (s < 0.25 || s > 4) continue;
    const r = mirror ? B.a[p.j] + A.a[p.i] : B.a[p.j] - A.a[p.i], c = Math.cos(r) * s, q = Math.sin(r) * s;
    const t: Affine = mirror ? [c, q, 0, q, -c, 0] : [c, -q, 0, q, c, 0];
    t[2] = B.x[p.j] - t[0] * A.x[p.i] - t[1] * A.y[p.i]; t[5] = B.y[p.j] - t[3] * A.x[p.i] - t[4] * A.y[p.i];
    const set = agree(t, m, A, B, Math.max(b.g.w, b.g.h) * 0.05);
    if (set.length >= 3) out.push({ t, inl: set.length, set });
  }
  out.sort((x, y) => y.inl - x.inl);
  const done: { t: Affine; inl: number }[] = [];
  for (const h of out.slice(0, 4)) {
    let t = fit(h.set, A, B, mirror) ?? h.t;
    const set = agree(t, m, A, B, Math.max(3, Math.max(b.g.w, b.g.h) * 0.02));
    if (set.length >= 3) t = fit(set, A, B, mirror) ?? t;
    const s = Math.sqrt(Math.abs(t[0] * t[4] - t[1] * t[3]));
    if (s < 0.25 || s > 4) continue;
    if (!done.some((d) => near(d.t, t, a.g))) done.push({ t, inl: set.length });
  }
  return done.slice(0, 2);
}
function agree(t: Affine, m: Pair[], A: Features, B: Features, tol: number): Pair[] {
  const usedI = new Set<number>(), out: Pair[] = [], seen = new Set<number>();
  for (const p of m) {
    const x = t[0] * A.x[p.i] + t[1] * A.y[p.i] + t[2] - B.x[p.j], y = t[3] * A.x[p.i] + t[4] * A.y[p.i] + t[5] - B.y[p.j];
    if (x * x + y * y > tol * tol || usedI.has(p.i)) continue;
    const cell = Math.round(A.x[p.i] / 3) * 4096 + Math.round(A.y[p.i] / 3); // one vote per place
    if (seen.has(cell)) continue;
    usedI.add(p.i); seen.add(cell); out.push(p);
  }
  return out;
}
/** Least-squares similarity (or mirrored similarity). */
function fit(s: Pair[], A: Features, B: Features, mirror: boolean): Affine | null {
  let ax = 0, ay = 0, bx = 0, by = 0; const n = s.length;
  if (n < 2) return null;
  for (const p of s) { ax += A.x[p.i]; ay += A.y[p.i]; bx += B.x[p.j]; by += B.y[p.j]; }
  ax /= n; ay /= n; bx /= n; by /= n;
  let C = 0, S = 0, D = 0; const f = mirror ? -1 : 1;
  for (const p of s) { const u = A.x[p.i] - ax, v = (A.y[p.i] - ay) * f, U = B.x[p.j] - bx, V = B.y[p.j] - by; C += u * U + v * V; S += u * V - v * U; D += u * u + v * v; }
  if (D < 1) return null;
  const c = C / D, q = S / D; // z -> (c + iq) z, after the optional y flip
  const t: Affine = [c, -q * f, 0, q, c * f, 0];
  t[2] = bx - t[0] * ax - t[1] * ay; t[5] = by - t[3] * ax - t[4] * ay;
  return t;
}
function near(a: Affine, b: Affine, g: Gray): boolean {
  let m = 0;
  for (const [x, y] of [[0, 0], [g.w, 0], [0, g.h], [g.w, g.h]]) m = Math.max(m, Math.hypot(a[0] * x + a[1] * y + a[2] - b[0] * x - b[1] * y - b[2], a[3] * x + a[4] * y + a[5] - b[3] * x - b[4] * y - b[5]));
  return m < Math.max(g.w, g.h) * 0.08;
}

/** Candidate alignments of the whole panel: the eight flips and quarter turns, stretched to fit. */
function frameCandidates(a: Panel, b: Panel): { t: Affine; inl: number }[] {
  const out: { t: Affine; inl: number; z: number }[] = [], N = 16, W = b.g.w, H = b.g.h, w = a.g.w, h = a.g.h;
  for (let o = 0; o < 8; o++) {
    const sw = o & 1, fx = o & 2, fy = o & 4;
    const asp = sw ? (h / w) / (W / H) : (w / h) / (W / H);
    if (asp < 0.6 || asp > 1.67) continue;
    let z = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let u = sw ? y : x, v = sw ? x : y; if (fx) u = N - 1 - u; if (fy) v = N - 1 - v;
      z += a.thumb[y * N + x] * b.thumb[v * N + u];
    }
    if (z < 0.75) continue;
    const X = sw ? [0, W / h] : [W / w, 0], Y = sw ? [H / w, 0] : [0, H / h];
    const t: Affine = [fx ? -X[0] : X[0], fx ? -X[1] : X[1], fx ? W - 1 : 0, fy ? -Y[0] : Y[0], fy ? -Y[1] : Y[1], fy ? H - 1 : 0];
    out.push({ t, inl: 0, z });
  }
  return out.sort((p, q) => q.z - p.z).slice(0, 2);
}

interface Check { zncc: number; hp: number; agreeFrac: number; agreeN: number; info: number; overlap: number; box: Box; t: Affine; k: number; grain: number; blocks: Blocks }
/** Which parts of A agree: 1 yes, 0 no, -1 blank or outside the overlap. */
export interface Blocks { cols: number; rows: number; ok: Int8Array }

/** Lay B over A under t, tighten the fit, then ask block by block whether the pictures agree. */
function verify(a: Panel, b: Panel, t0: Affine, tighten = true): Check | null {
  const sc = Math.sqrt(Math.abs(t0[0] * t0[4] - t0[1] * t0[3]));
  // work at the coarser of the two resolutions
  const down = Math.min(1, sc, (a.kind === "gray" ? 300 : 176) / Math.max(a.g.w, a.g.h)), w = Math.max(8, Math.round(a.g.w * down)), h = Math.max(8, Math.round(a.g.h * down));
  const kx = a.g.w / w, ky = a.g.h / h;
  const A = resizeGray(a.g, w, h);
  const bs = Math.min(1, 1 / (sc * Math.max(kx, ky))); // B pixels per working pixel -> 1
  const bw = Math.max(8, Math.round(b.g.w * bs)), bh = Math.max(8, Math.round(b.g.h * bs)), B = resizeGray(b.g, bw, bh), qx = bw / b.g.w, qy = bh / b.g.h;
  let t: Affine = [t0[0] * kx * qx, t0[1] * ky * qx, t0[2] * qx, t0[3] * kx * qy, t0[4] * ky * qy, t0[5] * qy];
  if (tighten) for (const sg of [2.5, 1.2]) {
    const fa = blur(A, sg), fb = blur(B, sg), t2 = refine(fa, fb, t, sg > 2 ? 10 : 8);
    const n1 = norm(fa, fb, t, 2), n2 = t2 && norm(fa, fb, t2, 2);
    if (t2 && n2 && (!n1 || n2.soft <= n1.soft)) t = t2;
  }
  // overlap and residual
  const W = new Float32Array(w * h), M = new Uint8Array(w * h); let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = t[0] * x + t[1] * y + t[2], v = t[3] * x + t[4] * y + t[5];
    W[y * w + x] = sample(B, u, v); // clamped outside, so the blurs below see no false edge
    if (u < 0 || v < 0 || u > bw - 1 || v > bh - 1) continue;
    n++;
    if (a.skip?.[Math.min(a.g.h - 1, Math.round(y * ky)) * a.g.w + Math.min(a.g.w - 1, Math.round(x * kx))]) continue;
    if (b.skip?.[Math.min(b.g.h - 1, Math.round(v / qy)) * b.g.w + Math.min(b.g.w - 1, Math.round(u / qx))]) continue;
    M[y * w + x] = 1;
  }
  if (n < 60 || n < w * h * 0.06) return null;
  const P = blur(A, 0.7), Q = blur({ w, h, d: W }, 0.7);
  const bl = Math.max(5, Math.min(12, Math.round(Math.min(w, h) / 7))), cols = Math.floor(w / bl), rows = Math.floor(h / bl);
  const grid = new Int8Array(cols * rows), blocks: Blocks = { cols, rows, ok: new Int8Array(cols * rows).fill(-1) }; let info = 0, ok = 0;
  let znSum = 0, znW = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, m = 0;
    for (let y = r * bl; y < (r + 1) * bl; y++) for (let x = c * bl; x < (c + 1) * bl; x++) {
      const i = y * w + x; if (!M[i]) continue; const p = P.d[i], q = Q.d[i];
      sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; m++;
    }
    if (m < bl * bl * 0.8) continue;
    const va = aa / m - (sa / m) ** 2, vb = bb / m - (sb / m) ** 2, cv = ab / m - (sa / m) * (sb / m);
    if (Math.max(va, vb) < 0.0012) continue; // blank here
    info++;
    const z = cv / Math.sqrt((va + 1e-4) * (vb + 1e-4)), wt = Math.sqrt(Math.max(va, vb));
    znSum += z * wt; znW += wt;
    blocks.ok[r * cols + c] = z > 0.7 ? 1 : 0;
    if (z > 0.7) { ok++; grid[r * cols + c] = 1; }
  }
  if (info < 4) return null;
  // grain: does the fine texture agree even where nothing is drawn? Two different bands can look alike; their noise cannot.
  const fa = blur(A, 0.5), fb = blur({ w, h, d: W }, 0.5), ca = blur(A, 1.6), cb = blur({ w, h, d: W }, 1.6);
  let gs = 0, gn = 0;
  for (let y = 0; y + 8 <= h; y += 8) for (let x = 0; x + 8 <= w; x += 8) {
    let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, m = 0;
    for (let j = y; j < y + 8; j++) for (let i = j * w + x; i < j * w + x + 8; i++) if (M[i]) { const p = fa.d[i] - ca.d[i], q = fb.d[i] - cb.d[i]; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; m++; }
    if (m < 50) continue;
    const va = aa / m - (sa / m) ** 2, vb = bb / m - (sb / m) ** 2;
    if (Math.max(va, vb) < 6e-6 || Math.min(va, vb) < 1e-7) continue; // too smooth to tell, or clipped to pure white or black
    gs += (ab / m - (sa / m) * (sb / m)) / Math.sqrt(va * vb); gn++;
  }
  const grain = gn > 3 ? gs / gn : 0.5;
  // whole-overlap correlation, plain and with slow shading removed
  const zncc = corr(P.d, Q.d, M), hpA = blur(A, 3), hpB = blur({ w, h, d: W }, 3);
  const ha = new Float32Array(w * h), hb = new Float32Array(w * h); for (let i = 0; i < ha.length; i++) { ha[i] = P.d[i] - hpA.d[i]; hb[i] = Q.d[i] - hpB.d[i]; }
  let x0 = cols, y0 = rows, x1 = -1, y1 = -1, comp = 0; // biggest connected agreeing patch
  const seen = new Uint8Array(cols * rows);
  for (let s = 0; s < grid.length; s++) if (grid[s] && !seen[s]) {
    const st = [s]; seen[s] = 1; let k = 0, X0 = cols, Y0 = rows, X1 = 0, Y1 = 0;
    while (st.length) { const p = st.pop()!, c = p % cols, r = (p - c) / cols; k++; X0 = Math.min(X0, c); X1 = Math.max(X1, c); Y0 = Math.min(Y0, r); Y1 = Math.max(Y1, r);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const R = r + dr, C = c + dc; if (R < 0 || C < 0 || R >= rows || C >= cols) continue; const q = R * cols + C; if (grid[q] && !seen[q]) { seen[q] = 1; st.push(q); } } }
    if (k > comp) { comp = k; x0 = X0; x1 = X1; y0 = Y0; y1 = Y1; }
  }
  // frame-wide agreement reads better as the whole overlap
  let box: Box;
  if (ok / info > 0.6) { let l = w, tp = h, rr = 0, bt = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (M[y * w + x]) { l = Math.min(l, x); rr = Math.max(rr, x + 1); tp = Math.min(tp, y); bt = Math.max(bt, y + 1); } box = { x: l, y: tp, w: rr - l, h: bt - tp }; }
  else box = { x: x0 * bl, y: y0 * bl, w: (x1 - x0 + 1) * bl, h: (y1 - y0 + 1) * bl };
  return {
    zncc, hp: corr(ha, hb, M), agreeFrac: ok / info, agreeN: comp, info, overlap: n / (w * h),
    box: { x: box.x * kx, y: box.y * ky, w: box.w * kx, h: box.h * ky },
    t: [t[0] / kx / qx, t[1] / ky / qx, t[2] / qx, t[3] / kx / qy, t[4] / ky / qy, t[5] / qy], k: znW ? znSum / znW : 0, grain, blocks,
  };
}
/** Correlation of A with warped B over their overlap, on a coarse sample. */
function warpCorr(A: Gray, B: Gray, t: Affine): number {
  let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0; const st = Math.max(1, Math.floor(Math.sqrt((A.w * A.h) / 900)));
  for (let y = 0; y < A.h; y += st) for (let x = 0; x < A.w; x += st) {
    const u = t[0] * x + t[1] * y + t[2], v = t[3] * x + t[4] * y + t[5];
    if (u < 0 || v < 0 || u > B.w - 1 || v > B.h - 1) continue;
    const p = A.d[y * A.w + x], q = sample(B, u, v); n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q;
  }
  return n < 30 ? -1 : (ab - (sa * sb) / n) / Math.sqrt((aa - (sa * sa) / n) * (bb - (sb * sb) / n) + 1e-9);
}
function corr(a: Float32Array, b: Float32Array, m: Uint8Array): number {
  let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
  for (let i = 0; i < a.length; i++) if (m[i]) { n++; sa += a[i]; sb += b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; ab += a[i] * b[i]; }
  return (ab - (sa * sb) / n) / Math.sqrt((aa - (sa * sa) / n) * (bb - (sb * sb) / n) + 1e-9);
}

/** Brightness and contrast that best map warped B onto A, and the typical error left. */
function norm(A: Gray, B: Gray, t: Affine, step: number) {
  const ps: number[] = [], qs: number[] = [];
  for (let y = 0; y < A.h; y += step) for (let x = 0; x < A.w; x += step) {
    const u = t[0] * x + t[1] * y + t[2], v = t[3] * x + t[4] * y + t[5];
    if (u < 1 || v < 1 || u > B.w - 2 || v > B.h - 2) continue;
    ps.push(A.d[y * A.w + x]); qs.push(sample(B, u, v));
  }
  if (ps.length < 40) return null;
  // quartiles, not mean and variance: a white sliver would spoil those
  const p = Float32Array.from(ps).sort(), q = Float32Array.from(qs).sort(), n = p.length, at = (a: Float32Array, f: number) => a[Math.floor((n - 1) * f)];
  const sp = at(p, 0.9) - at(p, 0.1), sq = at(q, 0.9) - at(q, 0.1), gain = Math.min(4, Math.max(0.25, sp / (sq || 1e-6)));
  const bias = at(p, 0.5) - gain * at(q, 0.5), e = Float32Array.from(ps, (v, i) => Math.abs(v - gain * qs[i] - bias)).sort();
  let soft = 0; const mad = Math.max(0.01, 2 * e[n >> 1]), ref = Math.max(0.02, sp / 4);
  for (const v of e) soft += v / (v + ref);
  return { gain, bias, mad, soft: soft / n };
}

/** Gauss-Newton affine alignment with brightness and contrast free. Returns null if it runs away. */
function refine(A: Gray, B: Gray, t0: Affine, iters: number): Affine | null {
  const { w, h } = A, t = [...t0] as Affine, step = Math.max(1, Math.round(Math.sqrt((w * h) / 2500)));
  const cx = w / 2, cy = h / 2, nrm = 2 / Math.max(w, h);
  for (let it = 0; it < iters; it++) {
    const nm = norm(A, B, t, step); if (!nm) return null;
    const H = new Float64Array(64), g = new Float64Array(8); let n = 0;
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      const u = t[0] * x + t[1] * y + t[2], v = t[3] * x + t[4] * y + t[5];
      if (u < 1 || v < 1 || u > B.w - 2 || v > B.h - 2) continue;
      const q = sample(B, u, v) * nm.gain + nm.bias, gx = (sample(B, u + 1, v) - sample(B, u - 1, v)) / 2 * nm.gain, gy = (sample(B, u, v + 1) - sample(B, u, v - 1)) / 2 * nm.gain;
      const X = (x - cx) * nrm, Y = (y - cy) * nrm;
      const J = [gx * X, gx * Y, gx, gy * X, gy * Y, gy, q, 1], e = A.d[y * w + x] - q;
      const wt = 1 / (1 + (e / nm.mad) ** 2); // a stray border or label must not drag the fit
      for (let i = 0; i < 8; i++) { const jw = J[i] * wt; g[i] += jw * e; for (let j = 0; j <= i; j++) H[i * 8 + j] += jw * J[j]; }
      n++;
    }
    if (n < 40) return null;
    for (let i = 0; i < 8; i++) { H[i * 8 + i] += 1e-4 * n * (i < 6 ? 0.01 : 0.001) + 1e-9; for (let j = i + 1; j < 8; j++) H[i * 8 + j] = H[j * 8 + i]; }
    const d = solve(H, g); if (!d) return null;
    const cap = 3 / Math.max(1e-6, Math.abs(d[2]), Math.abs(d[5]), Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[3]), Math.abs(d[4])), k = Math.min(1, cap);
    t[0] += d[0] * nrm * k; t[1] += d[1] * nrm * k; t[2] += (d[2] - d[0] * cx * nrm - d[1] * cy * nrm) * k;
    t[3] += d[3] * nrm * k; t[4] += d[4] * nrm * k; t[5] += (d[5] - d[3] * cx * nrm - d[4] * cy * nrm) * k;
    if (Math.abs(d[2]) + Math.abs(d[5]) < 0.02) break;
  }
  const det0 = t0[0] * t0[4] - t0[1] * t0[3], det = t[0] * t[4] - t[1] * t[3], r = det / det0;
  if (!(r > 0.6 && r < 1.7)) return null;
  const mx = t[0] * cx + t[1] * cy + t[2] - t0[0] * cx - t0[1] * cy - t0[2], my = t[3] * cx + t[4] * cy + t[5] - t0[3] * cx - t0[4] * cy - t0[5];
  if (Math.hypot(mx, my) > Math.max(B.w, B.h) * 0.12) return null;
  // no strong shear or stretch
  const c1 = Math.hypot(t[0], t[3]), c2 = Math.hypot(t[1], t[4]), dot = (t[0] * t[1] + t[3] * t[4]) / (c1 * c2);
  if (c1 / c2 > 1.8 || c2 / c1 > 1.8 || Math.abs(dot) > 0.25) return null;
  return t;
}
function solve(H: Float64Array, g: Float64Array): number[] | null {
  const n = 8, M = Array.from({ length: n }, (_, i) => [...H.slice(i * n, i * n + n), g[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; if (k) for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

function rescale(t: Affine, a: Panel, b: Panel): Affine {
  const ax = a.g.w / a.soft.w, ay = a.g.h / a.soft.h, bx = b.soft.w / b.g.w, by = b.soft.h / b.g.h;
  return [t[0] * ax * bx, t[1] * ay * bx, t[2] * bx, t[3] * ax * by, t[4] * ay * by, t[5] * by];
}

/** Best alignment of two panels with its evidence, whatever the score. The benchmark fits the model on these. */
export function bestAlignment(a: Panel, b: Panel): { c: Check; inl: number; feats: number[] } | null {
  let best: { c: Check; inl: number; feats: number[] } | null = null, top = -Infinity;
  const all = [...keypointCandidates(a, b, false), ...keypointCandidates(a, b, true), ...frameCandidates(a, b)];
  for (const { t, inl: own } of all) {
    const inl = Math.max(own, ...all.filter((o) => near(o.t, t, a.g)).map((o) => o.inl));
    const ts = rescale(t, a, b), z0 = warpCorr(a.soft, b.soft, ts); // cheap look first, on thumbnails
    const sure = inl >= 8; // enough keypoints agree that thumbnails don't get a veto
    if (z0 < 0.15 && !sure) continue;
    const r = refine(a.soft, b.soft, ts, 6), z1 = r ? warpCorr(a.soft, b.soft, r) : -1;
    if (Math.max(z0, z1) < 0.5 && !sure) continue;
    // many keypoints agreeing is already a good fit: also judge it untouched, in case tightening drifts
    for (const c of sure ? [verify(a, b, t), verify(a, b, t, false)] : [verify(a, b, t)]) {
    if (!c) continue;
    const feats = [c.zncc, c.hp, c.agreeFrac, Math.log1p(c.agreeN), Math.log1p(inl), Math.min(1, c.overlap), c.k, (a.horiz + b.horiz) / 2, c.grain];
    // two graphs share letters, ticks and boxes: ask for more of them, over more of the panel
    if (a.kind === "plot" && b.kind === "plot" && (inl < 8 || c.overlap < 0.35)) continue;
    const s = c.agreeFrac * Math.log1p(c.agreeN) + c.hp + c.zncc;
    if (s > top) { top = s; best = { c, inl, feats }; }
    }
  }
  return best;
}

export function group(a: Panel, b: Panel): "photo" | "gray" | "plot" {
  return a.kind === "plot" && b.kind === "plot" ? "plot" : a.kind === "photo" || b.kind === "photo" ? "photo" : "gray";
}
const STRETCH = [1, 1, 0, 0, 0, 0, 1, 0, 1]; // correlations: 0.97 and 0.99 are far apart
export const stretch = (f: number[]) => f.map((v, i) => (STRETCH[i] ? Math.atanh(Math.max(-0.9, Math.min(0.995, v))) : v));
export function scoreOf(feats: number[], m: { w: number[]; b: number }): number {
  return 1 / (1 + Math.exp(-stretch(feats).reduce((z, v, i) => z + m.w[i] * v, m.b)));
}

export function comparePanels(a: Panel, b: Panel): Match | null {
  const r = bestAlignment(a, b); if (!r || r.feats[2] <= 0.3) return null; // fewer than a third of the patches agree: the model was not fitted on these
  const m = MODEL[group(a, b)], score = scoreOf(r.feats, m);
  if (score < m.cut) return null;
  return describeMatch(a, b, r.c, score, r.feats);
}

/** Does some colour channel of A fail to follow the same channel of B where they overlap? A copy, even brightened, never does that. */
function recoloured(a: Panel, b: Panel, t: Affine): boolean {
  const A = a.tone, B = b.tone, ka = a.box.w / A.w, kb = B.w / b.box.w, st = Array.from({ length: 3 }, () => [0, 0, 0, 0, 0]); let n = 0;
  for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) {
    const X = x * ka, Y = y * ka, u = Math.round((t[0] * X + t[1] * Y + t[2]) * kb), v = Math.round((t[3] * X + t[4] * Y + t[5]) * kb);
    if (u < 0 || v < 0 || u >= B.w || v >= B.h) continue;
    const i = (y * A.w + x) * 4, j = (v * B.w + u) * 4;
    if (Math.min(A.d[i], A.d[i + 1], A.d[i + 2]) > 170 || Math.min(B.d[j], B.d[j + 1], B.d[j + 2]) > 170) continue; // lettering
    n++; for (let c = 0; c < 3; c++) { const p = A.d[i + c], q = B.d[j + c], s = st[c]; s[0] += p; s[1] += q; s[2] += p * p; s[3] += q * q; s[4] += p * q; }
  }
  if (n < 60) return false;
  return st.some(([p, q, pp, qq, pq]) => { const va = pp / n - (p / n) ** 2, vb = qq / n - (q / n) ** 2; return Math.max(va, vb) > 100 && (pq / n - (p / n) * (q / n)) / Math.sqrt((va + 9) * (vb + 9)) < 0.5; });
}

export function describeMatch(a: Panel, b: Panel, c: Check, score: number, feats: number[]): Match {
  const sa = a.scale, sb = b.scale, T = c.t;
  const t: Affine = [T[0] * sa / sb, T[1] * sa / sb, T[2] / sb, T[3] * sa / sb, T[4] * sa / sb, T[5] / sb];
  const det = t[0] * t[4] - t[1] * t[3], zoom = Math.sqrt(Math.abs(det)), mirror = det < 0;
  const rotation = Math.round((Math.atan2(t[3], t[0]) * 180) / Math.PI);
  const areaA = { x: c.box.x / sa, y: c.box.y / sa, w: c.box.w / sa, h: c.box.h / sa };
  const pts = [[areaA.x, areaA.y], [areaA.x + areaA.w, areaA.y], [areaA.x, areaA.y + areaA.h], [areaA.x + areaA.w, areaA.y + areaA.h]].map(([x, y]) => [t[0] * x + t[1] * y + t[2], t[3] * x + t[4] * y + t[5]]);
  const X = pts.map((p) => Math.min(b.box.w, Math.max(0, p[0]))), Y = pts.map((p) => Math.min(b.box.h, Math.max(0, p[1])));
  const areaB = { x: Math.min(...X), y: Math.min(...Y), w: Math.max(...X) - Math.min(...X), h: Math.max(...Y) - Math.min(...Y) };
  // Same field, different colour channel (DAPI / GFP / merge): upright, same size, and the colours don't follow each other.
  const tint = (p: Panel) => p.rgb.some((v) => v > 0), upright = !mirror && Math.abs(rotation) <= 2;
  const z = Math.max(zoom, 1 / zoom);
  // ... or neighbours in one row or column of one figure, which is how channel views are laid out.
  const p = a.box, q = b.box, sameSize = Math.abs(p.w - q.w) < p.w * 0.06 && Math.abs(p.h - q.h) < p.h * 0.06;
  const beside = a.fig === b.fig && sameSize && ((Math.abs(p.y - q.y) < p.h * 0.05 && Math.abs(p.x - q.x) < p.w * 1.3) || (Math.abs(p.x - q.x) < p.w * 0.05 && Math.abs(p.y - q.y) < p.h * 1.3));
  const fluor = (u: Panel) => tint(u) && u.dark;
  const reason = upright && (fluor(a) || fluor(b)) && (recoloured(a, b, t) || (beside && Math.abs(zoom - 1) < 0.06 && Math.hypot(t[2], t[5]) < Math.max(p.w, p.h) * 0.05 && fluor(a) && fluor(b) && feats[1] < 0.994)) ? "channel" as const
    : !mirror && Math.abs(rotation) <= 3 && z > 1.8 && a.kind !== "plot" ? "zoom" as const : undefined;
  return { score, verdict: reason ? "expected" : "check", reason, t, areaA, areaB, rotation, mirror, zoom, overlap: c.overlap, agree: c.agreeFrac, blocks: c.blocks, feats };
}
