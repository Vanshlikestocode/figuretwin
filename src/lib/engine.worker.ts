import { comparePanels, prepPanel, type Match, type Panel } from "../engine/match.ts";
import { splitFigure, type PanelBox } from "../engine/split.ts";
import type { Box, Rgba } from "../engine/image.ts";

export type Ask =
  | { do: "split"; img: Rgba; blank: Box[] }
  | { do: "prep"; img: Rgba; boxes: PanelBox[]; fig: number }
  | { do: "load"; panels: Panel[] }
  | { do: "pairs"; pairs: [number, number][] };
export type Hit = { i: number; j: number; m: Match };

let panels: Panel[] = [];
const scope = self as unknown as { onmessage: (e: MessageEvent<{ id: number; ask: Ask }>) => void; postMessage: (m: unknown) => void };
scope.onmessage = ({ data: { id, ask } }) => {
  try {
    let out: unknown = null;
    if (ask.do === "split") out = splitFigure(ask.img, ask.blank);
    else if (ask.do === "prep") out = ask.boxes.map((b) => prepPanel(ask.img, b, ask.fig));
    else if (ask.do === "load") panels = ask.panels;
    else out = ask.pairs.flatMap(([i, j]): Hit[] => { const m = comparePanels(panels[i], panels[j]); return m ? [{ i, j, m }] : []; });
    scope.postMessage({ id, out });
  } catch (e) { scope.postMessage({ id, error: e instanceof Error ? e.message : String(e) }); }
};
