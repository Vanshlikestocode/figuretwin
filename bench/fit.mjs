// node bench/fit.mjs [false alarms per figure]: fits src/engine/model.ts on the training papers only.
import fs from "fs"; import { stretch, scoreOf } from "../src/engine/match.ts"; import { items, byPaper } from "./items.mjs";
const target = +(process.argv[2] ?? 0.1), D = JSON.parse(fs.readFileSync("bench/data/papers-hires-train.json"));
const G = ["photo", "gray", "plot"], N = 9, sig = (z) => 1 / (1 + Math.exp(-z));
function logit(pos, neg) { // standardised, ridge, gradient descent; more agreement may never lower the score
  const X = [...pos, ...neg].map(stretch), y = X.map((_, i) => (i < pos.length ? 1 : 0)), c = [0.5 / Math.max(1, neg.length), 0.5 / Math.max(1, pos.length)];
  const mu = Array.from({ length: N }, (_, k) => X.reduce((s, f) => s + f[k], 0) / X.length), sd = mu.map((m, k) => Math.sqrt(X.reduce((s, f) => s + (f[k] - m) ** 2, 0) / X.length) || 1);
  const Z = X.map((f) => f.map((v, k) => (v - mu[k]) / sd[k])); let w = Array(N).fill(0), b = 0;
  for (let it = 0; it < 2500; it++) {
    const g = w.map((v) => 0.003 * v); let gb = 0;
    for (let i = 0; i < Z.length; i++) { const z = Z[i]; let q = b; for (let k = 0; k < N; k++) q += z[k] * w[k]; const e = (sig(q) - y[i]) * c[y[i]]; gb += e; for (let k = 0; k < N; k++) g[k] += e * z[k]; }
    w = w.map((v, k) => (k === 5 || k === 7 ? v - 2 * g[k] : Math.max(0, v - 2 * g[k]))); b -= 2 * gb;
  }
  return { w: w.map((v, k) => v / sd[k]), b: b - w.reduce((s, v, k) => s + (v * mu[k]) / sd[k], 0) };
}
const M = {}, near = D.clean.filter((x) => x.v === "check" && x.f[2] > 0.3);
for (const g of G) {
  const pos = D.plants.flatMap((p) => { const h = p.hits.filter((x) => x.g === g && x.v === "check").sort((a, b) => b.f[2] - a.f[2])[0]; return h && h.f[1] > 0.3 ? [h.f] : []; });
  const each = {}; let neg = near.filter((x) => x.g === g && x.f[1] > 0.5).sort((a, b) => b.f[1] - a.f[1]).filter((x) => (each[x.paper] = (each[x.paper] ?? 0) + 1) <= 60).map((x) => x.f); // the hard ones, shared out among papers
  let m = logit(pos, neg); neg = neg.filter((f) => scoreOf(f, m) < 0.98); m = logit(pos, neg); // a few untouched pairs really are repeats: they count as alarms, but must not teach
  M[g] = { ...m, cut: 0.95 }; console.log(g, "plants", pos.length, "untouched", neg.length);
}
for (const x of near) x.s = scoreOf(x.f, M[x.g]);
for (const p of D.plants) p.best = Object.fromEntries(G.map((g) => [g, Math.max(0, ...p.hits.filter((x) => x.v === "check" && x.g === g && x.f[2] > 0.3).map((x) => scoreOf(x.f, M[x.g])))]));
const papers = byPaper(near.filter((x) => x.s > 0.5));
const tally = (cut) => ({ caught: D.plants.filter((p) => G.some((g) => p.best[g] >= cut[g])).length, alarms: papers.reduce((s, l) => s + items(l.filter((x) => x.s >= cut[x.g])).alerts, 0), pairs: near.filter((x) => x.s >= cut[x.g]).length });
const steps = Array.from({ length: 60 }, (_, i) => 1 - 10 ** (-0.3 - i * 0.06)); let cut = { photo: 0.95, gray: 0.95, plot: 0.95 }, done;
for (let price = 0.2; price < 60; price *= 1.25) {
  for (let r = 0; r < 3; r++) for (const g of G) { let top = -1e9, at = cut[g]; for (const c of steps) { const t = tally({ ...cut, [g]: c }), v = t.caught - price * t.alarms; if (v > top) { top = v; at = c; } } cut[g] = at; }
  done = tally(cut); console.log("price", price.toFixed(2), "caught", (done.caught / D.plants.length).toFixed(3), "alarms/figure", (done.alarms / D.figures).toFixed(3), "pairs/figure", (done.pairs / D.figures).toFixed(3)); if (done.alarms / D.figures <= target) break;
}
const got = (p) => G.some((g) => p.best[g] >= cut[g]), share = (l) => `${l.length} ${(l.filter(got).length / l.length).toFixed(3)}`;
for (const k of [...new Set(D.plants.map((p) => p.kind))]) console.log(k.padEnd(10), share(D.plants.filter((p) => p.kind === k)));
for (const g of G) console.log(g, share(D.plants.filter((p) => p.panel === g)), "pairs", near.filter((x) => x.g === g && x.s >= cut[g]).length);
for (const [lo, hi] of [[0, 80], [80, 150], [150, 9999]]) console.log(lo, share(D.plants.filter((p) => p.size >= lo && p.size < hi)));
const r = (v) => +v.toFixed(3);
fs.writeFileSync("src/engine/model.ts", `// Fitted by bench/fit.mjs on the training papers only. Features: see bestAlignment() in match.ts.
export interface Logit { w: number[]; b: number; cut: number }
export const MODEL: Record<"photo" | "gray" | "plot", Logit> = {
${G.map((g) => `  ${g}: { w: [${M[g].w.map(r).join(", ")}], b: ${r(M[g].b)}, cut: ${cut[g].toFixed(5)} },`).join("\n")}
};
`);
