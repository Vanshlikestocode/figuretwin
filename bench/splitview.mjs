import sharp from "sharp"; import fs from "fs"; import { splitFigure } from "../src/engine/split.ts";
const [,, list, from, n, out] = process.argv;
const ps = JSON.parse(fs.readFileSync(`bench/data/${list}.json`)).filter((p) => p.split === "train");
const dir = list === "papers" ? "bench/data/figs/" : "bench/data/hires/";
const fs_ = ps.flatMap((p) => p.files.slice(0, 3)).slice(+from, +from + +n), c = [];
for (let i = 0; i < fs_.length; i++) {
  const { data, info } = await sharp(dir + fs_[i]).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const t = Date.now(), b = splitFigure({ w: info.width, h: info.height, d: data }), ms = Date.now() - t;
  const k = 600 / Math.max(info.width, info.height), sw = 3 / k;
  const svg = `<svg width="${info.width}" height="${info.height}">${b.map((p) => `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="none" stroke="${{ photo: "#f0f", gray: "#f60", plot: "#06f" }[p.kind]}" stroke-width="${sw}"/>`).join("")}</svg>`;
  const full = await sharp(dir + fs_[i]).flatten({ background: "#fff" }).composite([{ input: Buffer.from(svg) }]).png().toBuffer();
  c.push({ input: await sharp(full).resize(600, 600, { fit: "inside" }).toBuffer(), left: (i % 3) * 610, top: Math.floor(i / 3) * 610 }); console.log(i, b.length, ms + "ms");
}
await sharp({ create: { width: 1830, height: 610 * Math.ceil(fs_.length / 3), channels: 3, background: "#888" } }).composite(c).jpeg().toFile(out);
