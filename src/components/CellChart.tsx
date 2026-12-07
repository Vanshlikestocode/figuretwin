"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Counter from "./vendor/Counter";
import { FluidTabs } from "./vendor/FluidTabs";
import data from "@/data/bench.json";

const KINDS = ["Straight copy", "Turned", "Flipped", "Tilted", "Resized", "Recoloured", "Part shared", "Several at once"], WHAT = ["microscope picture", "blot", "graph"];
const CELLS = data.plants as number[][]; // kind, panel, size in pixels, caught
const BIG = 400;
interface Cell { x: number; y: number; r: number; tx: number; ty: number; tr: number; px: number; py: number; wob: number }

/** Every planted copy in the test is one cell: stained if FigureTwin caught it, an empty ring if it didn't. */
export function CellChart() {
  const canvas = useRef<HTMLCanvasElement>(null), [kind, setKind] = useState<number | null>(null), [min, setMin] = useState(0), [tip, setTip] = useState<{ i: number; x: number; y: number } | null>(null), [seen, setSeen] = useState(false), wake = useRef<() => void>(() => {});
  const on = useMemo(() => CELLS.map((c) => (kind === null || c[0] === kind) && c[2] >= min), [kind, min]);
  const shown = on.filter(Boolean).length, caught = CELLS.filter((c, i) => on[i] && c[3]).length, pct = shown ? (caught / shown) * 100 : 0;
  const state = useRef({ on, cells: [] as Cell[], hover: -1 });

  useEffect(() => { state.current.on = on; wake.current(); }, [on]);
  useEffect(() => {
    const c = canvas.current!, g = c.getContext("2d")!, S = state.current, css = getComputedStyle(document.documentElement), col = (n: string) => css.getPropertyValue(n).trim(), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const eosin = col("--color-eosin"), haem = col("--color-haem"), ink = col("--color-ink"), white = col("--color-paper"); let raf = 0, W = 0, H = 0, vis = false, stir = 0;
    S.cells = CELLS.map((_, i) => ({ x: 0, y: 0, r: 0, tx: 0, ty: 0, tr: 0, px: 0, py: 0, wob: (i * 2.399) % 6.28 }));
    // two dishes: caught on the left, missed on the right (stacked on a phone), cells packed like seeds
    const place = () => {
      const yes: number[] = [], no: number[] = []; CELLS.forEach((k, i) => S.on[i] && (k[3] ? yes : no).push(i));
      const n = yes.length + no.length || 1, wide = W > 640, room = (wide ? W * H * 0.42 : W * H * 0.4) / n, u = Math.min(wide ? 34 : 24, Math.sqrt(room / Math.PI)), gap = u * 1.02, rad = (k: number) => gap * 1.08 * Math.sqrt(k + 0.5);
      const R1 = rad(yes.length), R2 = Math.max(rad(no.length), 10), scale = wide ? Math.min(1, (W - 60) / (2 * (R1 + R2)), (H - 20) / (2 * R1)) : Math.min(1, (W - 8) / (2 * R1), (H - 40) / (2 * (R1 + R2)));
      const total = 2 * (R1 + R2) * scale + 40, o = wide ? (W - total) / 2 : (H - total) / 2, c1 = o + R1 * scale, c2 = o + 2 * R1 * scale + 40 + R2 * scale;
      const put = (list: number[], cx: number, cy: number) => list.forEach((i, k) => { const a = k * 2.39996, d = gap * 1.08 * Math.sqrt(k) * scale, q = S.cells[i]; q.tx = cx + Math.cos(a) * d; q.ty = cy + Math.sin(a) * d; q.tr = u * 0.92 * scale * (0.86 + 0.14 * Math.sin(i * 5.1)); });
      put(yes, wide ? c1 : W / 2, wide ? H / 2 : c1); put(no, wide ? c2 : W / 2, wide ? H / 2 : c2);
      CELLS.forEach((_, i) => { if (!S.on[i]) S.cells[i].tr = 0; });
    };
    const draw = (t: number) => {
      raf = 0; g.clearRect(0, 0, W, H); let moving = false;
      S.cells.forEach((q, i) => {
        const e = calm ? 1 : 0.085 + 0.05 * ((i * 7) % 5) / 5; q.x += (q.tx - q.x) * e; q.y += (q.ty - q.y) * e; q.r += (q.tr - q.r) * e; q.px *= 0.9; q.py *= 0.9;
        if (Math.abs(q.tx - q.x) + Math.abs(q.ty - q.y) + Math.abs(q.tr - q.r) > 0.2) moving = true; if (q.r < 0.4) return;
        const w = calm ? 0 : Math.sin(t / 900 + q.wob), x = q.x + q.px + w * 0.9, y = q.y + q.py + (calm ? 0 : Math.cos(t / 1100 + q.wob) * 0.9), r = q.r * (S.hover === i ? 1.5 : 1), a = q.wob, sq = 0.9 + 0.1 * w;
        g.beginPath(); g.ellipse(x, y, r, r * sq, a, 0, 7);
        if (CELLS[i][3]) { g.fillStyle = eosin; g.fill(); g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.18, y + Math.sin(a) * r * 0.18, r * 0.5, r * 0.42, a, 0, 7); g.fillStyle = haem; g.fill(); }
        else { g.fillStyle = white; g.fill(); g.lineWidth = Math.max(1.5, r * 0.16); g.strokeStyle = ink; g.stroke(); }
      });
      stir = Math.max(0, stir - 1);
      if (vis && !document.hidden && (!calm || moving || stir)) raf = requestAnimationFrame(draw);
    };
    const go = () => { if (!raf && vis) raf = requestAnimationFrame(draw); };
    const size = () => { const k = Math.min(2, devicePixelRatio), b = c.getBoundingClientRect(); W = b.width; H = b.height; c.width = W * k; c.height = H * k; g.setTransform(k, 0, 0, k, 0, 0); place(); go(); };
    const move = (e: PointerEvent) => {
      const b = c.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let best = -1, bd = 1e9;
      S.cells.forEach((q, i) => { const dx = q.x - x, dy = q.y - y, d = Math.hypot(dx, dy); if (q.r > 1 && d < bd && d < q.r + 6) { bd = d; best = i; } if (!calm && d < 70 && d > 1) { q.px += (dx / d) * (1 - d / 70) * 2.2; q.py += (dy / d) * (1 - d / 70) * 2.2; } });
      if (best !== S.hover) { S.hover = best; setTip(best < 0 ? null : { i: best, x: S.cells[best].x, y: S.cells[best].y }); } stir = 40; go();
    };
    const leave = () => { S.hover = -1; setTip(null); go(); };
    wake.current = () => { place(); stir = 60; go(); };
    size(); S.cells.forEach((q) => { q.x = W / 2; q.y = H / 2; });
    const ro = new ResizeObserver(size), io = new IntersectionObserver(([e]) => { vis = e.isIntersecting; if (vis) { setSeen(true); go(); } }, { threshold: 0.15 }); ro.observe(c); io.observe(c);
    c.addEventListener("pointermove", move); c.addEventListener("pointerdown", move); c.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); c.removeEventListener("pointermove", move); c.removeEventListener("pointerdown", move); c.removeEventListener("pointerleave", leave); };
  }, []);

  const per = data.figures / Math.max(1, data.alarms), tc = tip && CELLS[tip.i];
  return (
    <div>
      <h2 className="max-w-[15ch] text-[clamp(2.8rem,7vw,7rem)]">We hid {CELLS.length} copies. It found <span className="text-eosin-deep"><Counter value={seen ? caught : 0} fontSize="1em" fontWeight={800} /></span>{shown < CELLS.length && <span> of these {shown}</span>}.</h2>
      <div className="mt-8"><FluidTabs label="Kind of copy" value={kind ?? -1} onChange={(k) => setKind(k < 0 ? null : k)} tabs={[{ id: -1, label: "All of them" }, ...KINDS.map((label, id) => ({ id, label }))]} /></div>
      <div className="relative mt-6">
        <canvas ref={canvas} aria-hidden className="block h-[min(120vw,560px)] w-full touch-pan-y sm:h-[min(52vw,620px)]" />
        {tip && tc && <p className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+18px)] whitespace-nowrap rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white" style={{ left: `clamp(110px, ${tip.x}px, calc(100% - 110px))`, top: tip.y }}>{KINDS[tc[0]]} {WHAT[tc[1]]}, {tc[2]} pixels: {tc[3] ? "caught" : "missed"}</p>}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-x-10 gap-y-4">
        <p className="flex items-center gap-5 font-semibold"><span className="flex items-center gap-2"><svg width="22" height="22" aria-hidden><circle cx="11" cy="11" r="10" fill="var(--color-eosin)" /><circle cx="12" cy="11" r="5" fill="var(--color-haem)" /></svg>Caught</span><span className="flex items-center gap-2"><svg width="22" height="22" aria-hidden><circle cx="11" cy="11" r="9" fill="var(--color-paper)" stroke="var(--color-ink)" strokeWidth="2.5" /></svg>Missed</span></p>
        <label className="flex min-w-64 flex-1 items-center gap-4 font-semibold"><span className="w-56 tabular-nums">{min ? `Panels over ${min} pixels` : "Panels of any size"}</span><input type="range" min={0} max={BIG} step={20} value={min} onChange={(e) => setMin(+e.target.value)} className="h-11 flex-1 accent-[var(--color-ink)]" /></label>
        <p className="display text-6xl" aria-live="polite"><Counter value={seen ? pct : 0} decimals={0} suffix="%" fontSize="1em" fontWeight={800} /></p>
      </div>
      <div className="mt-14 grid gap-10 text-lg md:grid-cols-2">
        <p className="max-w-[46ch]"><strong className="display mb-2 block text-3xl">{data.alarms === 0 ? "No false alarms" : per > 1.5 ? `A false alarm every ${per.toFixed(0)} figures`: `${(1 / per).toFixed(1)} false alarms a figure`}</strong>That&apos;s {data.alarms} in {data.figures} figures we hadn&apos;t touched, counting any repeats their authors meant. {data.quietPapers} of {data.papers} papers had none.</p>
        <p className="max-w-[46ch]"><strong className="display mb-2 block text-3xl">How we tested</strong>We pasted copies into open-access figures from {data.papers} papers kept out of its training. Allowing for luck, expect {Math.round(data.range[0] * 100)} to {Math.round(data.range[1] * 100)}% on papers like these. We copied panels it can see, so a panel it doesn&apos;t spot would lower that.</p>
      </div>
      <details className="mt-8"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold underline">See the numbers</summary><table className="mt-3 w-full max-w-xl text-left tabular-nums"><thead><tr><th scope="col" className="py-2">Kind of copy</th><th scope="col">Hidden</th><th scope="col">Caught</th></tr></thead><tbody>{KINDS.map((n, k) => { const l = CELLS.filter((c) => c[0] === k), y = l.filter((c) => c[3]).length; return <tr key={n} className="border-t border-line"><th scope="row" className="py-2 font-medium">{n}</th><td>{l.length}</td><td>{y} ({l.length ? Math.round((y / l.length) * 100) : 0}%)</td></tr>; })}</tbody></table></details>
    </div>
  );
}
