export interface Rgba { w: number; h: number; d: Uint8ClampedArray | Uint8Array }
export interface Gray { w: number; h: number; d: Float32Array }
export interface Box { x: number; y: number; w: number; h: number }

/** Area-averaged crop of `box`, scaled by `s` (<= 1), RGBA in and out. */
export function cropScaled(src: Rgba, box: Box, s: number): Rgba {
  const w = Math.max(1, Math.round(box.w * s)), h = Math.max(1, Math.round(box.h * s));
  const out = new Uint8ClampedArray(w * h * 4);
  const fx = box.w / w, fy = box.h / h;
  for (let y = 0; y < h; y++) {
    const y0 = box.y + Math.floor(y * fy), y1 = Math.max(y0 + 1, box.y + Math.floor((y + 1) * fy));
    for (let x = 0; x < w; x++) {
      const x0 = box.x + Math.floor(x * fx), x1 = Math.max(x0 + 1, box.x + Math.floor((x + 1) * fx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1 && yy < src.h; yy++) for (let xx = x0; xx < x1 && xx < src.w; xx++) {
        const i = (yy * src.w + xx) * 4, a = src.d[i + 3] / 255;
        // transparent pixels read as white paper
        r += src.d[i] * a + 255 * (1 - a); g += src.d[i + 1] * a + 255 * (1 - a); b += src.d[i + 2] * a + 255 * (1 - a); n++;
      }
      const o = (y * w + x) * 4;
      out[o] = n ? r / n : 255; out[o + 1] = n ? g / n : 255; out[o + 2] = n ? b / n : 255; out[o + 3] = 255;
    }
  }
  return { w, h, d: out };
}

/** Channel mean in 0..1, stretched between the 1st and 99.5th percentile so exposure changes cancel out. */
export function stretchedGray(im: Rgba): Gray {
  const n = im.w * im.h, d = new Float32Array(n), hist = new Uint32Array(766);
  for (let i = 0; i < n; i++) { const v = im.d[i * 4] + im.d[i * 4 + 1] + im.d[i * 4 + 2]; d[i] = v; hist[v]++; }
  let lo = 0, hi = 765;
  for (let c = 0, v = 0; v < 766; v++) { c += hist[v]; if (c >= n * 0.01) { lo = v; break; } }
  for (let c = 0, v = 765; v >= 0; v--) { c += hist[v]; if (c >= n * 0.005) { hi = v; break; } }
  const r = Math.max(hi - lo, 24); // a near-blank panel is not stretched into pure noise
  for (let i = 0; i < n; i++) d[i] = Math.min(1, Math.max(0, (d[i] - lo) / r));
  return { w: im.w, h: im.h, d };
}

export function blur(g: Gray, sigma: number): Gray {
  const r = Math.max(1, Math.ceil(sigma * 3)), k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const { w, h, d } = g, t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    if (x >= r && x < w - r) for (let i = -r, p = y * w + x - r; i <= r; i++, p++) s += d[p] * k[i + r];
    else for (let i = -r; i <= r; i++) s += d[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r];
    t[y * w + x] = s;
  }
  for (let y = 0; y < h; y++) for (let i = -r; i <= r; i++) {
    const yy = Math.min(h - 1, Math.max(0, y + i)) * w, q = k[i + r], row = y * w;
    for (let x = 0; x < w; x++) o[row + x] += t[yy + x] * q;
  }
  return { w, h, d: o };
}

export function resizeGray(g: Gray, w: number, h: number): Gray {
  const o = new Float32Array(w * h), fx = g.w / w, fy = g.h / h;
  if (fx > 1.2 || fy > 1.2) return areaGray(g, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = sample(g, (x + 0.5) * fx - 0.5, (y + 0.5) * fy - 0.5);
  return { w, h, d: o };
}

export function sample(g: Gray, x: number, y: number): number {
  x = Math.min(g.w - 1.001, Math.max(0, x)); y = Math.min(g.h - 1.001, Math.max(0, y));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * g.w + x0;
  const x1 = x0 + 1 < g.w ? 1 : 0, y1 = y0 + 1 < g.h ? g.w : 0;
  return (g.d[i] * (1 - fx) + g.d[i + x1] * fx) * (1 - fy) + (g.d[i + y1] * (1 - fx) + g.d[i + y1 + x1] * fx) * fy;
}

/** Shrink by averaging 2x2 sub-samples per output pixel step over the covered area. */
function areaGray(g: Gray, w: number, h: number): Gray {
  const o = new Float32Array(w * h), fx = g.w / w, fy = g.h / h, nx = Math.max(1, Math.ceil(fx)), ny = Math.max(1, Math.ceil(fy));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) s += sample(g, (x + (i + 0.5) / nx) * fx - 0.5, (y + (j + 0.5) / ny) * fy - 0.5);
    o[y * w + x] = s / (nx * ny);
  }
  return { w, h, d: o };
}
