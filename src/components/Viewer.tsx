"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate } from "motion/react";
import Counter from "./vendor/Counter";
import { FluidTabs } from "./vendor/FluidTabs";
import { Crop } from "./Crop";
import { agree, facts, suggest, WORD, type Choice, type Fig, type Pair } from "@/lib/job";

const KEYS: Choice[] = ["fix", "purpose", "different"];

export function Viewer({ p, figs, at, of, close, step, decide, note }: { p: Pair; figs: Fig[]; at: number; of: number; close: () => void; step: (d: number) => void; decide: (c: Choice | undefined) => void; note: (n: string) => void }) {
  const dlg = useRef<HTMLDialogElement>(null), stage = useRef<HTMLDivElement>(null), [k, setK] = useState(0), [diff, setDiff] = useState(false), [size, setSize] = useState({ w: 600, h: 400 }), touched = useRef(false), anim = useRef<{ stop: () => void } | null>(null), [was, setWas] = useState(p.key);
  if (was !== p.key) { setWas(p.key); setK(0); setDiff(false); }
  useEffect(() => { const d = dlg.current!; if (!d.open) d.showModal(); }, []);
  useLayoutEffect(() => { const el = stage.current!, o = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight })); o.observe(el); return () => o.disconnect(); }, []);
  // opening a pair plays the fit once: side by side, then one over the other
  useEffect(() => {
    touched.current = false; if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const a = animate(0, 1, { delay: 0.9, duration: 1.5, ease: [0.5, 0, 0.15, 1], onUpdate: (v) => { if (touched.current) a.stop(); else setK(v); } }); return () => { a.stop(); anim.current?.stop(); };
  }, [p.key]);

  const A = p.ba, B = p.bb, [a, b, c, d, e, f] = p.m.t, det = a * e - b * d, mirror = det < 0;
  const I = [e / det, -b / det, -d / det, a / det], l0 = mirror ? -I[0] : I[0], th = Math.atan2(I[2], l0), s = Math.sqrt(Math.abs(1 / det)); // B -> A, y down
  const ax = I[0] * (B.w / 2 - c) + I[1] * (B.h / 2 - f), ay = I[2] * (B.w / 2 - c) + I[3] * (B.h / 2 - f); // B's centre in A
  const tall = size.w < 560, gap = 20, fitW = tall ? size.w - 24 : (size.w - gap - 24) / 2, fitH = tall ? (size.h - gap - 24) / 2 : size.h - 24;
  const sc = Math.min(fitW / Math.max(A.w, B.w), fitH / Math.max(A.h, B.h), 4), one = Math.min((size.w - 24) / A.w, (size.h - 24) / A.h, 4) * 0.82;
  const mix = (u: number, v: number) => u + (v - u) * k, z = mix(sc, one);
  const A0 = tall ? { x: size.w / 2, y: size.h / 2 - gap / 2 - (A.h * sc) / 2 } : { x: size.w / 2 - gap / 2 - (A.w * sc) / 2, y: size.h / 2 }, B0 = tall ? { x: size.w / 2, y: size.h / 2 + gap / 2 + (B.h * sc) / 2 } : { x: size.w / 2 + gap / 2 + (B.w * sc) / 2, y: size.h / 2 };
  const Ax = mix(A0.x, size.w / 2), Ay = mix(A0.y, size.h / 2), Bx = mix(B0.x, size.w / 2 + (ax - A.w / 2) * one), By = mix(B0.y, size.h / 2 + (ay - A.h / 2) * one);
  // B's own turn, flip and size, easing into the exact fit (which may be stretched a little)
  const U = (v: number) => { const x = mirror ? Math.cos(Math.PI * v) : 1, w = sc + (one * s - sc) * v, C = Math.cos(th * v) * w, S = Math.sin(th * v) * w; return [x * C, S, -x * S, C]; }, u0 = U(k), u1 = U(1), M = [I[0], I[2], I[1], I[3]].map((v, i) => u0[i] + k * k * (v * one - u1[i]));
  const g = agree(p.m), done = k > 0.985;
  const nameA = `Figure ${p.fa + 1}, panel ${p.na}`, nameB = `Figure ${p.fb + 1}, panel ${p.nb}`;
  const fly = (to: number) => { touched.current = true; if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setK(to); anim.current?.stop(); anim.current = animate(k, to, { duration: 0.8, ease: [0.5, 0, 0.15, 1], onUpdate: setK }); };
  const pick = (ch: Choice) => { const same = p.choice === ch; decide(same ? undefined : ch); if (!same && ch === "purpose" && !p.note) note(suggest(p)); };

  return (
    <dialog ref={dlg} aria-label={`${nameA} and ${nameB}`} onClose={close} onKeyDown={(ev) => { if (ev.target instanceof HTMLTextAreaElement || (ev.target instanceof HTMLInputElement && ev.target.type === "range") || ev.metaKey || ev.ctrlKey || ev.altKey) return; if (ev.key === "ArrowRight") step(1); if (ev.key === "ArrowLeft") step(-1); const n = "123".indexOf(ev.key); if (n >= 0 && ev.key.length === 1) pick(KEYS[n]); }} className="m-0 h-svh max-h-none w-screen max-w-none bg-slide p-0 text-ink backdrop:bg-ink/60">
      <div className="flex h-full flex-col gap-3 overflow-y-auto p-3 sm:p-5 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        <div className="flex min-h-[58svh] flex-col lg:min-h-0">
          <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden rounded-[2rem] bg-eosin transition-colors duration-500" style={diff && done ? { background: "#000" } : undefined}>
            <Crop fig={figs[p.fa]} box={A} label={nameA} className="absolute left-0 top-0 origin-center rounded-[3px]" style={{ transform: `translate(${Ax - A.w / 2}px, ${Ay - A.h / 2}px) scale(${z})` }} />
            <Crop fig={figs[p.fb]} box={B} label={nameB} className="absolute left-0 top-0 origin-center rounded-[3px]" style={{ transform: `translate(${Bx - B.w / 2}px, ${By - B.h / 2}px) matrix(${M.join(", ")}, 0, 0)`, opacity: diff && done ? 1 : 1 - 0.5 * Math.max(0, (k - 0.7) / 0.3), mixBlendMode: diff && done ? "difference" : undefined }} />
            <div className="pointer-events-none absolute rounded-md border-[3px] border-match transition-opacity duration-300" style={{ left: Ax + (p.m.areaA.x - A.w / 2) * z, top: Ay + (p.m.areaA.y - A.h / 2) * z, width: p.m.areaA.w * z, height: p.m.areaA.h * z, opacity: k < 0.15 || done ? 1 : 0 }} />
            <p className="absolute left-4 top-4 rounded-full bg-paper px-3 py-1 text-sm font-semibold">{nameA}</p><p className="absolute bottom-4 right-4 rounded-full bg-paper px-3 py-1 text-sm font-semibold">{nameB}</p>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <FluidTabs label="View" value={k < 0.5 ? "side" : diff ? "diff" : "top"} onChange={(v) => { setDiff(v === "diff"); fly(v === "side" ? 0 : 1); }} tabs={[{ id: "side", label: "Side by side" }, { id: "top", label: "On top" }, { id: "diff", label: "Difference" }]} />
            <input type="range" min={0} max={1} step={0.005} value={k} aria-label="Lay one over the other" onPointerDown={() => { touched.current = true; }} onChange={(ev) => { touched.current = true; setK(+ev.target.value); }} className="h-11 min-w-28 flex-1 accent-[var(--color-ink)]" />
          </div>
          {diff && <p className="mt-1 text-sm text-muted">Black means identical.</p>}
        </div>

        <div className="flex min-h-0 flex-col gap-4 lg:overflow-y-auto lg:pl-3">
          <div className="flex items-center justify-between"><div className="flex gap-1"><button className="btn soft !px-4" aria-disabled={at <= 1} onClick={() => step(-1)} aria-label="Previous pair">‹</button><button className="btn soft !px-4" aria-disabled={at >= of} onClick={() => step(1)} aria-label="Next pair">›</button><span className="self-center px-2 font-semibold tabular-nums">{at} of {of}</span></div><button className="btn" autoFocus onClick={() => dlg.current?.close()}>Done</button></div>
          <div><h2 className="text-[2.6rem]">{p.m.verdict === "expected" ? "Probably fine" : "These look alike"}</h2><p className="mt-2 text-lg font-medium first-letter:uppercase">{p.m.reason === "channel" ? "One field in two colours, by the look of it." : p.m.reason === "zoom" ? "A close-up of the other, by the look of it." : `${facts(p.m).join(", ")}.`}</p>
            <p className="mt-4 flex items-baseline gap-2"><span className="display text-6xl"><Counter value={k > 0.5 ? g.ok : 0} fontSize="1em" fontWeight={800} intro={false} /></span>of {g.of} patches agree</p></div>
          <fieldset className="grid gap-2"><legend className="mb-2 font-semibold">What is it?</legend>
            {KEYS.map((ch, i) => <button key={ch} aria-pressed={p.choice === ch} onClick={() => pick(ch)} className={`flex min-h-14 items-center justify-between rounded-2xl px-5 text-left text-lg font-semibold transition-[transform,background] active:scale-[0.98] ${p.choice === ch ? "bg-ink text-white" : "bg-paper hover:bg-blush"}`}>{WORD[ch]}<kbd className="font-sans text-sm opacity-70 max-lg:hidden">{i + 1}</kbd></button>)}
          </fieldset>
          {p.choice && <label className="block"><span className="font-semibold">{p.choice === "purpose" ? "Say so in the legend" : "Note"}</span><textarea value={p.note ?? ""} maxLength={2000} onChange={(ev) => note(ev.target.value)} rows={3} className="mt-1 w-full rounded-2xl bg-paper p-4" />{p.choice === "purpose" && <span className="text-sm text-muted">A suggestion. Change it to what really happened.</span>}</label>}
          <div className="mt-auto grid grid-cols-2 gap-2">{([[p.fa, p.a], [p.fb, p.b]] as const).map(([i, box], n) => <figure key={n} className="min-w-0"><svg viewBox={`0 0 ${figs[i].img.w} ${figs[i].img.h}`} className="max-h-40 w-full rounded-xl bg-paper" aria-hidden><image href={figs[i].url} width={figs[i].img.w} height={figs[i].img.h} /><rect x={box.x} y={box.y} width={box.w} height={box.h} fill="none" stroke="var(--color-match)" strokeWidth={figs[i].img.w / 60} /></svg><figcaption className="mt-1 truncate text-xs text-muted">{figs[i].name}</figcaption></figure>)}</div>
        </div>
      </div>
    </dialog>
  );
}
