import type { Ask, Hit } from "./engine.worker";
import type { Panel } from "../engine/match";
import type { Box, Rgba } from "../engine/image";
import type { PanelBox } from "../engine/split";

export type { Hit, Panel };

/** The engine, off the main thread. Work goes to whichever worker is free. */
export class Engine {
  private pool: { w: Worker; busy: number }[]; private wait = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>(); private n = 0; private dead = false;
  constructor(size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 4) - 1))) {
    this.pool = Array.from({ length: size }, () => {
      const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" }), slot = { w, busy: 0 };
      w.onmessage = (e: MessageEvent<{ id: number; out?: never; error?: string }>) => { slot.busy--; const p = this.wait.get(e.data.id); this.wait.delete(e.data.id); if (e.data.error) p?.no(new Error(e.data.error)); else p?.ok(e.data.out as never); };
      w.onerror = () => { this.dead = true; for (const p of this.wait.values()) p.no(new Error("The checker stopped working. Reload the page to try again.")); this.wait.clear(); };
      return slot;
    });
  }
  private ask<T>(ask: Ask, slot = this.pool.reduce((a, b) => (b.busy < a.busy ? b : a))): Promise<T> {
    if (this.dead) return Promise.reject(new Error("The checker stopped working. Reload the page to try again."));
    return new Promise<T>((ok, no) => { const id = ++this.n; this.wait.set(id, { ok: ok as (v: never) => void, no }); slot.busy++; slot.w.postMessage({ id, ask }); });
  }
  split(img: Rgba, blank: Box[] = []) { return this.ask<PanelBox[]>({ do: "split", img, blank }); }
  prep(img: Rgba, boxes: PanelBox[], fig: number) { return boxes.length ? this.ask<Panel[]>({ do: "prep", img, boxes, fig }) : Promise.resolve([]); }
  /** Compare every pair. `tick` gets the number done so far and any new hits. */
  async compare(panels: Panel[], tick: (done: number, total: number, hits: Hit[]) => void, stop?: () => boolean): Promise<Hit[]> {
    await Promise.all(this.pool.map((s) => this.ask({ do: "load", panels }, s)));
    const jobs: [number, number][][] = []; let job: [number, number][] = [], done = 0;
    for (let i = 0; i < panels.length; i++) for (let j = i + 1; j < panels.length; j++) { job.push([i, j]); if (job.length === 40) { jobs.push(job); job = []; } }
    if (job.length) jobs.push(job);
    const total = jobs.reduce((s, j) => s + j.length, 0), all: Hit[] = [];
    await Promise.all(this.pool.map(async (s) => {
      for (let j = jobs.shift(); j && !stop?.(); j = jobs.shift()) { const hits = await this.ask<Hit[]>({ do: "pairs", pairs: j }, s); done += j.length; all.push(...hits); tick(done, total, hits); }
    }));
    return all.sort((a, b) => b.m.score - a.m.score);
  }
  close() { this.pool.forEach((s) => s.w.terminate()); }
}
