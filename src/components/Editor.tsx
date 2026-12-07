"use client";
import { useEffect, useRef, useState } from "react";
import { classify, type PanelBox } from "@/engine/split";
import type { Fig } from "@/lib/job";

type Grab = { kind: "move" | "size" | "draw"; i: number; x: number; y: number; from: PanelBox };

export function Editor({ fig, close, save, again }: { fig: Fig; close: () => void; save: (b: PanelBox[]) => void; again: () => Promise<PanelBox[]> }) {
  const dlg = useRef<HTMLDialogElement>(null), svg = useRef<SVGSVGElement>(null), grab = useRef<Grab | null>(null), [boxes, setBoxes] = useState(fig.boxes), [sel, setSel] = useState<number | null>(null), [past, setPast] = useState<PanelBox[][]>([]), W = fig.img.w, H = fig.img.h;
  useEffect(() => { const d = dlg.current!; if (!d.open) d.showModal(); }, []);
  const at = (e: React.PointerEvent) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse()); return { x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) }; };
  const keep = () => setPast((p) => [...p.slice(-30), boxes]);
  const fitIn = (b: PanelBox): PanelBox => { const w = Math.round(Math.min(W, Math.max(20, b.w))), h = Math.round(Math.min(H, Math.max(20, b.h))); return { ...b, w, h, x: Math.round(Math.min(W - w, Math.max(0, b.x))), y: Math.round(Math.min(H - h, Math.max(0, b.y))) }; };
  const set = (i: number, b: PanelBox) => setBoxes((l) => l.map((o, k) => (k === i ? fitIn(b) : o)));
  const drop = (i: number) => { keep(); setBoxes((l) => l.filter((_, k) => k !== i)); setSel(null); };
  const insert = (b: PanelBox) => { keep(); setBoxes((l) => [...l, fitIn(b)]); setSel(boxes.length); return boxes.length; };
  const start = (e: React.PointerEvent, kind: Grab["kind"], i: number) => {
    e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId); const p = at(e);
    if (kind === "draw") { const b: PanelBox = { x: p.x, y: p.y, w: 20, h: 20, kind: "photo" }; grab.current = { kind, i: insert(b), ...p, from: b }; }
    else { keep(); setSel(i); grab.current = { kind, i, ...p, from: boxes[i] }; }
  };
  const move = (e: React.PointerEvent) => {
    const g = grab.current; if (!g) return; const p = at(e), dx = p.x - g.x, dy = p.y - g.y;
    if (g.kind === "move") set(g.i, { ...g.from, x: g.from.x + dx, y: g.from.y + dy }); else if (g.kind === "size") set(g.i, { ...g.from, w: g.from.w + dx, h: g.from.h + dy });
    else set(g.i, { ...g.from, x: Math.min(g.x, p.x), y: Math.min(g.y, p.y), w: Math.abs(dx), h: Math.abs(dy) });
  };
  const end = () => { const g = grab.current; grab.current = null; if (g?.kind === "draw") setBoxes((l) => { const b = l[g.i]; return b && b.w * b.h < (W * H) / 2500 ? l.filter((_, k) => k !== g.i) : l; }); };
  const key = (e: React.KeyboardEvent, i: number) => {
    const d = e.shiftKey ? 20 : 4, b = boxes[i], go: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }, m = go[e.key];
    if (m) { e.preventDefault(); if (!e.repeat) keep(); set(i, e.altKey ? { ...b, w: b.w + m[0], h: b.h + m[1] } : { ...b, x: b.x + m[0], y: b.y + m[1] }); } else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); drop(i); }
  };
  const u = Math.max(W, H) / 100;
  return (
    <dialog ref={dlg} onClose={close} aria-label={`Panels of ${fig.name}`} className="m-0 h-svh max-h-none w-screen max-w-none bg-slide p-0 text-ink">
      <div className="flex h-full flex-col gap-3 p-3 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-3xl">{boxes.length} panels</h2><p className="text-sm text-muted">Drag on the picture to add one. Drag a box to move it, its corner to resize. Delete removes it.</p></div>
          <div className="flex flex-wrap gap-2"><button className="btn soft" disabled={!past.length} onClick={() => { setBoxes(past[past.length - 1]); setPast(past.slice(0, -1)); setSel(null); }}>Undo</button><button className="btn soft" disabled={sel === null} onClick={() => sel !== null && drop(sel)}>Delete</button><button className="btn soft" onClick={() => insert({ x: W * 0.35, y: H * 0.35, w: W * 0.3, h: H * 0.3, kind: "photo" })}>Add</button><button className="btn soft" onClick={() => void again().then((b) => { keep(); setBoxes(b); setSel(null); })}>Find again</button><button className="btn soft" onClick={() => dlg.current?.close()}>Cancel</button><button className="btn" onClick={() => save(boxes.map((b) => (fig.boxes.includes(b) ? b : { ...b, kind: classify(fig.img, b) })))}>Save and re-check</button></div></div>
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="min-h-0 w-full flex-1 cursor-crosshair touch-none rounded-3xl bg-eosin" onPointerDown={(e) => start(e, "draw", -1)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
          <image href={fig.url} width={W} height={H} />
          {boxes.map((b, i) => <g key={i}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} tabIndex={0} role="button" aria-label={`Panel ${i + 1}. Arrow keys move it, Alt and arrows resize, Delete removes.`} onFocus={() => setSel(i)} onKeyDown={(e) => key(e, i)} onPointerDown={(e) => start(e, "move", i)} className="cursor-move" fill="var(--color-haem)" fillOpacity={sel === i ? 0.22 : 0.06} stroke={sel === i ? "var(--color-match)" : "var(--color-haem)"} strokeWidth={sel === i ? 4 : 2} vectorEffect="non-scaling-stroke" />
            {sel === i && <circle cx={b.x + b.w} cy={b.y + b.h} r={u * 1.4} fill="var(--color-ink)" stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" className="cursor-nwse-resize" onPointerDown={(e) => start(e, "size", i)} />}
          </g>)}
        </svg>
      </div>
    </dialog>
  );
}
