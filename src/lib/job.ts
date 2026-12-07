import type { Box, Rgba } from "../engine/image";
import type { Match } from "../engine/match";
import type { PanelBox } from "../engine/split";

export interface Fig { id: number; name: string; img: Rgba; url: string; boxes: PanelBox[]; blank: Box[]; from: number; credit?: string }
export type Choice = "fix" | "purpose" | "different";
export interface Pair { key: string; fa: number; fb: number; a: PanelBox; b: PanelBox; na: number; nb: number; ba: Box; bb: Box; m: Match; choice?: Choice; note?: string } // ba, bb: the trimmed boxes m.t is relative to
export const WORD: Record<Choice, string> = { fix: "Fix this", purpose: "Same on purpose", different: "Not the same" };

export function facts(m: Match): string[] {
  const out: string[] = [], r = Math.abs(m.rotation);
  if (m.mirror) out.push("mirrored");
  if (m.mirror ? r > 3 && r < 177 : r > 3) out.push(`turned ${r}°`);
  if (Math.abs(m.zoom - 1) > 0.04) out.push(m.zoom > 1 ? `${m.zoom.toFixed(2)}× larger` : `${(1 / m.zoom).toFixed(2)}× smaller`);
  if (m.overlap < 0.75) out.push("only part is shared");
  return out.length ? out : ["same way up, same size"];
}
export const agree = (m: Match) => ({ ok: m.blocks.ok.filter((v) => v === 1).length, of: m.blocks.ok.filter((v) => v >= 0).length });
export const suggest = (p: Pair) => (p.a.kind === "gray" && p.b.kind === "gray" ? `The same loading control is shown in ${p.fa === p.fb ? "both panels" : `figures ${p.fa + 1} and ${p.fb + 1}`}, because the samples were run on one gel.` : `The same image is shown in ${p.fa === p.fb ? "both panels" : `figures ${p.fa + 1} and ${p.fb + 1}`}.`);
export function crop(img: Rgba, b: Box): HTMLCanvasElement {
  const c = document.createElement("canvas"), x0 = Math.max(0, Math.round(b.x)), y0 = Math.max(0, Math.round(b.y)); c.width = Math.max(1, Math.min(img.w - x0, Math.round(b.w))); c.height = Math.max(1, Math.min(img.h - y0, Math.round(b.h)));
  const d = c.getContext("2d")!, out = d.createImageData(c.width, c.height);
  for (let y = 0; y < c.height; y++) out.data.set(img.d.subarray(((y + y0) * img.w + x0) * 4, ((y + y0) * img.w + x0 + c.width) * 4), y * c.width * 4);
  d.putImageData(out, 0, 0); return c;
}
export const toUrl = (img: Rgba) => { const c = crop(img, { x: 0, y: 0, w: img.w, h: img.h }), u = c.toDataURL("image/jpeg", 0.86); c.width = c.height = 0; return u; };
/** Four or more panels that all look like each other are one thing to check, not a dozen. Returns such sets of pairs. */
export function crowds(pairs: Pair[]): Pair[][] {
  const up = new Map<PanelBox, PanelBox>(), top = (k: PanelBox): PanelBox => { const p = up.get(k) ?? k; return p === k ? k : top(p); };
  for (const p of pairs) up.set(top(p.a), top(p.b));
  const set = new Map<PanelBox, { panels: Set<PanelBox>; pairs: Pair[] }>();
  for (const p of pairs) { const k = top(p.a), s = set.get(k) ?? { panels: new Set(), pairs: [] }; s.panels.add(p.a).add(p.b); s.pairs.push(p); set.set(k, s); }
  return [...set.values()].filter((s) => s.panels.size >= 4).map((s) => s.pairs);
}
