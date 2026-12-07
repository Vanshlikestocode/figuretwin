import { cropScaled, type Box, type Rgba } from "./image.ts";

export type Kind = "photo" | "gray" | "plot";
export interface PanelBox extends Box { kind: Kind }

/** Panels smaller than this (source pixels, short side) hold too little detail to compare. */
export const MIN_SIDE = 28, MIN_AREA = 3000;
const WORK = 1400; // long side used for splitting

/** Find the panels of a composite figure. `blank` boxes (PDF text) are treated as paper. */
export function splitFigure(src: Rgba, blank: Box[] = []): PanelBox[] {
  const s = Math.min(1, WORK / Math.max(src.w, src.h));
  const im = cropScaled(src, { x: 0, y: 0, w: src.w, h: src.h }, s), { w, h } = im, n = w * h;
  const ink = new Uint8Array(n), lum = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = im.d[i * 4], g = im.d[i * 4 + 1], b = im.d[i * 4 + 2];
    lum[i] = (r + g + b) / 3; ink[i] = Math.min(r, g, b) < 243 ? 1 : 0;
  }
  for (const t of blank) for (let y = Math.max(0, Math.floor(t.y * s) - 1); y < Math.min(h, (t.y + t.h) * s + 1); y++)
    ink.fill(0, y * w + Math.max(0, Math.floor(t.x * s) - 1), y * w + Math.min(w, Math.ceil((t.x + t.w) * s) + 1));
  const long = Math.max(w, h), min = Math.max(14, long * 0.018), area = Math.max(min * min * 2, long * long * 0.0008);
  const out: Box[] = [];

  // 1. solid pictures: connected ink whose box is mostly filled
  const solid: Box[] = [], frames: Box[] = [];
  for (const c of components(ink, w, h)) {
    if (c.w < min || c.h < min || c.w * c.h < area) continue;
    (c.n / (c.w * c.h) > 0.55 ? solid : frames).push(c);
  }
  // a drawn rectangle (the usual blot frame) is a panel whatever it holds
  for (const f of frames.splice(0)) (outlined(f, ink, w) ? solid : frames).push(f);
  for (const b of merge(solid)) for (const p of cut(b, im, lum, w, min)) out.push(p);

  // 2. what is left: plots, framed or pale blots. Join nearby ink, then drop text.
  for (const b of out) for (let y = b.y; y < b.y + b.h; y++) ink.fill(0, y * w + b.x, y * w + b.x + b.w);
  const r = Math.max(2, Math.round(long * 0.004)), fat = dilate(ink, w, h, r);
  for (const c of merge(components(fat, w, h))) {
    if (c.w < min * 1.5 || c.h < min || c.w * c.h < area) continue;
    const parts = inside(frames, c);
    const biggest = parts.reduce((m, p) => Math.max(m, p.w * p.h), 0) / (c.w * c.h);
    let mid = 0, inkN = 0, core = 0;
    for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) { const i = y * w + x; if (ink[i]) { inkN++; if (lum[i] > 50 && lum[i] < 215) mid++; if (x > 2 && y > 2 && x < w - 3 && y < h - 3 && ink[i - 3] && ink[i + 3] && ink[i - 3 * w] && ink[i + 3 * w]) core++; } }
    const soft = inkN > c.w * c.h * 0.12 && mid / inkN > 0.4 && core / inkN > 0.4; // thick strokes: bands, not letters
    if (biggest < 0.3 && !soft) continue; // words and arrows
    out.push({ x: c.x + r, y: c.y + r, w: Math.max(1, c.w - 2 * r), h: Math.max(1, c.h - 2 * r) });
  }
  const boxes = out.filter((b) => b.w >= min && b.h >= min * 0.6 && b.w * b.h >= area && !blankBox(b, lum, w))
    .filter((b, i, all) => !all.some((o, j) => j !== i && contains(o, b) && (o.w * o.h > b.w * b.h || j < i) && (kindOf(o, im) !== "plot" || (b.w * b.h < o.w * o.h * 0.15 && flat(b, lum, w)))));
  return boxes.map((b) => ({ x: Math.round(b.x / s), y: Math.round(b.y / s), w: Math.max(1, Math.min(src.w - Math.round(b.x / s), Math.round(b.w / s))), h: Math.max(1, Math.min(src.h - Math.round(b.y / s), Math.round(b.h / s))), kind: kindOf(b, im) }))
    .map((b): PanelBox => { const t = tighten(src, b); return t ? { ...t, kind: classify(src, t) } : b.kind !== "plot" && drawn(src, b) ? { ...b, kind: "plot" } : b; })
    .filter((b) => Math.min(b.w, b.h) >= (b.kind === "plot" ? 2 * MIN_SIDE : MIN_SIDE * 0.6) && b.w * b.h >= (b.kind === "plot" ? 2.5 * MIN_AREA : MIN_AREA))
    .sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x);
}

