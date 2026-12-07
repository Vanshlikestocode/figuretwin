// private look at the top untouched-paper hits: node bench/crops.mjs <set-split> <from> <n> <out> [filter group]
import sharp from "sharp"; import fs from "fs";
const [,, f, from, n, out, grp, minN] = process.argv;
const r = JSON.parse(fs.readFileSync(`bench/data/${f}.json`)), dir = /hires/.test(f) ? "bench/data/hires/" : "bench/data/figs/";
import { MODEL } from "../src/engine/model.ts"; import { scoreOf } from "../src/engine/match.ts";
const key = (c) => scoreOf(c.f, MODEL[c.g]);
const list = r.clean.filter((c) => (!grp || grp === "all" || c.g === grp) && c.v === "check" && c.f[3] > +(minN ?? 2.4)).sort((a, b) => key(b) - key(a)).slice(+from, +from + +n), c = [];
for (const [i, m] of list.entries()) for (const [k, [file, b]] of [[m.fa, m.a], [m.fb, m.b]].entries()) {
  const src = await sharp(dir + file).flatten({ background: "#fff" }).resize(2000, 2000, { fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 0 }).toBuffer(), q = await sharp(src).metadata();
  const left = Math.max(0, Math.round(b.x)), top = Math.max(0, Math.round(b.y));
  const buf = await sharp(src).extract({ left, top, width: Math.max(1, Math.min(q.width - left, Math.round(b.w))), height: Math.max(1, Math.min(q.height - top, Math.round(b.h))) }).resize(180, 130, { fit: "inside" }).toBuffer();
  c.push({ input: buf, left: (i % 5) * 390 + k * 190, top: Math.floor(i / 5) * 160 + 18 });
  if (!k) c.push({ input: Buffer.from(`<svg width="380" height="16"><text x="2" y="12" font-size="11" font-family="Arial">${i} ${m.fa.slice(-16, -4)} ${m.fb.slice(-8, -4)} ${m.f.map((v) => v.toFixed(2)).join(" ")}</text></svg>`), left: (i % 5) * 390, top: Math.floor(i / 5) * 160 });
}
await sharp({ create: { width: 1950, height: 160 * Math.ceil(list.length / 5), channels: 3, background: "#cfc" } }).composite(c).jpeg().toFile(out);
