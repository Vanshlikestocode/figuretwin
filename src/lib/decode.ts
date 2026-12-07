import type { PDFPageProxy } from "pdfjs-dist";
import type { Box, Rgba } from "../engine/image";

export interface Page { name: string; img: Rgba; blank: Box[]; from: number; part?: boolean } // from: the file's own long side, before we capped it. part: one of several in the file
export const LONG = 2000, MAX_PAGES = 60, MAX_BYTES = 300e6;
export class FileTrouble extends Error {}

function canvasOf(w: number, h: number) { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); if (!x) throw new FileTrouble("Your browser has run out of memory for pictures. Close some tabs and try again."); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); return { c, x }; }
function paint(src: CanvasImageSource, sw: number, sh: number): Rgba {
  if (sw * sh > 250e6) throw new FileTrouble("is over 250 megapixels. Save a smaller copy");
  const k = Math.min(1, LONG / Math.max(sw, sh)), w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k)), { x } = canvasOf(w, h);
  x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, w, h); return { w, h, d: x.getImageData(0, 0, w, h).data };
}

const loadPdf = async () => { const lib = await import("pdfjs-dist"); lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString(); return lib; };
/** Fetch the readers early, so the check still works once the wifi is off. */
export const warm = () => { void loadPdf().then((lib) => Promise.all([lib.GlobalWorkerOptions.workerSrc, "/pdf/openjpeg.wasm", "/pdf/jbig2.wasm", "/pdf/qcms_bg.wasm"].map((u) => fetch(u)))).catch(() => {}); void import("utif2").catch(() => {}); };

async function* pdf(file: File): AsyncGenerator<Page> {
  const lib = await loadPdf(), task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: `${location.origin}/pdf/` });
  try {
    let doc; try { doc = await task.promise; } catch (e) { throw new FileTrouble(e instanceof Error && e.name === "PasswordException" ? "needs a password. Save a copy without one" : "isn't a PDF we can open"); }
    for (let n = 1; n <= doc.numPages; n++) {
      let made: Page; try { made = await pdfPage(await doc.getPage(n), `${file.name}, page ${n}`); } catch (e) { if (e instanceof FileTrouble) throw e; throw new FileTrouble(`couldn't be read past page ${n - 1}, so the rest wasn't checked`); }
      yield { ...made, part: doc.numPages > 1 };
    }
  } finally { await task.destroy(); }
}
async function pdfPage(page: PDFPageProxy, name: string): Promise<Page> {
  const one = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: LONG / Math.max(one.width, one.height) }), { c, x } = canvasOf(Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height)));
  await page.render({ canvas: c, canvasContext: x, viewport: vp }).promise;
  const blank: Box[] = []; // the page's own words are not pictures
  for (const t of (await page.getTextContent()).items) {
    if (!("str" in t) || !t.str.trim()) continue;
    const [a, b, e, f] = [t.transform[0], t.transform[1], t.transform[4], t.transform[5]], len = Math.hypot(a, b) || 1, ux = a / len, uy = b / len, hgt = t.height || len;
    const P = [[0, -0.25], [t.width, -0.25], [0, 1], [t.width, 1]].map(([u, v]) => vp.convertToViewportPoint(e + ux * u - uy * v * hgt, f + uy * u + ux * v * hgt)), X = P.map((p) => p[0]), Y = P.map((p) => p[1]);
    blank.push({ x: Math.min(...X), y: Math.min(...Y), w: Math.max(...X) - Math.min(...X), h: Math.max(...Y) - Math.min(...Y) });
  }
  const img = { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data };
  c.width = c.height = 0; page.cleanup(); return { name, img, blank, from: LONG };
}

async function* tiff(file: File): AsyncGenerator<Page> {
  const UTIF = (await import("utif2")).default ?? (await import("utif2")), buf = await file.arrayBuffer();
  let all: ReturnType<typeof UTIF.decode> = []; try { all = UTIF.decode(buf); } catch { /* reported below */ }
  let read = 0;
  for (const [i, d] of all.entries()) {
    let page: Page;
    try {
      UTIF.decodeImage(buf, d); if (!d.width || !d.height || d.width * d.height > 250e6 || !(d.data as Uint8Array | undefined)?.some((v) => v)) continue; // all zero: a compression it can't read
      const { c, x } = canvasOf(d.width, d.height); x.putImageData(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(d)), d.width, d.height), 0, 0);
      page = { name: all.length > 1 ? `${file.name}, image ${i + 1}` : file.name, img: paint(c, d.width, d.height), blank: [], from: Math.max(d.width, d.height) }; c.width = c.height = 0;
    } catch { continue; }
    read++; yield page;
  }
  if (!read) throw new FileTrouble("is a kind of TIFF we can't read. Save it as PNG");
  if (read < all.length) throw new FileTrouble(`has ${all.length} images, and we could only read ${read}`);
}

/** Everything happens in this tab: nothing is sent anywhere. */
export async function* decode(file: File): AsyncGenerator<Page> {
  if (file.size > MAX_BYTES) throw new FileTrouble("is over 300 MB. Save a smaller copy");
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer()), is = (...b: number[]) => b.every((v, i) => head[i] === v); // trust the bytes, not the name
  if (is(0x25, 0x50, 0x44, 0x46)) return yield* pdf(file);
  if (is(0x49, 0x49, 0x2a) || is(0x4d, 0x4d, 0, 0x2a)) return yield* tiff(file);
  if (file.type === "image/svg+xml") throw new FileTrouble("is an SVG. Export it as PNG or PDF");
  let bmp: ImageBitmap; try { bmp = await createImageBitmap(file); } catch { throw new FileTrouble("isn't a picture or PDF we can open"); }
  try { yield { name: file.name, img: paint(bmp, bmp.width, bmp.height), blank: [], from: Math.max(bmp.width, bmp.height) }; } finally { bmp.close(); }
}
