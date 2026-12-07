"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Counter from "./vendor/Counter";
import { Mark } from "./Landing";
import { Viewer } from "./Viewer";
import { Editor } from "./Editor";
import { Crop } from "./Crop";
import { inbox } from "@/lib/inbox";
import { Engine, EngineDown, type Panel } from "@/lib/engine";
import { decode, FileTrouble, MAX_PAGES, warm } from "@/lib/decode";
import { crowds, facts, toUrl, WORD, type Choice, type Fig, type Pair } from "@/lib/job";
import { report } from "@/lib/report";
import type { PanelBox } from "@/engine/split";

type State = { at: "empty" } | { at: "reading"; name: string } | { at: "comparing"; done: number; total: number } | { at: "done"; secs: number; total: number; cut?: string } | { at: "failed"; why: string };
type Item = { file: File; credit?: string };
const MAX_PANELS = 400;

export function Check() {
  const [figs, setFigs] = useState<Fig[]>([]), [pairs, setPairs] = useState<Pair[]>([]), [state, setState] = useState<State>({ at: "empty" }), [trouble, setTrouble] = useState<string[]>([]), [missed, setMissed] = useState<string[]>([]), [open, setOpen] = useState<string | null>(null), [edit, setEdit] = useState<number | null>(null), [over, setOver] = useState(false), [hot, setHot] = useState<string | null>(null), [demo, setDemo] = useState(false);
  const engine = useRef<Engine | null>(null), cache = useRef(new Map<number, Panel[]>()), run = useRef(0), figsRef = useRef<Fig[]>([]), nextId = useRef(0), chosen = useRef(new Map<string, { choice?: Choice; note?: string }>()), todo = useRef<Item[]>([]), reading = useRef(false), picker = useRef<HTMLInputElement>(null);
  const en = () => { if (engine.current?.dead) { engine.current.close(); engine.current = null; } return (engine.current ??= new Engine()); };

  const compare = useCallback(async (list: Fig[]) => {
    const me = ++run.current, t0 = performance.now(), stop = () => run.current !== me;
    const owner: { f: number; n: number; box: PanelBox; p: Panel }[] = [];
    try {
      for (const [fi, f] of list.entries()) {
        let ps = cache.current.get(f.id); if (!ps) { setState({ at: "reading", name: f.name }); ps = await en().prep(f.img, f.boxes, f.id); if (stop()) return; cache.current.set(f.id, ps); }
        if (stop()) return; ps.forEach((p, n) => owner.push({ f: fi, n: n + 1, box: f.boxes[n], p }));
      }
      let cut: string | undefined; if (owner.length > MAX_PANELS) { cut = `That's ${owner.length} panels. FigureTwin compared the first ${MAX_PANELS}: check the rest separately.`; owner.length = MAX_PANELS; }
      const key = (i: number, j: number) => [i, j].map((k) => { const o = owner[k]; return `${list[o.f].id}:${o.box.x},${o.box.y},${o.box.w},${o.box.h}`; }).join("|");
      const make = (i: number, j: number, m: Pair["m"]): Pair => ({ ...chosen.current.get(key(i, j)), key: key(i, j), fa: owner[i].f, fb: owner[j].f, a: owner[i].box, b: owner[j].box, na: owner[i].n, nb: owner[j].n, ba: owner[i].p.box, bb: owner[j].p.box, m });
      setPairs([]);
      const total = (owner.length * (owner.length - 1)) / 2; setState({ at: "comparing", done: 0, total });
      const hits = await en().compare(owner.map((o) => o.p), (done, all, fresh) => { if (stop()) return; setState({ at: "comparing", done, total: all }); if (fresh.length) setPairs((p) => [...p, ...fresh.map((h) => make(h.i, h.j, h.m))]); }, stop);
      if (stop()) return;
      setPairs(hits.map((h) => make(h.i, h.j, h.m))); setState({ at: "done", secs: (performance.now() - t0) / 1000, total, cut });
    } catch (e) { if (!stop()) setState({ at: "failed", why: e instanceof Error ? e.message : "Something went wrong." }); }
  }, []);

  const add = useCallback(async (files: Item[]) => {
    if (!files.length) return;
    todo.current.push(...files); if (reading.current) return; // the loop below picks them up
    reading.current = true; const me = ++run.current, gone = () => run.current !== me, bad: string[] = [], quiet: string[] = [];
    for (let it = todo.current.shift(); it; it = todo.current.shift()) {
      const { file, credit } = it; setState({ at: "reading", name: file.name });
      try {
        let any = false, n = 0; const words: number[] = [];
        for await (const p of decode(file)) {
          if (gone()) return; n++;
          const boxes = await en().split(p.img, p.blank); if (gone()) return;
          if (!boxes.length && p.part) { words.push(n); continue; } // a page of words
          if (figsRef.current.length >= MAX_PAGES) { bad.push([`Stopped at ${MAX_PAGES} figures, in ${file.name}`, ...todo.current.splice(0).map((t) => t.file.name)].join(", then ") + ". Check the rest separately."); any = true; break; }
          any = true; figsRef.current = [...figsRef.current, { id: nextId.current++, name: p.name, img: p.img, url: toUrl(p.img), boxes, blank: p.blank, from: p.from, credit }]; setFigs(figsRef.current);
        }
        if (any && words.length) quiet.push(`${file.name}: no figures found on ${words.length === 1 ? "page" : "pages"} ${words.join(", ")}.`);
        if (!any) bad.push(`${file.name}: no figures found in it.`);
      } catch (e) { if (gone()) return; bad.push(e instanceof FileTrouble ? (e.message.startsWith("Your") ? e.message : `${file.name} ${e.message}.`) : e instanceof EngineDown ? `${file.name} wasn't checked, because the checker stopped. Add it again.` : `${file.name} couldn't be opened.`); }
      if (gone()) return;
    }
    reading.current = false; setTrouble(bad); setMissed((m) => [...m, ...bad, ...quiet]);
    if (figsRef.current.length) await compare(figsRef.current); else setState({ at: "empty" });
  }, [compare]);
  const reset = useCallback(() => { run.current++; todo.current = []; reading.current = false; cache.current.clear(); chosen.current.clear(); figsRef.current = []; setFigs([]); setPairs([]); setTrouble([]); setMissed([]); setEdit(null); setOpen(null); setDemo(false); setState({ at: "empty" }); }, []);
  const mine = useCallback((f: FileList | File[] | null | undefined) => { if (!f?.length) return; if (demo) reset(); void add([...f].map((file) => ({ file }))); }, [add, demo, reset]); // your files never mix with the demo's

  const loadDemo = useCallback(async () => {
    reset(); setDemo(true); setState({ at: "reading", name: "The demo" }); const me = run.current;
    try {
      const list = (await (await fetch("/demo/demo.json")).json()) as { file: string; name: string; credit: string }[];
      const files = await Promise.all(list.map(async (d) => ({ file: new File([await (await fetch(`/demo/${d.file}`)).blob()], d.name, { type: "image/jpeg" }), credit: d.credit })));
      if (run.current === me) await add(files);
    } catch { if (run.current !== me) return; setTrouble(["The demo didn't load. Check your connection, or choose your own files."]); setState({ at: "empty" }); }
  }, [add, reset]);

  useEffect(() => {
    warm(); engine.current ??= new Engine(); const f = inbox.take(), q = new URLSearchParams(location.search).has("demo");
    const t = setTimeout(() => { if (f.length) void add(f.map((file) => ({ file }))); else if (q) void loadDemo(); }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a node
    return () => { clearTimeout(t); run.current++; todo.current = []; reading.current = false; engine.current?.close(); engine.current = null; };
  }, [add, loadDemo]);
  useEffect(() => {
    const go = (e: DragEvent) => { e.preventDefault(); setOver(e.type === "dragover"); if (e.type === "drop") { mine(e.dataTransfer?.files); } };
    const k = ["dragover", "dragleave", "drop"] as const; k.forEach((n) => addEventListener(n, go)); return () => k.forEach((n) => removeEventListener(n, go));
  }, [mine]);
  useEffect(() => { // choices live only in this tab
    const warn = (e: BeforeUnloadEvent) => { if (!demo && pairs.some((p) => p.choice)) e.preventDefault(); };
    addEventListener("beforeunload", warn); return () => removeEventListener("beforeunload", warn);
  }, [pairs, demo]);

  const look = pairs.filter((p) => p.m.verdict === "check"), fine = pairs.filter((p) => p.m.verdict === "expected"), sets = crowds(look), inSet = new Set(sets.flat()), solo = look.filter((p) => !inSet.has(p)), left = solo.filter((p) => !p.choice).length + sets.filter((c) => c.some((p) => !p.choice)).length;
  const ordered = [...solo, ...sets.flat(), ...fine], current = ordered.find((p) => p.key === open), busy = state.at === "reading" || state.at === "comparing";
  const set = (key: string, v: { choice?: Choice; note?: string }) => { chosen.current.set(key, { ...chosen.current.get(key), ...v }); setPairs((l) => l.map((p) => (p.key === key ? { ...p, ...v } : p))); };
  const decide = (p: Pair, c: Choice | undefined) => set(p.key, { choice: c });
  const gaps = [...missed, ...(state.at === "done" && state.cut ? [state.cut] : []), ...figs.filter((f) => !f.boxes.length).map((f) => `${f.name}: no panels marked.`)];
  const head = look.length ? (left ? `${left} to check` : "All decided") : fine.length ? `${fine.length} worth a glance` : "No look-alikes found";
  const step = (d: number) => { const i = ordered.findIndex((p) => p.key === open), n = ordered[i + d]; if (n) setOpen(n.key); };
  const save = () => { const u = URL.createObjectURL(new Blob([report(figs, pairs, { total: state.at === "done" ? state.total : 0, missed: gaps })], { type: "text/html" })), a = document.createElement("a"); a.href = u; a.download = `figure-check-${new Date().toISOString().slice(0, 10)}.html`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  const saveBoxes = (i: number, boxes: PanelBox[]) => { const l = figsRef.current.map((f) => (f.id === figs[i].id ? { ...f, boxes } : f)); cache.current.delete(figs[i].id); figsRef.current = l; setFigs(l); setEdit(null); if (!reading.current) void compare(l); };
  const retry = () => { engine.current?.close(); engine.current = null; void compare(figs); };
  const active = hot ? ordered.find((p) => p.key === hot) : undefined;
  const pct = state.at === "comparing" && state.total ? state.done / state.total : 0;

  return (
    <div className="flex min-h-svh flex-col bg-slide">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 bg-slide px-3 py-3 sm:px-5">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load, so unsaved decisions get a warning */}
        <a href="/" className="display flex h-12 items-center gap-2 px-1 text-xl"><Mark />FigureTwin</a>
        <div className="flex gap-2">{figs.length > 0 && <>{demo && <button className="btn soft" onClick={reset}>Use my figures</button>}{!demo && <button className="btn soft" onClick={() => picker.current?.click()}>Add files</button>}<button className="btn" disabled={state.at !== "done" || !state.total} onClick={save}>Save report</button></>}</div>
        <input ref={picker} type="file" multiple accept=".pdf,image/*,.tif,.tiff" className="sr" tabIndex={-1} aria-label="Choose figures" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; mine(f); }} />
      </header>

      {trouble.length > 0 && <div role="alert" className="mx-3 mb-3 flex items-start justify-between gap-4 rounded-2xl bg-blush px-5 py-3 font-medium sm:mx-5"><ul className="min-w-0">{trouble.map((t) => <li key={t} className="wrap-anywhere">{t}</li>)}</ul><button className="min-h-8 font-semibold underline" onClick={() => setTrouble([])}>Close</button></div>}

      {figs.length === 0 ? (
        <main className={`m-3 mt-0 flex flex-1 flex-col items-center justify-center rounded-[2.5rem] p-6 text-center transition-colors duration-300 sm:m-5 sm:mt-0 ${over ? "bg-eosin-deep text-white" : "bg-eosin"}`}>
          <h1 className="text-[clamp(2.8rem,8vw,7.5rem)]">{busy ? "Reading..." : over ? "Let go." : "Drop your figures."}</h1>
          <p className="mt-5 max-w-[40ch] text-xl font-medium">{state.at === "reading" ? state.name : "Pictures, TIFFs or the whole PDF. They stay on this device."}</p>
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
            <p role="status" className="sr">{busy ? "Checking" : state.at === "failed" ? "The check didn't finish" : state.at === "done" ? (state.total ? head : "Nothing to compare") : ""}</p>
            <div className="rounded-3xl bg-eosin p-5 sm:p-6">
              {state.at === "reading" ? <><h1 className="text-4xl">Reading</h1><p className="mt-1 truncate font-medium">{state.name}</p></>
                : state.at === "comparing" ? <><h1 className="text-5xl"><Counter value={state.done} fontSize="1em" fontWeight={800} intro={false} /></h1><p className="mt-1 font-medium">of {state.total.toLocaleString("en-GB")} pairs compared</p><div className="mt-4 h-3 overflow-hidden rounded-full bg-slide"><div className="h-full origin-left bg-ink transition-transform" style={{ transform: `scaleX(${pct})` }} /></div></>
                : state.at === "failed" ? <><h1 className="text-4xl">The check didn&apos;t finish</h1><p className="mt-2 font-medium">{state.why} Some pairs weren&apos;t compared.</p><button className="btn mt-4" onClick={retry}>Try again</button></>
                : state.at === "done" && !state.total ? <><h1 className="text-4xl">Nothing to compare</h1><p className="mt-2 font-medium">It takes two panels. Mark them by hand under a figure, or add another file.</p></>
                : <><h1 className="text-[2.75rem]">{head}</h1><p className="mt-2 font-medium">{look.length === 0 && fine.length > 0 ? "They look alike, probably for an ordinary reason. Nothing else turned up, but that isn't proof." : look.length === 0 ? "That isn't proof. It can miss copies, so keep your raw files to hand." : left === 0 ? "Save the report for your co-authors." : `${left === 1 ? "This pair looks" : "These pairs look"} alike. Open ${left === 1 ? "it" : "one"} and compare.`}</p>{state.at === "done" && state.total > 0 && <p className="mt-2 text-sm">{state.total.toLocaleString("en-GB")} pairs in {state.secs.toFixed(1)} s. Nothing left this device.</p>}{gaps.length > 0 && <div className="mt-3 text-sm"><p className="font-semibold">Not checked</p><ul>{gaps.slice(0, 6).map((g) => <li key={g} className="wrap-anywhere">{g}</li>)}{gaps.length > 6 && <li>and {gaps.length - 6} more, listed in the report.</li>}</ul></div>}</>}
            </div>
            <ul className="mt-3 grid gap-3">
              <AnimatePresence initial={false}>{solo.map((p) => <PairCard key={p.key} p={p} figs={figs} hot={setHot} open={() => setOpen(p.key)} />)}</AnimatePresence>
            </ul>
            {sets.map((c) => <Fold key={c[0].key} title={<>{new Set(c.flatMap((p) => [p.a, p.b])).size} panels all look alike</>}><p className="mt-2 text-sm text-muted">Often plain bands or strips. Check a few of the {c.length} pairs.</p><PairList list={c} figs={figs} hot={setHot} open={setOpen} /></Fold>)}
            {fine.length > 0 && <Fold title={<>{fine.length} probably fine</>}><p className="mt-2 text-sm text-muted">Colour channels of one field, or a close-up of a bigger picture. Worth a glance.</p><PairList list={fine} figs={figs} hot={setHot} open={setOpen} /></Fold>}
            {!demo && (state.at === "done" || state.at === "failed") && <button className="mt-4 min-h-11 px-2 font-semibold underline" onClick={() => { if (!pairs.some((p) => p.choice) || confirm("Clear your figures and decisions?")) reset(); }}>Clear everything</button>}
          </aside>
        </main>
      )}
      {current && <Viewer p={current} figs={figs} at={ordered.indexOf(current) + 1} of={ordered.length} close={() => setOpen(null)} step={step} decide={(c) => decide(current, c)} note={(n) => set(current.key, { note: n })} />}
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

// Pictures are drawn only once it's opened: a paper of repeated strips can have thousands.
function Fold({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details className="mt-3 rounded-3xl bg-paper p-5" onToggle={(e) => setOpen(e.currentTarget.open)}><summary className="cursor-pointer font-semibold">{title}</summary>{open && children}</details>;
}
function PairList({ list, figs, open, hot }: { list: Pair[]; figs: Fig[]; open: (k: string) => void; hot: (k: string | null) => void }) {
  return <><ul className="mt-3 grid gap-3">{list.slice(0, 40).map((p) => <PairCard key={p.key} p={p} figs={figs} hot={hot} open={() => open(p.key)} />)}</ul>{list.length > 40 && <p className="mt-3 text-sm text-muted">The first 40 of {list.length}. Open one and use the arrows for the rest.</p>}</>;
}
