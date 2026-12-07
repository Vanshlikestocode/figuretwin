import { expect, it } from "vitest";
import { poseOf } from "../src/scene/pose";
import type { Match, Panel } from "../src/engine/match";

const P = (x = 0, y = 0) => ({ box: { x, y, w: 100, h: 100 } }) as Panel;
// where does the pose put a B pixel, as an A pixel? (mesh: scale, turn, mirror, shift; y up)
function place(f: ReturnType<typeof poseOf>, bx: number, by: number, size: number) {
  const lx = (bx / size - 0.5) / f.zoom, ly = (0.5 - by / size) / f.zoom, r = (f.rotation * Math.PI) / 180;
  const X = Math.cos(r) * lx - Math.sin(r) * ly, Y = Math.sin(r) * lx + Math.cos(r) * ly; // three.js Euler XYZ: z first, then y
  return [((f.mirror ? -X : X) + f.cx + 0.5) * size, (0.5 - (Y + f.cy)) * size];
}
it.each([
  ["turn", [0, -1, 100, 1, 0, 5]], ["mirror", [-1, 0, 100, 0, 1, 0]], ["flip", [1, 0, 3, 0, -1, 90]], ["tilt and scale", [1.1, -0.4, 10, 0.4, 1.1, -7]], ["mirrored tilt", [0.8, 0.5, 4, 0.5, -0.8, 60]],
])("lays B exactly over A: %s", (_, t) => {
  const f = poseOf({ t } as unknown as Match, P(), P(), 100);
  for (const [ax, ay] of [[10, 20], [80, 33], [50, 90]]) {
    const [x, y] = place(f, t[0] * ax + t[1] * ay + t[2], t[3] * ax + t[4] * ay + t[5], 100);
    expect(x).toBeCloseTo(ax, 4); expect(y).toBeCloseTo(ay, 4);
  }
});
