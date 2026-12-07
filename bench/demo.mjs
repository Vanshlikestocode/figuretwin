// Builds the three made-up demo figures in public/demo from openly licensed pictures. They come from no paper, and we planted every repeat.
import sharp from "sharp"; import fs from "fs"; import { rng } from "./plant.mjs";
const C = (n) => `bench/data/commons/${n}.img`;
const cut = async (n, fx, fy, w, h, size, f = (s) => s) => sharp(await f(sharp(await sharp(C(n)).extract(await at(n, fx, fy, w, h)).removeAlpha().png().toBuffer())).png().toBuffer()).resize(size[0], size[1], { fit: "cover" }).png().toBuffer();
const at = async (n, fx, fy, w, h) => { const m = await sharp(C(n)).metadata(); return { left: Math.round(fx * (m.width - w)), top: Math.round(fy * (m.height - h)), width: w, height: h }; };
const letter = (t, x, y) => `<text x="${x}" y="${y}" font-family="Arial" font-weight="700" font-size="44" fill="#000">${t}</text>`;
const compose = async (file, W, H, parts, svg) => sharp({ create: { width: W, height: H, channels: 3, background: "#fff" } }).composite([...parts, { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svg}</svg>`), left: 0, top: 0 }]).jpeg({ quality: 90 }).toFile("public/demo/" + file);
const grid = async (file, cols, pw, ph, list) => {
  const L = 50, T = 60, gx = 40, gy = 70, parts = [], rows = Math.ceil(list.length / cols); let svg = "";
  for (const [i, p] of list.entries()) { const x = L + (i % cols) * (pw + gx), y = T + Math.floor(i / cols) * (ph + gy); parts.push({ input: await cut(...p.slice(0, 5), [pw, ph], p[5]), left: x, top: y }); svg += letter("ABCDEFGH"[i], x, y - 12); }
  await compose(file, L * 2 + cols * pw + (cols - 1) * gx, T + rows * ph + (rows - 1) * gy + 40, parts, svg);
};
// 1: D is A mirrored, turned and recoloured
await grid("liver.jpg", 3, 480, 480, [[4, 0.05, 0.95, 620, 620], [7, 0.1, 0.2, 560, 560], [6, 0.15, 0.6, 800, 800], [4, 0.05, 0.95, 620, 620, (s) => s.flop().rotate(90).linear(0.92, 18).modulate({ saturation: 1.12 })], [7, 0.95, 0.9, 560, 560], [4, 0.97, 0.05, 620, 620]]);
// 2: B and F are overlapping views of one field
await grid("cells.jpg", 3, 480, 400, [[1, 0, 0.1, 840, 700], [2, 0.1, 0.1, 720, 600], [0, 0.6, 0.5, 900, 750], [2, 0.95, 0.95, 720, 600], [1, 1, 0.9, 840, 700], [2, 0.36, 0.24, 720, 600]]);
// 3: drawn blots. Both use one loading control, as many real papers rightly do.
const R = rng(41), bw = 620, bh = 92;
const blot = async (amps, seed) => {
  const r = rng(seed), d = Buffer.alloc(bw * bh), lane = bw / amps.length, b = amps.map((a, i) => ({ a: a * (0.9 + 0.2 * r()), x: lane * (i + 0.5) + (r() - 0.5) * 8, y: bh * 0.5 + (r() - 0.5) * 8, w: lane * (0.3 + 0.06 * r()), h: 9 + 4 * r(), k: (r() - 0.5) * 0.16, s: (r() - 0.5) * 8, ph: r() * 6 }));
  const n = Array.from({ length: 24 * 8 }, () => r() - 0.5);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const gx = (x / bw) * 23, gy = (y / bh) * 7, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, q = (a, c) => n[Math.min(7, c) * 24 + Math.min(23, a)], cloud = (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v;
    let k = 30 + cloud * 16 + (r() - 0.5) * 9;
    for (const o of b) { const dx = (x - o.x) / o.w, dy = (y - o.y - o.k * 30 * dx * dx - o.s * dx * 0.3 - Math.sin(dx * 3 + o.ph) * 1.4) / o.h; k += o.a * 190 / (1 + Math.exp((Math.abs(dx) - 1) * 9)) * Math.exp(-dy * dy * (1.1 + 0.3 * Math.sin(dx * 5 + o.ph))); }
    d[y * bw + x] = Math.max(8, Math.min(250, 235 - k));
  }
  return sharp(d, { raw: { width: bw, height: bh, channels: 1 } }).blur(1.1).png().toBuffer();
};
const load = await blot([0.95, 1, 0.9, 1, 0.97, 0.92], 5), rows = [["p-ERK", [0.1, 0.5, 0.9, 0.15, 0.3, 0.45], 11], ["ERK", [0.8, 0.85, 0.75, 0.9, 0.8, 0.7], 12], ["actin", null], ["p-AKT", [0.9, 0.6, 0.2, 0.85, 0.4, 0.1], 13], ["AKT", [0.6, 0.7, 0.7, 0.6, 0.75, 0.65], 14], ["actin", null]];
const parts = []; let svg = "";
for (const [i, [n, a, s]] of rows.entries()) { const right = i > 2, x = 190 + (right ? 900 : 0), y = 90 + (i % 3) * 150; parts.push({ input: a ? await blot(a, s) : load, left: x, top: y }); svg += `<text x="${x - 20}" y="${y + 58}" text-anchor="end" font-family="Arial" font-size="34">${n}</text>`; if (i % 3 === 0) svg += letter(right ? "B" : "A", x - 150, 60); }
await compose("blots.jpg", 1790, 560, parts, svg); void R;
const cc = "A made-up figure, from no paper. We planted the repeat. Pictures cropped and recoloured by us: ";
fs.writeFileSync("public/demo/demo.json", JSON.stringify([
  { file: "liver.jpg", name: "Figure 1 (made up)", credit: cc + "Mikael Häggström, CC0, Wikimedia Commons." },
  { file: "cells.jpg", name: "Figure 2 (made up)", credit: cc + "Howard Vindin, CC BY 4.0; National Institutes of Health, public domain; Wikimedia Commons." },
  { file: "blots.jpg", name: "Figure 3 (made up)", credit: "Blots drawn by computer, not real results. Both share one loading control." },
], null, 1));
