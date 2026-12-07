import sharp from "sharp";
/** A PDF with one picture per page, by hand, so the tests need no PDF writer. `bytes: null` is a page of words. */
export function pdf(pages: ({ bytes: Buffer; w: number; h: number; filter: "DCTDecode" | "JPXDecode" } | null)[]): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n")], at: number[] = []; let len = parts[0].length;
  const put = (b: Buffer | string) => { const v = typeof b === "string" ? Buffer.from(b, "latin1") : b; parts.push(v); len += v.length; };
  const obj = (n: number, dict: string, body?: Buffer) => { at[n] = len; put(`${n} 0 obj\n${dict}\n`); if (body) { put("stream\n"); put(body); put("\nendstream\n"); } put("endobj\n"); };
  obj(1, "<</Type/Catalog/Pages 2 0 R>>"); obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 3} 0 R`).join(" ")}]>>`); obj(3, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");
  pages.forEach((p, i) => {
    const n = 4 + i * 3, W = p?.w ?? 600, H = p?.h ?? 800, body = Buffer.from(p ? `q ${W} 0 0 ${H} 0 0 cm /I Do Q` : `BT /F 12 Tf 50 700 Td (Only words on this page, nothing to compare.) Tj ET`);
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents ${n + 1} 0 R/Resources<</Font<</F 3 0 R>>${p ? `/XObject<</I ${n + 2} 0 R>>` : ""}>>>>`); obj(n + 1, `<</Length ${body.length}>>`, body);
    if (p) obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}${p.filter === "DCTDecode" ? "/ColorSpace/DeviceRGB/BitsPerComponent 8" : ""}/Filter/${p.filter}/Length ${p.bytes.length}>>`, p.bytes); else obj(n + 2, "null");
  });
  const x = len, total = at.length; put(`xref\n0 ${total}\n0000000000 65535 f \n${at.slice(1).map((v) => `${String(v).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${total}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return Buffer.concat(parts);
}
export const jpeg = async (file: string) => { const { data, info } = await sharp(file).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true }); return { bytes: data, w: info.width, h: info.height, filter: "DCTDecode" as const }; };
