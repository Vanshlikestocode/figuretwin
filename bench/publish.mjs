// node bench/publish.mjs: the held-out test papers, scored once with the shipped model, stripped of anything that names a paper.
import fs from "fs";
import { MODEL } from "../src/engine/model.ts"; import { scoreOf } from "../src/engine/match.ts"; import { KINDS } from "./plant.mjs"; import { items, byPaper } from "./items.mjs";
const D = JSON.parse(fs.readFileSync("bench/data/papers-hires-test.json")), G = ["photo", "gray", "plot"];
const ok = (x) => x.v === "check" && x.f[2] > 0.3 && scoreOf(x.f, MODEL[x.g]) >= MODEL[x.g].cut;
const bad = D.clean.filter(ok), seen = byPaper(bad).map((l) => ({ l, ...items(l) })), alarms = seen.reduce((t, x) => t + x.alerts, 0);
// strict: a copy of a panel that already sits in a crowd of look-alikes would be lost in it, so it counts as missed
const lost = (p) => { const s = seen.find((x) => x.l[0].paper === p.paper); return s ? s.l.some((x) => [[x.fa, x.a, x.i], [x.fb, x.b, x.j]].some(([f, r, n]) => s.crowd.has(n) && ((f === p.files[0] && over(r, p.boxA)) || (f === p.files[1] && over(r, p.boxB))))) : false; };
const over = (a, b) => a.x + a.w / 2 > b.x && a.x + a.w / 2 < b.x + b.w && a.y + a.h / 2 > b.y && a.y + a.h / 2 < b.y + b.h;
const got = new Map(D.plants.map((p) => [p, +(p.hits.some(ok) && !lost(p))]));
const plants = D.plants.map((p) => [KINDS.indexOf(p.kind), G.indexOf(p.panel), p.size, got.get(p)]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]), caught = plants.filter((p) => p[3]).length;
// papers, not copies, are the independent unit: resample papers for the range
const by = {}; D.plants.forEach((p) => (by[p.paper] ??= []).push(got.get(p))); const L = Object.values(by); let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
const boots = Array.from({ length: 4000 }, () => { let h = 0, n = 0; for (let i = 0; i < L.length; i++) { const l = L[Math.floor(R() * L.length)]; h += l.reduce((a, b) => a + b, 0); n += l.length; } return h / n; }).sort((a, b) => a - b);
const out = { papers: D.papers, figures: D.figures, pairs: D.pairs, caught, range: [boots[100], boots[3900]].map((v) => +v.toFixed(3)), alarms, quietPapers: D.papers - new Set(bad.map((x) => x.paper)).size, plants };
fs.writeFileSync("src/data/bench.json", JSON.stringify(out)); console.log({ ...out, plants: plants.length, share: caught / plants.length, perFigure: alarms / D.figures, flaggedPairs: bad.length, fine: D.clean.filter((x) => x.v !== 'check').length });
for (const [k, n] of KINDS.entries()) { const l = plants.filter((p) => p[0] === k); console.log(n.padEnd(10), l.length, (l.filter((p) => p[3]).length / l.length).toFixed(3)); }
for (const [k, n] of G.entries()) { const l = plants.filter((p) => p[1] === k); console.log(n, l.length, (l.filter((p) => p[3]).length / l.length).toFixed(3), "alarms/figure", (bad.filter((x) => x.g === n).length / D.figures).toFixed(3)); }
for (const [lo, hi] of [[0, 80], [80, 150], [150, 9999]]) { const l = plants.filter((p) => p[2] >= lo && p[2] < hi); console.log(lo, hi, l.length, (l.filter((p) => p[3]).length / l.length).toFixed(3)); }
