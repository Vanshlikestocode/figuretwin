import type { Box, Rgba } from "../engine/image";

export interface Page { name: string; img: Rgba; blank: Box[]; from: number } // from: the file's own long side, before we capped it
export const LONG = 2000, MAX_PAGES = 60, MAX_BYTES = 300e6;
export class FileTrouble extends Error {}

function canvasOf(w: number, h: number) { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); if (!x) throw new FileTrouble("Your browser has run out of memory for pictures. Close some tabs and try again."); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); return { c, x }; }
function paint(src: CanvasImageSource, sw: number, sh: number): Rgba {
  if (sw * sh > 250e6) throw new FileTrouble("is over 250 megapixels. Save a smaller copy");
  const k = Math.min(1, LONG / Math.max(sw, sh)), w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k)), { x } = canvasOf(w, h);
  x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, w, h); return { w, h, d: x.getImageData(0, 0, w, h).data };
}

async function pdf(file: File, room: number): Promise<Page[]> {
  const lib = await import("pdfjs-dist"); lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc; try { doc = await task.promise; } catch (e) { throw new FileTrouble(e instanceof Error && e.name === "PasswordException" ? "needs a password. Save a copy without one" : "isn't a PDF we can open"); }
  const out: Page[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, room); n++) {
    const page = await doc.getPage(n), one = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: LONG / Math.max(one.width, one.height) }), { c, x } = canvasOf(Math.round(vp.width), Math.round(vp.height));
    await page.render({ canvas: c, canvasContext: x, viewport: vp }).promise;
    const blank: Box[] = []; // the page's own words are not pictures
    for (const t of (await page.getTextContent()).items) {
      if (!("str" in t) || !t.str.trim()) continue;
      const [a, b, e, f] = [t.transform[0], t.transform[1], t.transform[4], t.transform[5]], len = Math.hypot(a, b) || 1, ux = a / len, uy = b / len, hgt = t.height || len;
      const P = [[0, -0.25], [t.width, -0.25], [0, 1], [t.width, 1]].map(([u, v]) => vp.convertToViewportPoint(e + ux * u - uy * v * hgt, f + uy * u + ux * v * hgt)), X = P.map((p) => p[0]), Y = P.map((p) => p[1]);
      blank.push({ x: Math.min(...X), y: Math.min(...Y), w: Math.max(...X) - Math.min(...X), h: Math.max(...Y) - Math.min(...Y) });
    }
    out.push({ name: `${file.name}, page ${n}`, img: { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data }, blank, from: LONG });
    c.width = c.height = 0; page.cleanup();
  }
  await task.destroy(); return out;
}

async function tiff(file: File, room: number): Promise<Page[]> {
  const UTIF = (await import("utif2")).default ?? (await import("utif2")), buf = await file.arrayBuffer();
  try {
    const all = UTIF.decode(buf), out: Page[] = [];
    for (const [i, d] of all.slice(0, room).entries()) {
      UTIF.decodeImage(buf, d); if (!d.width || !d.height || d.width * d.height > 250e6) continue;
      const { c, x } = canvasOf(d.width, d.height); x.putImageData(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(d)), d.width, d.height), 0, 0);
      out.push({ name: all.length > 1 ? `${file.name}, image ${i + 1}` : file.name, img: paint(c, d.width, d.height), blank: [], from: Math.max(d.width, d.height) }); c.width = c.height = 0;
    }
    if (out.length) return out;
  } catch { /* falls through */ }
  throw new FileTrouble("is a kind of TIFF we can't read. Save it as PNG");
}

/** Everything happens in this tab: nothing is sent anywhere. */
export async function decode(file: File, room: number): Promise<Page[]> {
  if (file.size > MAX_BYTES) throw new FileTrouble("is over 300 MB. Save a smaller copy");
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer()), is = (...b: number[]) => b.every((v, i) => head[i] === v); // trust the bytes, not the name
  if (is(0x25, 0x50, 0x44, 0x46)) return pdf(file, room);
  if (is(0x49, 0x49, 0x2a) || is(0x4d, 0x4d, 0, 0x2a)) return tiff(file, room);
  if (file.type === "image/svg+xml") throw new FileTrouble("is an SVG. Export it as PNG or PDF");
  let bmp: ImageBitmap; try { bmp = await createImageBitmap(file); } catch { throw new FileTrouble("isn't a picture or PDF we can open"); }
  try { return [{ name: file.name, img: paint(bmp, bmp.width, bmp.height), blank: [], from: Math.max(bmp.width, bmp.height) }]; } finally { bmp.close(); }
}