/** Cut away blank paper inside a box (a small picture centred in a big slot). Null if there is none worth cutting. */
function tighten(src: Rgba, b: Box): Box | null {
  const side = (len: number, n: number, at: (i: number, k: number) => number) => {
    let cut = 0;
    for (let i = 0; i < len * 0.42; i++) {
      let ink = 0; for (let k = 0; k < n; k++) { const j = at(i, k) * 4; if (Math.min(src.d[j], src.d[j + 1], src.d[j + 2]) < 246) ink++; }
      if (ink <= n * 0.02) cut = i + 1; else if (i > 4) break; // the first few rows may hold a neighbour's edge
    }
    return cut < 6 ? 0 : cut;
  };
  const W = src.w, t = side(b.h, b.w, (i, k) => (b.y + i) * W + b.x + k), m = side(b.h, b.w, (i, k) => (b.y + b.h - 1 - i) * W + b.x + k), l = side(b.w, b.h, (i, k) => (b.y + k) * W + b.x + i), r = side(b.w, b.h, (i, k) => (b.y + k) * W + b.x + b.w - 1 - i);
  return t + m + l + r ? { x: b.x + l, y: b.y + t, w: b.w - l - r, h: b.h - t - m } : null;
}

export function classify(src: Rgba, b: Box): Kind {
  const s = Math.min(1, 200 / Math.max(b.w, b.h));
  const im = cropScaled(src, b, s);
  const kind = kindOf({ x: 0, y: 0, w: im.w, h: im.h }, im);
  return kind !== "plot" && drawn(src, b) ? "plot" : kind;
}

/** Drawn (bars, boxed words, schematics) rather than photographed: where brightness changes at all, it jumps. */
function drawn(src: Rgba, b: Box): boolean {
  let soft = 0, hard = 0, black = 0;
  const L = (x: number, y: number) => { const i = (y * src.w + x) * 4; return src.d[i] + src.d[i + 1] + src.d[i + 2]; };
  for (let y = b.y + 2; y < Math.min(src.h, b.y + b.h) - 4; y++) for (let x = b.x + 2; x < Math.min(src.w, b.x + b.w) - 4; x++) {
    const d = Math.max(Math.abs(L(x, y) - L(x + 2, y)), Math.abs(L(x, y) - L(x, y + 2)));
    if (d > 120) hard++; else if (d > 6) soft++; if (L(x, y) < 150) black++;
  }
  return soft < 0.68 * (soft + hard + 1) && black < 0.5 * b.w * b.h; // bright cells on black jump too
}

function kindOf(b: Box, im: Rgba): Kind {
  let white = 0, chroma = 0, sum = 0; const bins = new Map<number, number>(); const n = b.w * b.h;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
    const i = (y * im.w + x) * 4, r = im.d[i], g = im.d[i + 1], bl = im.d[i + 2], mn = Math.min(r, g, bl), mx = Math.max(r, g, bl);
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (bl >> 3); bins.set(k, (bins.get(k) ?? 0) + 1);
    sum += mx; if (mn > 238) white++;
    if (mx - mn > 30) chroma++;
  }
  // drawn, not photographed: four exact colours cover nearly everything (and it isn't a dark micrograph)
  const top = [...bins.values()].sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0) / n;
  if (top > 0.8 && sum / n > 90) return "plot";
  return white / n > 0.5 ? "plot" : chroma / n > 0.12 || sum / n < 90 ? "photo" : "gray";
}

function blankBox(b: Box, lum: Uint8Array, w: number): boolean {
  let s = 0, q = 0; const n = b.w * b.h;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) { const v = lum[y * w + x]; s += v; q += v * v; }
  return q / n - (s / n) ** 2 < 9;
}

/** All four sides drawn. */
function outlined(b: Box, ink: Uint8Array, w: number): boolean {
  const side = (n: number, at: (i: number, k: number) => number) => {
    let hit = 0;
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) if (ink[at(i, k)]) { hit++; break; }
    return hit > n * 0.9;
  };
  return side(b.w, (i, k) => (b.y + k) * w + b.x + i) && side(b.w, (i, k) => (b.y + b.h - 1 - k) * w + b.x + i)
    && side(b.h, (i, k) => (b.y + i) * w + b.x + k) && side(b.h, (i, k) => (b.y + i) * w + b.x + b.w - 1 - k);
}

/** A bar or a legend swatch: one even colour. */
function flat(b: Box, lum: Uint8Array, w: number): boolean {
  let f = 0;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x + 1; x < b.x + b.w; x++) if (Math.abs(lum[y * w + x] - lum[y * w + x - 1]) <= 3) f++;
  return f > b.w * b.h * 0.7;
}

