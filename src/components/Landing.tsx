"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Counter from "./vendor/Counter";
import { CellChart } from "./CellChart";
import { inbox } from "@/lib/inbox";
import { warm } from "@/lib/decode";
import { Engine, type Panel } from "@/lib/engine";
import { cellsOf, poseOf } from "@/scene/pose";
import type { Slide } from "@/scene/slide";

type Phase = "loading" | "play" | "finding" | "found" | "missed" | "flat";
interface Result { turn: number; mirror: boolean; size: number; agree: number; blocks: number; pairs: number; secs: number; byYou: boolean }
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export function Landing() {
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null), slide = useRef<Slide | null>(null), engine = useRef<Engine | null>(null), ready = useRef<Promise<Panel[]> | null>(null), busy = useRef(false), dealt = useRef(0), told = useRef(false), solved = useRef(false), spot = useRef(0);
  const [phase, setPhase] = useState<Phase>("loading"), [say, setSay] = useState(""), [secs, setSecs] = useState(0), [res, setRes] = useState<Result | null>(null), [count, setCount] = useState(0), [held, setHeld] = useState<number | null>(null), [tries, setTries] = useState(0), [s, setS] = useState(0), [over, setOver] = useState(false);
  const router = useRouter(), started = useRef(0);

  const read = useCallback(() => {
    const sl = slide.current!, en = engine.current!, deal = ++dealt.current; told.current = false; solved.current = false; sl.setScroll(0);
    ready.current = Promise.all(sl.tiles.map(async (_, i) => { const img = await sl.pixels(i); return (await en.prep(img, [{ x: 0, y: 0, w: img.w, h: img.h, kind: "photo" }], i))[0]; }));
    ready.current.catch(() => { if (deal === dealt.current) setPhase("flat"); });
    started.current = performance.now(); setSecs(0); setTries(0); setRes(null); setSay(""); setCount(sl.count); setHeld(null); setPhase("play");
  }, []);

  // one pair (the visitor's guess), or all of them
  const check = useCallback(async (guess?: [number, number], quiet = false) => {
    const sl = slide.current, en = engine.current;
    if (!sl || !en || !ready.current || busy.current || sl.solved || (quiet && told.current)) return;
    told.current = quiet; // scrolling asks once per deal
    busy.current = true; if (!guess && !quiet) setPhase("finding");
    try {
      const all = await ready.current, t0 = performance.now(), list = guess ? [all[guess[0]], all[guess[1]]] : all;
      const hits = await en.compare(list, () => {}), hit = hits.find((h) => { const p = guess ? [guess[h.i], guess[h.j]] : [h.i, h.j]; return p.includes(sl.twin.a) && p.includes(sl.twin.b); }), took = (performance.now() - t0) / 1000;
      if (!hit) {
        if (guess && !(guess.includes(sl.twin.a) && guess.includes(sl.twin.b))) { sl.reject(...guess); setTries((n) => n + 1); setSay("Different tissue. Try another pair."); } else setPhase("missed");
        return;
      }
      const [i, j] = guess ? [guess[hit.i], guess[hit.j]] : [hit.i, hit.j], { a } = sl.twin, size = 256;
      // the scene keeps its "a" tile still; if the engine named them the other way round, compare the other way round
      let m = hit.m, A = all[i], B = all[j];
      if (i !== a) { const back = (await en.compare([all[j], all[i]], () => {}))[0]; if (back) { m = back.m; A = all[j]; B = all[i]; } }
      const f = poseOf(m, A, B, size);
      sl.solve(f, cellsOf(m, A, size), !quiet); told.current = true; solved.current = true; sl.setScroll(spot.current);
      const ok = m.blocks.ok.filter((v) => v === 1).length, seen = m.blocks.ok.filter((v) => v >= 0).length;
      setRes({ turn: Math.abs(Math.round(f.rotation)), mirror: f.mirror, size: f.zoom, agree: ok, blocks: seen, pairs: guess ? 1 : (all.length * (all.length - 1)) / 2, secs: took, byYou: !!guess });
      if (!quiet) setPhase("found");
    } catch { setPhase("flat"); } finally { busy.current = false; }
  }, []);

  useEffect(() => {
    warm(); let gone = false; const c = canvas.current!;
    (async () => {
      try {
        const { Slide } = await import("@/scene/slide"); if (gone) return;
        engine.current = new Engine(); const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
        slide.current = new Slide(c, { pair: (a, b) => void check([a, b]), hover: () => {}, held: setHeld }, { reduced, mark: css("--color-match"), ink: css("--color-ink") });
        read();
      } catch { if (!gone) setPhase("flat"); }
    })();
    return () => { gone = true; slide.current?.dispose(); slide.current = null; engine.current?.close(); };
  }, [check, read]);

  useEffect(() => { if (phase !== "play") return; const t = setInterval(() => setSecs(Math.floor((performance.now() - started.current) / 1000)), 500); return () => clearInterval(t); }, [phase]);

  useEffect(() => {
    const on = () => {
      const el = stage.current; if (!el) return;
      const p = Math.max(0, -el.getBoundingClientRect().top) / innerHeight; // screens scrolled into the stage
      const v = p < 1.6 ? p / 1.6 : p < 2 ? 1 : p < 3.4 ? 1 + (p - 2) / 1.4 : 2 + (p - 3.4) / 0.6;
      const n = Math.min(3, v); spot.current = n; setS(n); slide.current?.setScroll(solved.current ? n : 0); // the story is the real result, so it waits for one
      if (n > 0.01) void check(undefined, true);
    };
    on(); addEventListener("scroll", on, { passive: true }); return () => removeEventListener("scroll", on);
  }, [check]);

  useEffect(() => {
    const go = (e: DragEvent) => { e.preventDefault(); if (e.type === "drop") { setOver(false); const f = [...(e.dataTransfer?.files ?? [])]; if (f.length) { inbox.put(f); router.push("/check"); } } else setOver(e.type !== "dragleave" || e.relatedTarget !== null); };
    const k = ["dragover", "dragleave", "drop"] as const; k.forEach((n) => addEventListener(n, go)); return () => k.forEach((n) => removeEventListener(n, go));
  }, [router]);

  const open = (f: FileList | null) => { if (f?.length) { inbox.put([...f]); router.push("/check"); } };
  const again = () => { slide.current?.deal(); read(); };
  const show = (from: number, to: number) => Math.max(0, Math.min(1, (s - from) / 0.12, (to - s) / 0.12));
  const still = phase === "flat" || phase === "missed", heroOn = still ? 1 : Math.max(0, 1 - s / 0.18), foundOn = !res ? 0 : phase === "found" ? Math.max(0, 1 - Math.max(0, s - 1.05) / 0.12) : show(0.35, 1.2), pixOn = res ? show(1.4, 2.25) : 0, night = !res ? 0 : Math.max(0, Math.min(1, (s - 1.05) / 0.4)) * (1 - Math.max(0, Math.min(1, (s - 2.2) / 0.5)));
  const bright = phase === "found" || (res && s > 0.3) ? 1 : 0;

  return (
    <main>
      <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between p-3 sm:p-5">
        <Link href="/" className="display flex h-12 items-center gap-2 rounded-full bg-paper px-4 text-xl text-ink"><Mark />FigureTwin</Link>
        <nav aria-label="Main" className="flex items-center gap-2"><a href="#proof" className="btn soft max-sm:!hidden">How often it misses</a><Link href="/check" className={night > 0.4 ? "btn soft" : "btn"}>Check my figures</Link></nav>
      </header>

      <div ref={stage} className={`relative ${still ? "h-svh" : "h-[500vh]"}`}>
        <div className="sticky top-0 h-svh overflow-hidden transition-colors duration-1000" style={{ background: bright ? "var(--color-slide)" : "var(--color-eosin)" }}>
          <div className="absolute inset-0 bg-ink" style={{ opacity: night }} />
          <picture><source media="(max-width: 719px)" srcSet="/poster-phone.webp" /><img src="/poster.webp" alt="" className="absolute inset-0 h-full w-full object-cover transition-opacity duration-1000" style={{ opacity: phase === "loading" || phase === "flat" ? heroOn : 0 }} /></picture>
          <canvas ref={canvas} aria-hidden className={`absolute inset-0 h-full w-full touch-pan-y transition-opacity duration-500 ${phase === "loading" || phase === "flat" ? "opacity-0" : ""}`} />
          {/* keyboard and screen-reader path through the same game */}
          {phase === "play" && s < 0.2 && <div className="sr" role="group" aria-label="Pictures. Choose two you think are the same.">{Array.from({ length: count }, (_, i) => <button key={i} aria-pressed={held === i} onFocus={() => slide.current?.focus(i)} onBlur={() => slide.current?.focus(null)} onClick={() => slide.current?.pick(i)}>Picture {i + 1}</button>)}</div>}

          {phase !== "found" && (
            <div className="pointer-events-none absolute left-4 right-4 top-[84px] sm:left-[3.2vw] sm:right-auto sm:top-1/2 sm:w-[min(38vw,600px)] sm:-translate-y-1/2" style={{ opacity: heroOn, visibility: heroOn ? "visible" : "hidden" }}>
              <h1 className="text-[clamp(2.5rem,5.4vw,5.6rem)]">Two of these are the same picture.</h1>
              <p className="mt-3 max-w-[34ch] text-[clamp(1.05rem,1.35vw,1.3rem)] font-medium leading-snug">{phase === "flat" ? "One has been turned and flipped. FigureTwin finds that in your own figures." : <>One was turned and flipped. <span className="pointer-coarse:hidden">Drag it onto its twin.</span><span className="hidden pointer-coarse:inline">Tap both.</span></>}</p>
              <div className="pointer-events-auto mt-5 flex flex-wrap items-center gap-3">
                {phase === "flat" ? <Link href="/check?demo=1" className="btn">Try the demo</Link> : phase === "missed" ? <button className="btn" onClick={again}>Missed it. Deal again</button> : <button className="btn" disabled={phase !== "play"} onClick={() => void check()}>{phase === "finding" ? "Comparing every pair..." : "Find it for me"}</button>}
                <span className="font-semibold tabular-nums"><span role="status">{held !== null ? "Now its twin" : say}</span>{held === null && !say && tries === 0 && secs > 3 && `${secs} seconds and counting`}</span>
              </div>
            </div>
          )}

          <div className="pointer-events-none absolute left-4 right-4 top-[84px] sm:left-[4vw] sm:right-auto sm:top-1/2 sm:w-[min(36vw,560px)] sm:-translate-y-1/2" style={{ opacity: foundOn, visibility: foundOn ? "visible" : "hidden" }}>
            <h2 className="text-[clamp(2.4rem,4.8vw,5rem)]">{phase === "found" && res?.byYou ? "You found it." : "There it is."}</h2>
            {res && <>
              <dl className="mt-4 flex gap-6 sm:mt-6 sm:gap-9">
                <div><dt className="text-sm font-semibold text-muted">Turned</dt><dd className="display text-[clamp(1.8rem,3vw,3rem)]"><Counter value={foundOn > 0.3 ? res.turn : 0} suffix="°" fontSize="1em" fontWeight={800} /></dd></div>
                <div><dt className="text-sm font-semibold text-muted">Mirrored</dt><dd className="display text-[clamp(1.8rem,3vw,3rem)]">{res.mirror ? "Yes" : "No"}</dd></div>
                <div><dt className="text-sm font-semibold text-muted">Resized</dt><dd className="display text-[clamp(1.8rem,3vw,3rem)]"><Counter value={foundOn > 0.3 ? res.size : 1} decimals={2} suffix="×" fontSize="1em" fontWeight={800} /></dd></div>
              </dl>
              <p className="mt-4 max-w-[38ch] font-medium">{res.byYou ? `${tries ? `After ${tries} wrong ${tries === 1 ? "pair" : "pairs"}. ` : ""}Your paper has more pictures than this.` : `FigureTwin compared ${res.pairs} pairs in ${res.secs < 0.1 ? "under 0.1" : res.secs.toFixed(1)} seconds, on your device.`}</p>
              <div className="pointer-events-auto mt-5 flex flex-wrap gap-3"><Link href="/check" className="btn">Now check my figures</Link>{phase === "found" && <button className="btn soft" onClick={again}>Play again</button>}</div>
            </>}
          </div>

          <div className="pointer-events-none absolute left-4 right-4 top-[84px] text-white sm:left-[4vw] sm:right-auto sm:top-1/2 sm:w-[min(34vw,520px)] sm:-translate-y-1/2" style={{ opacity: pixOn, visibility: pixOn ? "visible" : "hidden" }}>
            <h2 className="text-[clamp(2.4rem,4.8vw,5rem)]">It lays one over the other.</h2>
            {res && <p className="mt-5 text-lg font-medium"><span className="display mr-2 inline-block text-[clamp(2.6rem,4.4vw,4.4rem)] text-match"><Counter value={pixOn > 0.3 ? res.agree : 0} fontSize="1em" fontWeight={800} /></span>of {res.blocks} patches agree.</p>}
            <p className="mt-2 max-w-[34ch] text-lg text-blush">Lookalikes stop agreeing up close. Copies don&apos;t.</p>
          </div>
          <p className="pointer-events-none absolute bottom-3 right-4 rounded-full bg-paper/90 px-3 py-1 text-xs font-semibold text-ink" style={{ opacity: Math.max(0, 1 - s) }}>Generated tissue, not a real specimen</p>
        </div>
      </div>

      <section id="proof" className="bg-slide px-4 py-24 sm:px-[4vw] sm:py-32"><CellChart /></section>

      <section id="yours" className="relative overflow-hidden bg-eosin px-4 py-24 sm:px-[4vw] sm:py-32">
        <label className={`group relative flex min-h-[46svh] cursor-pointer flex-col items-center justify-center rounded-[2.5rem] border-[3px] border-dashed border-ink p-8 text-center transition-[background,transform] duration-300 focus-within:bg-slide hover:bg-slide ${over ? "scale-[1.015] bg-slide" : ""}`}>
          <input type="file" multiple accept=".pdf,image/*,.tif,.tiff" className="sr" onChange={(e) => open(e.target.files)} />
          <span className="display text-[clamp(2.8rem,8vw,8rem)]">Now yours.</span>
          <span className="mt-4 max-w-[36ch] text-xl font-medium">Drop your figures or the whole PDF. Turn off your wifi first, if you like. It still works.</span>
          <span className="btn mt-7">Choose files</span>
        </label>
        <div className="mt-16 grid gap-x-16 gap-y-10 md:grid-cols-[auto_1fr]">
          <div><p className="display text-[clamp(4.5rem,11vw,10rem)] leading-[0.85]">$19</p><p className="mt-3 text-xl font-semibold">one paper, as many re-checks as you need for 90 days</p><p className="mt-1">Planned price. It&apos;s free while we test it.</p></div>
          <div className="max-w-[60ch] text-lg md:justify-self-end">
            <p><strong>What we can&apos;t do:</strong> compare your figures with published papers. <a className="underline" href="https://www.proofig.com/pricing-page/">Proofig</a> ($99 for three), <a className="underline" href="https://imagetwin.ai/pricing">Imagetwin</a> (€29) and <a className="underline" href="https://www.editage.com/services/instant/image-plagiarism-check">Editage</a> ($24) can, and need you to upload your paper. Ask your library first: some universities give Proofig away.</p>
            <p className="mt-4"><strong>No matches isn&apos;t proof.</strong> It can miss copies, and some repeats are fine. FigureTwin shows you what looks alike. You decide.</p>
            <p className="mt-4 text-sm">Prices read on each company&apos;s page on 7 December 2026.</p>
          </div>
        </div>
      </section>
      {over && <div className="pointer-events-none fixed inset-3 z-40 rounded-[2rem] border-4 border-dashed border-ink" />}
    </main>
  );
}

export function Mark() { return <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden><path d="M2 2h14v14H2z" fill="var(--color-eosin-deep)" /><path d="m13.5 6.4 10.4 6.2-6.2 10.4-10.4-6.2z" fill="var(--color-haem)" opacity=".85" /></svg>; }
