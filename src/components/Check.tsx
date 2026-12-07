"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Counter from "./vendor/Counter";
import { Mark } from "./Landing";
import { Viewer } from "./Viewer";
import { Editor } from "./Editor";
import { Crop } from "./Crop";
import { inbox } from "@/lib/inbox";
import { Engine, type Panel } from "@/lib/engine";
import { decode, FileTrouble, MAX_PAGES } from "@/lib/decode";
import { crowds, facts, toUrl, WORD, type Choice, type Fig, type Pair } from "@/lib/job";
import { report } from "@/lib/report";
import type { PanelBox } from "@/engine/split";

type State = { at: "empty" } | { at: "reading"; name: string } | { at: "comparing"; done: number; total: number } | { at: "done"; secs: number; total: number };
const MAX_PANELS = 400;

export function Check() {
  const [figs, setFigs] = useState<Fig[]>([]), [pairs, setPairs] = useState<Pair[]>([]), [state, setState] = useState<State>({ at: "empty" }), [trouble, setTrouble] = useState<string[]>([]), [open, setOpen] = useState<string | null>(null), [edit, setEdit] = useState<number | null>(null), [over, setOver] = useState(false), [hot, setHot] = useState<string | null>(null), [demo, setDemo] = useState(false);
  const engine = useRef<Engine | null>(null), cache = useRef(new Map<number, Panel[]>()), run = useRef(0), figsRef = useRef<Fig[]>([]), nextId = useRef(0), picker = useRef<HTMLInputElement>(null);
  const en = () => (engine.current ??= new Engine());

  const compare = useCallback(async (list: Fig[]) => {
    const me = ++run.current, t0 = performance.now(), stop = () => run.current !== me;
    const owner: { f: number; n: number; box: PanelBox; p: Panel }[] = [];
    try {
      for (const [fi, f] of list.entries()) {
        let ps = cache.current.get(f.id); if (!ps) { setState({ at: "reading", name: f.name }); ps = await en().prep(f.img, f.boxes, f.id); cache.current.set(f.id, ps); }
        if (stop()) return; ps.forEach((p, n) => owner.push({ f: fi, n: n + 1, box: f.boxes[n], p }));
      }
      if (owner.length > MAX_PANELS) { setTrouble((t) => [...t, `That's ${owner.length} panels. FigureTwin compared the first ${MAX_PANELS}: check the rest separately.`]); owner.length = MAX_PANELS; }
      const key = (i: number, j: number) => [i, j].map((k) => { const o = owner[k]; return `${list[o.f].id}:${o.box.x},${o.box.y},${o.box.w},${o.box.h}`; }).join("|");
      const make = (i: number, j: number, m: Pair["m"]): Pair => ({ key: key(i, j), fa: owner[i].f, fb: owner[j].f, a: owner[i].box, b: owner[j].box, na: owner[i].n, nb: owner[j].n, ba: owner[i].p.box, bb: owner[j].p.box, m });
      const keep = new Map<string, Pair>(); setPairs((old) => { old.forEach((p) => keep.set(p.key, p)); return []; });
      const total = (owner.length * (owner.length - 1)) / 2; setState({ at: "comparing", done: 0, total });
      const hits = await en().compare(owner.map((o) => o.p), (done, all, fresh) => { if (stop()) return; setState({ at: "comparing", done, total: all }); if (fresh.length) setPairs((p) => [...p, ...fresh.map((h) => make(h.i, h.j, h.m))]); }, stop);
      if (stop()) return;
      setPairs(hits.map((h) => { const p = make(h.i, h.j, h.m), o = keep.get(p.key); return o ? { ...p, choice: o.choice, note: o.note } : p; })); setState({ at: "done", secs: (performance.now() - t0) / 1000, total });
    } catch (e) { if (!stop()) { setTrouble((t) => [...t, e instanceof Error ? e.message : "Something went wrong."]); setState({ at: "done", secs: 0, total: 0 }); } }
  }, []);

  const add = useCallback(async (files: { file: File; credit?: string }[]) => {
    if (!files.length) return;
    const me = ++run.current, bad: string[] = [], list = [...figsRef.current];
    for (const { file, credit } of files) {
      setState({ at: "reading", name: file.name });
      try {
        const pages = await decode(file, MAX_PAGES - list.length); if (run.current !== me) return;
        let any = false;
        for (const p of pages) {
          const boxes = await en().split(p.img, p.blank); if (run.current !== me) return;
          if (!boxes.length && pages.length > 1) continue; any = true; // a page of words
          const f: Fig = { id: nextId.current++, name: p.name, img: p.img, url: toUrl(p.img), boxes, blank: p.blank, from: p.from, credit };
          list.push(f); figsRef.current = [...list]; setFigs([...list]);
        }
        if (!any) bad.push(`${file.name}: no figures found in it.`);
        if (list.length >= MAX_PAGES) { bad.push(`Stopped at ${MAX_PAGES} pages. Check the rest separately.`); break; }
      } catch (e) { bad.push(e instanceof FileTrouble ? (e.message.startsWith("Your") ? e.message : `${file.name} ${e.message}.`) : `${file.name} couldn't be opened.`); }
    }
    setTrouble(bad); figsRef.current = list; setFigs(list);
    if (list.length) await compare(list); else setState({ at: "empty" });
  }, [compare]);

  const loadDemo = useCallback(async () => {
    setDemo(true); figsRef.current = []; cache.current.clear(); setFigs([]); setPairs([]);
    try {
      const list = (await (await fetch("/demo/demo.json")).json()) as { file: string; name: string; credit: string }[];
      await add(await Promise.all(list.map(async (d) => ({ file: new File([await (await fetch(`/demo/${d.file}`)).blob()], d.name, { type: "image/jpeg" }), credit: d.credit }))));
    } catch { setTrouble(["The demo didn't load. Check your connection, or choose your own files."]); setState({ at: "empty" }); }
  }, [add]);

  useEffect(() => {
    const f = inbox.take(), q = new URLSearchParams(location.search).has("demo");
    const t = setTimeout(() => { if (f.length) void add(f.map((file) => ({ file }))); else if (q) void loadDemo(); }, 0);
    return () => { clearTimeout(t); run.current++; engine.current?.close(); engine.current = null; };
  }, [add, loadDemo]);
  useEffect(() => {
    const go = (e: DragEvent) => { e.preventDefault(); setOver(e.type === "dragover"); if (e.type === "drop") { const f = [...(e.dataTransfer?.files ?? [])]; void add(f.map((file) => ({ file }))); } };
    const k = ["dragover", "dragleave", "drop"] as const; k.forEach((n) => addEventListener(n, go)); return () => k.forEach((n) => removeEventListener(n, go));
  }, [add]);
  useEffect(() => { // choices live only in this tab
    const warn = (e: BeforeUnloadEvent) => { if (!demo && pairs.some((p) => p.choice)) e.preventDefault(); };
    addEventListener("beforeunload", warn); return () => removeEventListener("beforeunload", warn);
  }, [pairs, demo]);

  const look = useMemo(() => pairs.filter((p) => p.m.verdict === "check"), [pairs]), fine = useMemo(() => pairs.filter((p) => p.m.verdict === "expected"), [pairs]), sets = useMemo(() => crowds(look), [look]), solo = look.filter((p) => !sets.some((c) => c.includes(p))), left = solo.filter((p) => !p.choice).length + sets.filter((c) => c.some((p) => !p.choice)).length;
  const ordered = [...solo, ...sets.flat(), ...fine], current = ordered.find((p) => p.key === open), busy = state.at === "reading" || state.at === "comparing";
  const set = (key: string, v: Partial<Pair>) => setPairs((l) => l.map((p) => (p.key === key ? { ...p, ...v } : p)));
  const decide = (p: Pair, c: Choice | undefined) => set(p.key, { choice: c });
  const step = (d: number) => { const i = ordered.findIndex((p) => p.key === open), n = ordered[i + d]; if (n) setOpen(n.key); };
  const save = () => { const u = URL.createObjectURL(new Blob([report(figs, pairs)], { type: "text/html" })), a = document.createElement("a"); a.href = u; a.download = `figure-check-${new Date().toISOString().slice(0, 10)}.html`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  const reset = () => { run.current++; cache.current.clear(); figsRef.current = []; setFigs([]); setPairs([]); setTrouble([]); setDemo(false); setState({ at: "empty" }); };
  const saveBoxes = (i: number, boxes: PanelBox[]) => { const l = figs.map((f, k) => (k === i ? { ...f, boxes } : f)); cache.current.delete(figs[i].id); figsRef.current = l; setFigs(l); setEdit(null); void compare(l); };
  const active = hot ? ordered.find((p) => p.key === hot) : undefined;
  const pct = state.at === "comparing" && state.total ? state.done / state.total : 0;

  return (
    <div className="flex min-h-svh flex-col bg-slide">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 bg-slide px-3 py-3 sm:px-5">
        <Link href="/" className="display flex h-12 items-center gap-2 px-1 text-xl"><Mark />FigureTwin</Link>
        <div className="flex gap-2">{figs.length > 0 && <>{demo && <button className="btn soft" onClick={reset}>Use my figures</button>}{!demo && <button className="btn soft" onClick={() => picker.current?.click()}>Add files</button>}<button className="btn" disabled={busy} onClick={save}>Save report</button></>}</div>
        <input ref={picker} type="file" multiple accept=".pdf,image/*,.tif,.tiff" className="sr" tabIndex={-1} aria-label="Choose figures" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void add(f.map((file) => ({ file }))); }} />
      </header>

      {trouble.length > 0 && <div role="alert" className="mx-3 mb-3 flex items-start justify-between gap-4 rounded-2xl bg-blush px-5 py-3 font-medium sm:mx-5"><ul>{trouble.map((t) => <li key={t} className="break-words">{t}</li>)}</ul><button className="min-h-8 font-semibold underline" onClick={() => setTrouble([])}>Close</button></div>}

      {figs.length === 0 ? (
        <main className={`m-3 mt-0 flex flex-1 flex-col items-center justify-center rounded-[2.5rem] p-6 text-center transition-colors duration-300 sm:m-5 sm:mt-0 ${over ? "bg-eosin-deep text-white" : "bg-eosin"}`}>
          <h1 className="text-[clamp(2.8rem,8vw,7.5rem)]">{busy ? "Reading..." : over ? "Let go." : "Drop your figures."}</h1>
          <p className="mt-5 max-w-[40ch] text-xl font-medium">{state.at === "reading" ? state.name : "Pictures, TIFFs or the whole PDF. They stay on this computer."}</p>
          {!busy && <div className="mt-8 flex flex-wrap justify-center gap-3"><button className="btn" onClick={() => picker.current?.click()}>Choose files</button><button className="btn soft" onClick={() => void loadDemo()}>Try the demo</button></div>}
        </main>
      ) : (
        <main className="grid flex-1 items-start gap-5 px-3 pb-10 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)]">
          <section aria-label="Your figures" className="order-2 columns-1 gap-4 sm:columns-2 lg:order-1 2xl:columns-3">
            {figs.map((f, i) => (
              <motion.figure key={f.id} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", bounce: 0.2 }} className="group mb-4 break-inside-avoid overflow-hidden rounded-3xl bg-paper">
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.url} alt={f.name} className="block w-full" />
                  <svg viewBox={`0 0 ${f.img.w} ${f.img.h}`} className="absolute inset-0 h-full w-full" aria-hidden>
                    {f.boxes.map((b, n) => {
                      const on = active && ((active.fa === i && active.a === b) || (active.fb === i && active.b === b)), hit = look.some((p) => (p.fa === i && p.a === b) || (p.fb === i && p.b === b));
                      return <motion.rect key={`${b.x}-${b.y}`} x={b.x} y={b.y} width={b.w} height={b.h} rx={f.img.w / 150} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.5, delay: n * 0.02 }} fill={on ? "var(--color-match)" : "transparent"} fillOpacity={0.35} stroke={hit ? "var(--color-match)" : "var(--color-haem)"} strokeOpacity={hit ? 1 : 0.35} strokeWidth={f.img.w / (hit ? 110 : 300)} />;
                    })}
                  </svg>
                </div>
                <figcaption className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span className="min-w-0 truncate font-semibold" title={f.name}>{f.name}</span><button className="min-h-9 shrink-0 font-semibold underline" onClick={() => setEdit(i)}>{f.boxes.length ? `${f.boxes.length} panels` : "Mark panels"}</button></figcaption>
                {f.from < 1000 && <p className="px-4 pb-3 text-sm text-muted">Only {f.from} pixels across. A larger copy gives a fairer check.</p>}
                {f.credit && <p className="px-4 pb-3 text-xs text-muted">{f.credit}</p>}
              </motion.figure>
            ))}
          </section>

          <aside className="order-1 lg:sticky lg:top-20 lg:order-2 lg:max-h-[calc(100svh-6rem)] lg:overflow-y-auto">
            <div className="rounded-3xl bg-eosin p-5 sm:p-6" aria-live="polite">
              {state.at === "reading" ? <><h1 className="text-4xl">Reading</h1><p className="mt-1 truncate font-medium">{state.name}</p></>
                : state.at === "comparing" ? <><h1 className="text-5xl"><Counter value={state.done} fontSize="1em" fontWeight={800} intro={false} /></h1><p className="mt-1 font-medium">of {state.total.toLocaleString("en-GB")} pairs compared</p><div className="mt-4 h-3 overflow-hidden rounded-full bg-slide"><div className="h-full origin-left bg-ink transition-transform" style={{ transform: `scaleX(${pct})` }} /></div></>
                : <><h1 className="text-[2.75rem]">{look.length === 0 ? "No look-alikes found" : left === 0 ? "All decided" : `${left} to check`}</h1><p className="mt-2 font-medium">{look.length === 0 ? "That isn't proof. It can miss copies, so keep your raw files to hand." : left === 0 ? "Save the report for your co-authors." : `${left === 1 ? "This pair looks" : "These pairs look"} alike. Open ${left === 1 ? "it" : "one"} and compare.`}</p>{state.at === "done" && state.total > 0 && <p className="mt-2 text-sm">{state.total.toLocaleString("en-GB")} pairs in {state.secs.toFixed(1)} s. Nothing left this computer.</p>}</>}
            </div>
            <ul className="mt-3 grid gap-3">
              <AnimatePresence initial={false}>{solo.map((p) => <PairCard key={p.key} p={p} figs={figs} hot={setHot} open={() => setOpen(p.key)} />)}</AnimatePresence>
            </ul>
            {sets.map((c) => <details key={c[0].key} className="mt-3 rounded-3xl bg-paper p-5"><summary className="cursor-pointer font-semibold">{new Set(c.flatMap((p) => [p.a, p.b])).size} panels all look alike</summary><p className="mt-2 text-sm text-muted">Often plain bands or strips. Check a few of the {c.length} pairs.</p><ul className="mt-3 grid gap-3">{c.map((p) => <PairCard key={p.key} p={p} figs={figs} hot={setHot} open={() => setOpen(p.key)} />)}</ul></details>)}
            {fine.length > 0 && <details className="mt-3 rounded-3xl bg-paper p-5"><summary className="cursor-pointer font-semibold">{fine.length} probably fine</summary><p className="mt-2 text-sm text-muted">Colour channels of one field, or a close-up of a bigger picture. Worth a glance.</p><ul className="mt-3 grid gap-3">{fine.map((p) => <PairCard key={p.key} p={p} figs={figs} hot={setHot} open={() => setOpen(p.key)} />)}</ul></details>}
            {!demo && state.at === "done" && <button className="mt-4 min-h-11 px-2 font-semibold underline" onClick={reset}>Clear everything</button>}
          </aside>
        </main>
      )}
      {current && <Viewer key={current.key} p={current} figs={figs} at={ordered.indexOf(current) + 1} of={ordered.length} close={() => setOpen(null)} step={step} decide={(c) => decide(current, c)} note={(n) => set(current.key, { note: n })} />}
      {edit !== null && figs[edit] && <Editor fig={figs[edit]} close={() => setEdit(null)} save={(b) => saveBoxes(edit, b)} again={() => en().split(figs[edit].img, figs[edit].blank)} />}
    </div>
  );
}

