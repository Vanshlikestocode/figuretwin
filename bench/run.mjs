// node bench/run.mjs <papers|papers-hires> <train|test>: plants and scores; writes bench/data/<set>-<split>.json
import sharp from "sharp"; import fs from "fs";
import { splitFigure } from "../src/engine/split.ts";
import { prepPanel, bestAlignment, group, describeMatch } from "../src/engine/match.ts";
import { plant, KINDS, rng, toRaw } from "./plant.mjs";
const [, , set, split, limit, shard] = process.argv;
const SHARDS = 4;
const dir = /hires/.test(set) ? "bench/data/hires/" : "bench/data/figs/";
const OUT = `bench/data/out/${set}-${split}`; fs.mkdirSync(OUT, { recursive: true });
const papers = JSON.parse(fs.readFileSync(`bench/data/${set}.json`)).filter((p) => p.split === split).slice(0, +(limit ?? 999));
const LONG = 2000; // same cap as the app
const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const abs = (box, area) => ({ x: box.x + area.x, y: box.y + area.y, w: area.w, h: area.h });
const touches = (p, b) => inter(p, b) > 0.15 * Math.min(p.w * p.h, b.w * b.h);
const onto = (m, b) => inter(m, b) > 0.4 * Math.min(m.w * m.h, b.w * b.h);
const row = (P, Q, r) => { const m = describeMatch(P, Q, r.c, 0, r.feats); return { g: group(P, Q), f: r.feats.map((v) => +v.toFixed(4)), v: m.reason ?? "check", a: abs(P.box, m.areaA), b: abs(Q.box, m.areaB) }; };

if (shard === undefined) {
  const { fork } = await import("node:child_process");
  await Promise.all(Array.from({ length: SHARDS }, (_, k) => new Promise((ok, no) => fork(process.argv[1], [set, split, String(limit ?? 999), String(k)]).on("exit", (c) => (c ? no(new Error("shard " + k)) : ok())))));
  const parts = papers.map((_, i) => `${OUT}/${i}.json`).filter((f) => fs.existsSync(f)).map((f) => JSON.parse(fs.readFileSync(f)));
  const sum = (k) => parts.reduce((s, p) => s + p[k], 0);
  const all = { papers: parts.length, figures: sum("figures"), panels: sum("panels"), pairs: sum("pairs"), plants: parts.flatMap((p) => p.plants), clean: parts.flatMap((p) => p.clean) };
  fs.writeFileSync(`bench/data/${set}-${split}.json`, JSON.stringify(all));
  console.log({ ...all, plants: all.plants.length, clean: all.clean.length });
  process.exit();
}
for (const [pi, p] of papers.entries()) {
  if (pi % SHARDS !== +shard || fs.existsSync(`${OUT}/${pi}.json`)) continue; // finished papers are kept: delete OUT to start over
  const t0 = Date.now(), plants = [], clean = []; let figures = 0, panels = 0, pairs = 0;
  const figs = [];
  for (const file of p.files) {
    const src = await sharp(dir + file).flatten({ background: "#fff" }).resize(LONG, LONG, { fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 0 }).toBuffer();
    const im = await toRaw(sharp(await sharp(src).jpeg({ quality: 88 }).toBuffer()));
    if (im.w < 250 || im.h < 120) continue; // thumbnails and inline formulas
    figs.push({ file, src, im, boxes: splitFigure(im) });
  }
  // 1. the untouched paper: every pair of panels in it
  const all = figs.flatMap((f, fi) => f.boxes.map((b) => ({ fi, P: prepPanel(f.im, b, fi) })));
  figures += figs.length; panels += all.length;
  // RECHECK=<old result>: after a change to scoring only, look again at the pairs that came close last time
  const old = process.env.RECHECK && new Set(JSON.parse(fs.readFileSync(`${process.env.RECHECK}/${pi}.json`)).clean.filter((x) => x.f[0] > 0.6 && x.f[1] > 0.6).map((x) => { if (x.i !== undefined) return x.i + "-" + x.j; const at = (file, r) => { let k = -1; all.forEach((o, n) => { const q = o.P.box, X = r.x + r.w / 2, Y = r.y + r.h / 2; if (figs[o.fi].file === file && X >= q.x && X <= q.x + q.w && Y >= q.y && Y <= q.y + q.h && (k < 0 || q.w * q.h < all[k].P.box.w * all[k].P.box.h)) k = n; }); return k; }; const u = at(x.fa, x.a), v = at(x.fb, x.b); return Math.min(u, v) + "-" + Math.max(u, v); }));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    pairs++; if (old && !old.has(i + "-" + j)) continue; const r = bestAlignment(all[i].P, all[j].P);
    if (r && r.feats[2] > 0.3) clean.push({ paper: pi, i, j, fa: figs[all[i].fi].file, fb: figs[all[j].fi].file, ...row(all[i].P, all[j].P, r) });
  }
  const t1 = Date.now();
  // 2. planted copies
  for (const [k, kind] of KINDS.entries()) for (let rep = 0; rep < 2; rep++) {
    const R = rng(1000003 * (pi + 1) + 101 * k + rep + (split === "test" ? 77777 : 0));
    const t = await plant(kind, figs, R).catch(() => null); if (!t) continue;
    const pa = splitFigure(t.imA).filter((b) => touches(b, t.boxA)).map((b) => prepPanel(t.imA, b));
    const pb = splitFigure(t.imB).filter((b) => touches(b, t.boxB)).map((b) => prepPanel(t.imB, b, t.same ? 0 : 1));
    const hits = [];
    for (const P of pa) for (const Q of pb) {
      if (t.same && P.box.x === Q.box.x && P.box.y === Q.box.y) continue;
      const r = bestAlignment(P, Q); if (!r) continue;
      const x = row(P, Q, r); if (onto(x.a, t.boxA) && onto(x.b, t.boxB)) hits.push({ g: x.g, f: x.f, v: x.v });
    }
    if (process.env.DUMP && !hits.some((x) => x.f[1] > 0.8 && x.f[2] > 0.8)) { fs.mkdirSync("bench/data/miss", { recursive: true }); const cut = (im, b) => sharp(im.d, { raw: { width: im.w, height: im.h, channels: 4 } }).extract({ left: b.x, top: b.y, width: b.w, height: b.h }).resize(300, 300, { fit: "inside" }).png().toBuffer(); await sharp({ create: { width: 610, height: 300, channels: 3, background: "#cfc" } }).composite([{ input: await cut(t.imA, t.boxA), left: 0, top: 0 }, { input: await cut(t.imB, t.boxB), left: 310, top: 0 }]).jpeg().toFile(`bench/data/miss/${pi}-${kind}-${rep}-${t.panel}-${Math.round(Math.sqrt(t.boxB.w * t.boxB.h))}.jpg`); }
    plants.push({ paper: pi, kind, panel: t.panel, same: t.same, size: Math.round(Math.sqrt(t.boxB.w * t.boxB.h)), hits, files: t.files, boxA: t.boxA, boxB: t.boxB, pa: pa.length, pb: pb.length });
  }
  fs.writeFileSync(`${OUT}/${pi}.json`, JSON.stringify({ figures, panels, pairs, plants, clean }));
  console.log(pi, "figs", figures, "panels", panels, "plants", plants.length, "clean s", Math.round((t1 - t0) / 1000), "plants s", Math.round((Date.now() - t1) / 1000));
}
