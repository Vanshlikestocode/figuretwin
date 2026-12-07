import { describe, expect, it } from "vitest";
import { comparePanels, prepPanel } from "../src/engine/match";
import { splitFigure } from "../src/engine/split";
import { crowds, facts, type Fig, type Pair } from "../src/lib/job";
import { esc, report } from "../src/lib/report";
import type { Rgba } from "../src/engine/image";
import type { PanelBox } from "../src/engine/split";

// made-up cells: soft purple blobs on pink, plus a little noise
function field(seed: number, n = 240): Rgba {
  let s = seed; const R = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 9; i++) R();
  const cells = Array.from({ length: 90 }, () => ({ x: R() * n, y: R() * n, a: 4 + R() * 7, b: 3 + R() * 4, t: R() * 6.3, k: 0.5 + R() * 0.5 })), d = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0; for (const c of cells) { const X = x - c.x, Y = y - c.y, u = (X * Math.cos(c.t) + Y * Math.sin(c.t)) / c.a, w = (Y * Math.cos(c.t) - X * Math.sin(c.t)) / c.b; v = Math.max(v, c.k * Math.exp(-((u * u + w * w) ** 2))); }
    const q = (R() - 0.5) * 10, i = (y * n + x) * 4; d[i] = 235 - 150 * v + q; d[i + 1] = 180 - 130 * v + q; d[i + 2] = 215 - 70 * v + q; d[i + 3] = 255;
  }
  return { w: n, h: n, d };
}
const map = (im: Rgba, f: (x: number, y: number) => [number, number], tone = (v: number) => v): Rgba => { const d = new Uint8ClampedArray(im.d.length); for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { const [u, v] = f(x, y), i = (y * im.w + x) * 4, j = (v * im.w + u) * 4; for (let c = 0; c < 4; c++) d[i + c] = c === 3 ? 255 : tone(im.d[j + c]); } return { ...im, d }; };
const prep = (im: Rgba, fig = 0) => prepPanel(im, { x: 0, y: 0, w: im.w, h: im.h, kind: "photo" }, fig), A = field(11), L = A.w - 1;

describe("matching", () => {
  it("finds a straight copy", () => { const m = comparePanels(prep(A), prep(map(A, (x, y) => [x, y]), 1)); expect(m?.verdict).toBe("check"); expect(m?.mirror).toBe(false); expect(Math.abs(m!.rotation)).toBeLessThan(2); });
  it("finds a mirrored copy and says so", () => expect(comparePanels(prep(A), prep(map(A, (x, y) => [L - x, y]), 1))?.mirror).toBe(true));
  it("finds a quarter turn and measures it", () => expect(Math.abs(comparePanels(prep(A), prep(map(A, (x, y) => [y, L - x]), 1))!.rotation)).toBe(90));
  it("finds a copy whose contrast was changed", () => expect(comparePanels(prep(A), prep(map(A, (x, y) => [x, y], (v) => 30 + v * 0.75), 1))).not.toBeNull());
  it("says nothing about different pictures", () => { for (let k = 2; k < 9; k++) expect(comparePanels(prep(A), prep(field(k * 977), 1))).toBeNull(); });
  it("says nothing about blank pictures", () => { const b = map(A, () => [0, 0]); expect(comparePanels(prep(b), prep(map(b, (x, y) => [x, y]), 1))).toBeNull(); });
});

describe("splitting", () => {
  const page = (W: number, H: number): Rgba => ({ w: W, h: H, d: new Uint8ClampedArray(W * H * 4).fill(255) });
  const paste = (p: Rgba, im: Rgba, x0: number, y0: number) => { for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) for (let c = 0; c < 4; c++) p.d[((y + y0) * p.w + x + x0) * 4 + c] = im.d[(y * im.w + x) * 4 + c]; };
  it("finds four pictures on white", () => { const p = page(600, 600); [[30, 30], [330, 30], [30, 330], [330, 330]].forEach(([x, y], k) => paste(p, field(50 + k), x, y)); expect(splitFigure(p)).toHaveLength(4); });
  it("finds nothing on a blank page", () => expect(splitFigure(page(400, 300))).toEqual([]));
});

const box = (x: number): PanelBox => ({ x, y: 0, w: 50, h: 50, kind: "photo" });
const m = { score: 1, verdict: "check", t: [1, 0, 0, 0, 1, 0], areaA: box(0), areaB: box(0), rotation: 90, mirror: true, zoom: 1.5, overlap: 1, agree: 1, blocks: { cols: 1, rows: 1, ok: Int8Array.of(1) }, feats: [] } as Pair["m"];
const pair = (a: PanelBox, b: PanelBox): Pair => ({ key: `${a.x}-${b.x}`, fa: 0, fb: 0, a, b, na: 1, nb: 2, ba: a, bb: b, m });
describe("results", () => {
  it("groups four or more panels that all look alike", () => { const [a, b, c, d, e, f] = [0, 1, 2, 3, 4, 5].map(box); expect(crowds([pair(a, b), pair(b, c), pair(c, d), pair(e, f)])).toHaveLength(1); expect(crowds([pair(a, b), pair(b, c)])).toHaveLength(0); });
  it("describes a change in words", () => expect(facts(m)).toEqual(["mirrored", "turned 90°", "1.50× larger"]));
  it("never lets a file name or note run as code in the report", () => {
    const evil = `<img src=x onerror="alert(1)">`, fig = { id: 0, name: evil, boxes: [box(0), box(1)] } as unknown as Fig, html = report([fig], [{ ...pair(box(0), box(1)), choice: "purpose", note: evil }], { total: 1, missed: [evil] }, new Date(0), () => "data:,");
    expect(html).not.toContain(evil); expect(html).toContain(esc(evil)); expect(html).toContain("not proof"); expect(html).not.toMatch(/fraud|misconduct/i);
  });
});
