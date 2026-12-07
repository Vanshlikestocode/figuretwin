import type { Match, Panel } from "../engine/match";
import type { Found } from "./slide";

/** Turn the engine's A-to-B map (pixels, y down) into the pose that lays tile B over tile A (tile widths, y up). */
export function poseOf(m: Match, a: Panel, b: Panel, size: number): Found {
  const [p, q, , r, s] = m.t, det = p * s - q * r;
  const cx = m.t[2] + b.box.x - p * a.box.x - q * a.box.y, cy = m.t[5] + b.box.y - r * a.box.x - s * a.box.y; // in whole-tile pixels
  const I = [s / det, -q / det, -r / det, p / det]; // B -> A
  const L = [I[0], -I[1], -I[2], I[3]]; // y flipped
  const mirror = det < 0, l0 = mirror ? -L[0] : L[0], rot = (Math.atan2(L[2], l0) * 180) / Math.PI;
  const dx = size / 2 - cx, dy = size / 2 - cy, ax = I[0] * dx + I[1] * dy, ay = I[2] * dx + I[3] * dy;
  return { rotation: rot, mirror, zoom: Math.sqrt(Math.abs(det)), cx: ax / size - 0.5, cy: 0.5 - ay / size };
}
/** The engine's agreement blocks, resampled to the 16 x 16 grid the scene draws. */
export function cellsOf(m: Match, a: Panel, size: number): number[] {
  const { cols, rows, ok } = m.blocks, out: number[] = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const u = ((x + 0.5) / 16 * size - a.box.x) / a.box.w, v = ((y + 0.5) / 16 * size - a.box.y) / a.box.h;
    out.push(u < 0 || v < 0 || u >= 1 || v >= 1 ? 0 : ok[Math.floor(v * rows) * cols + Math.floor(u * cols)] === 1 ? 1 : 0);
  }
  return out;
}
