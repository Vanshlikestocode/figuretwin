// Plants duplicates in clean CC BY figures. Seeded; image operations are sharp's (libvips), not the engine's.
import sharp from "sharp";
export function rng(seed) { let z = seed >>> 0 || 1; return () => { z = (z + 0x6d2b79f5) >>> 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
export const KINDS = ["copy", "turn", "flip", "tilt", "rescale", "contrast", "overlap", "combined"];
export const toRaw = async (s) => { const { data, info } = await s.ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { w: info.width, h: info.height, d: data }; };

const cover = (buf, w, h) => sharp(buf).metadata().then((m) => { // native scale, centre-cropped to the slot
  const cw = Math.min(m.width, w), ch = Math.min(m.height, h);
  return sharp(buf).extract({ left: (m.width - cw) >> 1, top: (m.height - ch) >> 1, width: cw, height: ch }).png({ compressionLevel: 0 }).toBuffer();
});
const tiltCrop = async (buf, deg) => { // rotate, then keep the largest upright rectangle with no empty corner
  const m = await sharp(buf).metadata(), r = (Math.abs(deg) * Math.PI) / 180, s = Math.sin(r), c = Math.cos(r), w = m.width, h = m.height;
  const L = Math.max(w, h), S = Math.min(w, h); let cw, ch;
  if (S <= 2 * s * c * L) { const x = 0.5 * S; [cw, ch] = w >= h ? [x / s, x / c] : [x / c, x / s]; }
  else { const k = c * c - s * s; cw = (w * c - h * s) / k; ch = (h * c - w * s) / k; }
  const rot = await sharp(buf).rotate(deg, { background: "#fff" }).png({ compressionLevel: 0 }).toBuffer(), R = await sharp(rot).metadata();
  cw = Math.max(4, Math.floor(cw) - 2); ch = Math.max(4, Math.floor(ch) - 2);
  return sharp(rot).extract({ left: (R.width - cw) >> 1, top: (R.height - ch) >> 1, width: cw, height: ch }).png({ compressionLevel: 0 }).toBuffer();
};
const scaled = async (buf, k) => { const m = await sharp(buf).metadata(); return sharp(buf).resize(Math.max(4, Math.round(m.width * k)), Math.max(4, Math.round(m.height * k))).png({ compressionLevel: 0 }).toBuffer(); };
const recolour = (buf, R) => { const gain = 0.7 + R() * 0.6, bias = (R() - 0.5) * 50; let s = sharp(buf); s = R() < 0.5 ? s.gamma(1.3 + R() * 0.7) : s; return s.linear(gain, bias).png({ compressionLevel: 0 }).toBuffer(); };

/** figs: {file, src: sharp-readable PNG buffer, w, h, boxes}. Returns the altered pictures, or null if this paper has no fit pair. */
export async function plant(kind, figs, R, tries = 40) {
  const plotOk = ["copy", "rescale", "contrast"].includes(kind); // nobody mirrors a bar chart
  for (let t = 0; t < tries; t++) {
    const fa = figs[Math.floor(R() * figs.length)], fb = R() < 0.6 ? fa : figs[Math.floor(R() * figs.length)];
    const A = fa.boxes[Math.floor(R() * fa.boxes.length)], B = fb.boxes[Math.floor(R() * fb.boxes.length)];
    if (!A || !B || A === B || A.kind !== B.kind || (A.kind === "plot" && (!plotOk || R() < 0.5))) continue;
    const ra = A.w / A.h, rb = B.w / B.h, ar = (A.w * A.h) / (B.w * B.h);
    if (ra / rb > 2 || rb / ra > 2 || ar > 2.5 || ar < 0.4) continue;
    if (fa === fb && A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h) continue;
    const i = Math.round(Math.min(A.w, A.h) * 0.02);
    const srcBox = { left: A.x + i, top: A.y + i, width: A.w - 2 * i, height: A.h - 2 * i };
    let buf = await sharp(fa.src).extract(srcBox).removeAlpha().png({ compressionLevel: 0 }).toBuffer();
    const st = await sharp(buf).greyscale().stats(); if (st.channels[0].stdev < 10) continue; // a near-blank panel has nothing to copy
    const strip = Math.max(ra, 1 / ra) > 2;
    let patchA = null;
    if (kind === "turn") buf = await sharp(buf).rotate(strip ? 180 : [90, 180, 270][Math.floor(R() * 3)]).png({ compressionLevel: 0 }).toBuffer();
    if (kind === "flip") buf = await (R() < 0.5 ? sharp(buf).flop() : sharp(buf).flip()).png({ compressionLevel: 0 }).toBuffer();
    if (kind === "tilt") buf = await tiltCrop(buf, (R() < 0.5 ? -1 : 1) * (3 + R() * (strip ? 3 : 17)));
    if (kind === "rescale") buf = await scaled(buf, R() < 0.5 ? 0.6 + R() * 0.25 : 1.2 + R() * 0.4);
    if (kind === "contrast") buf = await recolour(buf, R);
    if (kind === "overlap") { // two crops of one field: each 65% as long, sharing 46% of it
      const m = await sharp(buf).metadata(), wide = m.width >= m.height, l = Math.round((wide ? m.width : m.height) * 0.65), L = wide ? m.width : m.height;
      const part = (o) => sharp(buf).extract(wide ? { left: o, top: 0, width: l, height: m.height } : { left: 0, top: o, width: m.width, height: l }).png({ compressionLevel: 0 }).toBuffer();
      const p1 = await part(0), p2 = await part(L - l); patchA = p1; buf = p2;
    }
    if (kind === "combined") {
      buf = await (R() < 0.5 ? sharp(buf).flop() : sharp(buf).flip()).png({ compressionLevel: 0 }).toBuffer();
      if (!strip && R() < 0.5) buf = await sharp(buf).rotate(90).png({ compressionLevel: 0 }).toBuffer();
      buf = await recolour(await scaled(buf, R() < 0.5 ? 0.7 + R() * 0.15 : 1.2 + R() * 0.3), R);
    }
    buf = await cover(buf, B.w, B.h);
    const m = await sharp(buf).metadata(); if (Math.min(m.width, m.height) < 14 || m.width * m.height < 0.2 * B.w * B.h) continue;
    const paste = async (fig, box, patch) => {
      const q = await sharp(patch).metadata(), blank = await sharp({ create: { width: box.w, height: box.h, channels: 3, background: "#fff" } }).png({ compressionLevel: 0 }).toBuffer();
      const left = box.x + ((box.w - q.width) >> 1), top = box.y + ((box.h - q.height) >> 1);
      return { png: await sharp(fig).composite([{ input: blank, left: box.x, top: box.y }, { input: patch, left, top }]).png({ compressionLevel: 0 }).toBuffer(), box: { x: left, y: top, w: q.width, h: q.height } };
    };
    let pngA = fa.src, boxA = { x: A.x, y: A.y, w: A.w, h: A.h };
    if (patchA) { const r = await paste(pngA, A, patchA); pngA = r.png; boxA = r.box; }
    const rB = await paste(fa === fb ? pngA : fb.src, B, buf);
    if (fa === fb) pngA = rB.png;
    const q = 82 + Math.floor(R() * 12), jpg = (b) => sharp(b).removeAlpha().jpeg({ quality: q }).toBuffer();
    const imA = await toRaw(sharp(await jpg(pngA))), imB = fa === fb ? imA : await toRaw(sharp(await jpg(rB.png)));
    return { kind, panel: A.kind, same: fa === fb, files: [fa.file, fb.file], imA, imB, boxA, boxB: rB.box };
  }
  return null;
}