/** Cut a solid block along straight lines that cross it: white or black rules, or a sharp seam. */
function cut(b: Box, im: Rgba, lum: Uint8Array, w: number, min: number, depth = 0): Box[] {
  if (depth > 8) return [b];
  let best: { axis: 0 | 1; from: number; to: number; score: number } | null = null;
  for (const axis of [0, 1] as const) {
    const len = axis ? b.h : b.w, span = axis ? b.w : b.h;
    if (len < min * 2) continue;
    const mean = new Float32Array(len), sd = new Float32Array(len), seam = new Float32Array(len), hit = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      let s = 0, q = 0, d = 0, hn = 0;
      for (let j = 0; j < span; j++) {
        const p = axis ? (b.y + i) * w + b.x + j : (b.y + j) * w + b.x + i, v = lum[p];
        s += v; q += v * v;
        if (i > 0) {
          const o = axis ? p - w : p - 1, P = p * 4, O = o * 4;
          const df = Math.max(Math.abs(im.d[P] - im.d[O]), Math.abs(im.d[P + 1] - im.d[O + 1]), Math.abs(im.d[P + 2] - im.d[O + 2]));
          d += df; if (df > 12) hn++;
        }
      }
      mean[i] = s / span; sd[i] = Math.sqrt(Math.max(0, q / span - mean[i] ** 2)); seam[i] = d / span; hit[i] = hn / span;
    }
    const typical = median(seam), tsd = median(sd);
    for (let i = Math.round(min * 0.8); i < len - min * 0.8; i++) {
      // a rule: a uniform line standing out from both sides
      for (const t of [1, 2, 3, 4, 6, 8, 11, 15]) {
        if (i + t >= len - min * 0.8) break;
        let msd = 0, m = 0; for (let k = 0; k < t; k++) { msd = Math.max(msd, sd[i + k]); m += mean[i + k] / t; }
        if (msd > Math.max(14, Math.min(26, tsd * 0.6))) continue;
        const l = Math.min(mean[i - 2], mean[i - 4]), r = Math.min(mean[i + t + 1], mean[i + t + 3]);
        const L = Math.max(mean[i - 2], mean[i - 4]), R = Math.max(mean[i + t + 1], mean[i + t + 3]);
        const light = m - Math.max(L, R), dark = Math.min(l, r) - m;
        const c = m > 190 ? light : m < 45 ? dark : 0;
        if (c > 28 && tsd + c > 34) { const score = c + t; if (!best || score > best.score) best = { axis, from: i, to: i + t, score }; }
      }
      // a seam: two pictures touching. Nearly every pixel jumps at once.
      if (hit[i] > 0.8 && seam[i] > 4 * typical + 14) { const score = seam[i]; if (!best || score > best.score) best = { axis, from: i, to: i, score }; }
    }
  }
  if (!best) return [b];
  const { axis, from, to } = best;
  const A = axis ? { ...b, h: from } : { ...b, w: from };
  const B = axis ? { ...b, y: b.y + to, h: b.h - to } : { ...b, x: b.x + to, w: b.w - to };
  return [...cut(A, im, lum, w, min, depth + 1), ...cut(B, im, lum, w, min, depth + 1)];
}

const median = (a: Float32Array) => a.slice().sort()[a.length >> 1] ?? 0;
const contains = (o: Box, b: Box) => b.x >= o.x - 2 && b.y >= o.y - 2 && b.x + b.w <= o.x + o.w + 2 && b.y + b.h <= o.y + o.h + 2;
const inside = <T extends Box>(a: T[], c: Box) => a.filter((p) => contains(c, p));

/** Join boxes that overlap by more than a third of the smaller one. */
function merge<T extends Box>(list: T[]): Box[] {
  const a: Box[] = list.map(({ x, y, w, h }) => ({ x, y, w, h }));
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < a.length; i++) for (let j = a.length - 1; j > i; j--) {
      const p = a[i], q = a[j], ox = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x), oy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
      if (ox > 0 && oy > 0 && ox * oy > Math.min(p.w * p.h, q.w * q.h) / 3) {
        const x = Math.min(p.x, q.x), y = Math.min(p.y, q.y);
        a[i] = { x, y, w: Math.max(p.x + p.w, q.x + q.w) - x, h: Math.max(p.y + p.h, q.y + q.h) - y }; a.splice(j, 1); again = true;
      }
    }
  }
  return a;
}

function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const t = new Uint8Array(w * h), o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, last = -1e9; x < w + r; x++) { if (x < w && m[y * w + x]) last = x; if (x >= r && x - r < w && last >= x - 2 * r) t[y * w + x - r] = 1; }
  for (let x = 0; x < w; x++) for (let y = 0, last = -1e9; y < h + r; y++) { if (y < h && t[y * w + x]) last = y; if (y >= r && y - r < h && last >= y - 2 * r) o[(y - r) * w + x] = 1; }
  return o;
}

function components(m: Uint8Array, w: number, h: number): (Box & { n: number })[] {
  const seen = new Uint8Array(w * h), stack: number[] = [], out: (Box & { n: number })[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || seen[s]) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0; seen[s] = 1; stack.push(s);
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && m[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && m[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && m[p - w] && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && m[p + w] && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
    }
    out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n });
  }
  return out;
}