function PairCard({ p, figs, open, hot }: { p: Pair; figs: Fig[]; open: () => void; hot: (k: string | null) => void }) {
  return (
    <motion.li layout initial={{ opacity: 0, scale: 0.85, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ type: "spring", bounce: 0.25, duration: 0.5 }}>
      <button onClick={open} onPointerEnter={() => hot(p.key)} onPointerLeave={() => hot(null)} onFocus={() => hot(p.key)} onBlur={() => hot(null)} className="group block w-full rounded-3xl bg-paper p-3 text-left transition-colors hover:bg-blush">
        <span className="flex h-28 items-center justify-center gap-0 overflow-hidden rounded-2xl bg-slide p-2 transition-[gap]">
          <Crop fig={figs[p.fa]} box={p.a} className="max-h-full min-w-0 max-w-[48%] rounded-md object-contain transition-transform duration-300 group-hover:translate-x-2" /><Crop fig={figs[p.fb]} box={p.b} className="ml-2 max-h-full min-w-0 max-w-[48%] rounded-md object-contain transition-transform duration-300 group-hover:-translate-x-2" />
        </span>
        <span className="mt-2 flex items-baseline justify-between gap-3 px-1"><span className="font-semibold first-letter:uppercase">{facts(p.m).join(", ")}</span>{p.choice && <span className="shrink-0 rounded-full bg-ink px-3 py-0.5 text-sm font-semibold text-white">{WORD[p.choice]}</span>}</span>
      </button>
    </motion.li>
  );
}
