import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import sharp from "sharp";
import fs from "node:fs";
import { jpeg, pdf } from "./files";

const liver = "public/demo/liver.jpg", blots = "public/demo/blots.jpg";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, baseURL }) => {
  const bad: string[] = []; errors.set(page, bad);
  page.on("pageerror", (e) => bad.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|violates/.test(m.text())) bad.push(m.text()); });
  page.on("request", (r) => { if (!/^(data|blob):/.test(r.url()) && new URL(r.url()).origin !== new URL(baseURL!).origin) bad.push(`left this site: ${r.url()}`); if (!["GET", "HEAD"].includes(r.method()) || r.postData()) bad.push(`sent something: ${r.url()}`); });
});
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]));
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
const axe = async (page: Page) => expect((await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target + " " + n.failureSummary?.slice(0, 160)).slice(0, 3).join(" | ")}`)).toEqual([]);
const give = (page: Page, files: Parameters<ReturnType<Page["locator"]>["setInputFiles"]>[0]) => page.getByLabel("Choose figures").setInputFiles(files);
const demo = async (page: Page) => { await page.goto("/check?demo=1"); await expect(page.getByRole("heading", { name: "to check" })).toBeVisible({ timeout: 60000 }); };
const card = (page: Page) => page.locator("aside li button");

test("landing: find the twin, scroll the story, no overflow", async ({ page }) => {
  await page.goto("/"); await fits(page);
  await page.getByRole("button", { name: "Find it for me" }).click();
  await expect(page.getByRole("heading", { name: "There it is." })).toBeVisible({ timeout: 30000 }); await expect(page.getByText(/compared \d+ pairs/)).toBeVisible();
  await page.waitForTimeout(2500); await axe(page);
  await page.evaluate(() => document.querySelector("#proof")!.scrollIntoView()); await page.waitForTimeout(2500); await fits(page); await axe(page);
  await page.evaluate(() => document.querySelector("#yours")!.scrollIntoView()); await page.waitForTimeout(800); await axe(page);
});

test("landing: the game works from the keyboard", async ({ page }) => {
  await page.goto("/"); const tiles = page.getByRole("button", { name: /^Picture \d+/ }); await expect(tiles.first()).toBeAttached({ timeout: 20000 });
  await tiles.nth(0).focus(); await page.keyboard.press("Enter"); await expect(tiles.nth(0)).toHaveAttribute("aria-pressed", "true");
  await tiles.nth(1).focus(); await page.keyboard.press("Enter");
  await expect(page.getByText(/Different tissue|You found it/).first()).toBeVisible({ timeout: 15000 });
});

test("landing: reduced motion", async ({ browser, baseURL }) => {
  const c = await browser.newContext({ reducedMotion: "reduce", baseURL }), p = await c.newPage(); await p.goto("/"); await p.getByRole("button", { name: "Find it for me" }).click(); await expect(p.getByRole("heading", { name: "There it is." })).toBeVisible({ timeout: 30000 }); await c.close();
});

test("landing: no WebGL still offers the demo", async ({ page }) => {
  await page.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...a: unknown[]) { return /webgl/.test(k) ? null : (g as (...x: unknown[]) => unknown).call(this, k, ...a); } as typeof g; });
  await page.goto("/"); await page.getByRole("link", { name: "Try the demo" }).click(); await expect(page.getByRole("heading", { name: "to check" })).toBeVisible({ timeout: 60000 });
});

test("demo: finds the planted repeats, decide by keyboard, save the report", async ({ page }) => {
  await demo(page); await expect(card(page)).toHaveCount(3); await fits(page); await page.waitForTimeout(800); await axe(page);
  await card(page).first().focus(); await page.keyboard.press("Enter");
  const dlg = page.getByRole("dialog"); await expect(dlg).toBeVisible(); await page.waitForTimeout(2800); await axe(page);
  await page.keyboard.press("1"); await expect(dlg.getByRole("button", { name: /Fix this/ })).toHaveAttribute("aria-pressed", "true");
  await dlg.getByRole("button", { name: "Difference" }).click(); await expect(dlg.getByText("Black means identical.")).toBeVisible();
  await dlg.getByRole("button", { name: "Next pair" }).click(); await expect(dlg.getByText("2 of 3")).toBeVisible(); await expect(dlg.getByRole("button", { name: "Next pair" })).toBeFocused(); await page.keyboard.press("2"); await expect(dlg.getByLabel(/Say so in the legend/)).not.toHaveValue("");
  await dlg.getByLabel(/Say so in the legend/).fill("<img src=x onerror=alert(1)>"); await page.waitForTimeout(600); await axe(page);
  await dlg.getByRole("button", { name: "Next pair" }).click(); await page.keyboard.press("3"); await page.keyboard.press("Escape"); await expect(dlg).toBeHidden(); await expect(card(page).first()).toBeFocused();
  await expect(page.getByRole("heading", { name: "All decided" })).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save report" }).click()]);
  expect(d.suggestedFilename()).toMatch(/^figure-check-\d{4}-\d\d-\d\d\.html$/); const html = fs.readFileSync((await d.path())!, "utf8");
  expect(html).toContain("This is not proof"); expect(html).toContain("To fix (1)"); expect(html).toContain("Same on purpose (1)"); expect(html).toContain("Not the same (1)"); expect(html).not.toContain("<img src=x"); expect(html).not.toMatch(/fraud|misconduct|https?:/i);
});

test("editor: add, move, undo and delete a panel by keyboard, then re-check", async ({ page }) => {
  await demo(page); await card(page).first().click(); await page.keyboard.press("1"); await page.keyboard.press("Escape"); await page.getByRole("button", { name: /\d+ panels/ }).first().click(); const dlg = page.getByRole("dialog"), h = dlg.getByRole("heading"), before = parseInt((await h.textContent())!); await axe(page); await fits(page);
  await dlg.getByRole("button", { name: "Add" }).click(); await expect(h).toHaveText(`${before + 1} panels`);
  const last = dlg.getByRole("button", { name: `Panel ${before + 1}.` }), x = await last.getAttribute("x"); await last.focus(); await page.keyboard.press("ArrowRight"); expect(await last.getAttribute("x")).not.toBe(x);
  await dlg.getByRole("button", { name: "Undo" }).click(); expect(await last.getAttribute("x")).toBe(x); await last.focus(); await page.keyboard.press("Delete"); await expect(h).toHaveText(`${before} panels`);
  await dlg.getByRole("button", { name: "Save and re-check" }).click(); await expect(dlg).toBeHidden(); await expect(page.getByRole("heading", { name: "2 to check" })).toBeVisible({ timeout: 60000 }); // the decision outlives the re-check
});

test("a whole PDF: words skipped, the repeat found", async ({ page }) => {
  await page.goto("/check"); await give(page, { name: "paper.pdf", mimeType: "application/pdf", buffer: pdf([null, await jpeg(liver), null]) });
  await expect(page.getByRole("heading", { name: "to check" })).toBeVisible({ timeout: 60000 }); await expect(page.locator("figure")).toHaveCount(1); await expect(page.getByText("paper.pdf, page 2").first()).toBeVisible();
});

test("JPEG 2000 pictures inside a PDF are read", async ({ page }) => {
  await page.goto("/check"); await give(page, "e2e/fixtures/jpeg2000.pdf"); await expect(page.getByRole("heading", { name: "to check" })).toBeVisible({ timeout: 60000 });
});

test("TIFF: plain, LZW, 16-bit and CMYK", async ({ page }) => {
  await page.goto("/check"); const s = sharp(liver);
  await give(page, [
    { name: "plain.tif", mimeType: "image/tiff", buffer: await s.clone().tiff({ compression: "none" }).toBuffer() },
    { name: "lzw.tif", mimeType: "", buffer: await s.clone().tiff({ compression: "lzw" }).toBuffer() },
    { name: "sixteen.tif", mimeType: "image/tiff", buffer: await s.clone().toColourspace("rgb16").tiff({ compression: "none" }).toBuffer() },
    { name: "cmyk.tif", mimeType: "image/tiff", buffer: await s.clone().toColourspace("cmyk").tiff({ compression: "lzw" }).toBuffer() },
  ]);
  await expect(page.locator("figure")).toHaveCount(4, { timeout: 60000 }); await expect(page.getByRole("heading", { name: "to check" })).toBeVisible({ timeout: 90000 });
  const boxes = await page.locator("figure button").allTextContents(); expect(new Set(boxes).size).toBe(1); // every version splits the same way
});

test("hostile files are refused in plain words, the good one still gets checked, and the report says so", async ({ page }) => {
  await page.goto("/check"); const cut = fs.readFileSync(liver).subarray(0, 900);
  await give(page, [
    { name: "empty.png", mimeType: "image/png", buffer: Buffer.alloc(0) }, { name: "cut.jpg", mimeType: "image/jpeg", buffer: cut }, { name: "junk.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 nonsense") },
    { name: "junk.tif", mimeType: "image/tiff", buffer: Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0]), Buffer.alloc(40, 255)]) }, { name: "pic.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') },
    { name: "<img src=x onerror=alert(1)>.png", mimeType: "image/png", buffer: Buffer.from("not a picture") }, { name: `${"long".repeat(50)}.docx`, mimeType: "", buffer: Buffer.from("PK") },
    { name: "really-a-jpeg.txt", mimeType: "text/plain", buffer: fs.readFileSync(liver) },
  ]);
  await expect(page.getByRole("heading", { name: "to check" })).toBeVisible({ timeout: 60000 }); await expect(page.locator("main figure")).toHaveCount(1);
  const note = page.getByRole("alert").filter({ hasText: "empty.png" }); await expect(note.locator("li")).toHaveCount(7); await fits(page); await axe(page);
  await note.getByRole("button", { name: "Close" }).click(); await expect(page.getByText("Not checked")).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save report" }).click()]), html = fs.readFileSync((await d.path())!, "utf8"); expect(html).toContain("Not checked"); expect(html).toContain("junk.pdf"); expect(html).not.toContain("<img src=x");
});

test("only bad files: back to the start with the reason", async ({ page }) => {
  await page.goto("/check"); await give(page, { name: "x.png", mimeType: "image/png", buffer: Buffer.from("no") }); await expect(page.getByText("x.png isn't a picture or PDF we can open.")).toBeVisible(); await expect(page.getByRole("heading", { name: "Drop your figures." })).toBeVisible();
});

test("nothing to compare is never called clean", async ({ page }) => {
  await page.goto("/check"); await give(page, { name: "white.png", mimeType: "image/png", buffer: await sharp({ create: { width: 900, height: 700, channels: 3, background: "#fff" } }).png().toBuffer() });
  await expect(page.getByRole("heading", { name: "Nothing to compare" })).toBeVisible({ timeout: 30000 }); await expect(page.getByText("No look-alikes found")).toHaveCount(0); await expect(page.getByRole("button", { name: "Save report" })).toBeDisabled();
});

test("a crashed check is never called clean, and can be tried again", async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as { crash: boolean }; w.crash = true; const W = Worker.prototype.postMessage; Worker.prototype.postMessage = function (this: Worker, ...a: unknown[]) { const m = a[0] as { ask?: { do: string } }; if (w.crash && m.ask?.do === "pairs") { this.dispatchEvent(new ErrorEvent("error")); return; } return (W as (...x: unknown[]) => void).apply(this, a); } as typeof W; });
  await page.goto("/check"); await give(page, liver); await expect(page.getByRole("heading", { name: "The check didn't finish" })).toBeVisible({ timeout: 60000 }); await expect(page.getByRole("button", { name: "Save report" })).toBeDisabled();
  await page.evaluate(() => { (window as unknown as { crash: boolean }).crash = false; }); await page.getByRole("button", { name: "Try again" }).click(); await expect(page.getByRole("heading", { name: "to check" })).toBeVisible({ timeout: 60000 });
});

test("files added while others are being read all get checked; none mix with the demo", async ({ page }) => {
  await demo(page); await page.getByRole("button", { name: "Use my figures" }).click();
  await give(page, [liver, blots]); await give(page, "public/demo/cells.jpg"); await expect(page.getByRole("heading", { name: "3 to check" })).toBeVisible({ timeout: 60000 }); await expect(page.locator("main figure")).toHaveCount(3); await expect(page.getByText(/made-up figure/)).toHaveCount(0);
});

test("a huge picture and a 70-figure PDF don't break it", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "once is enough"); test.setTimeout(900000);
  await page.goto("/check"); const small = await sharp(liver).resize(700).jpeg().toBuffer({ resolveWithObject: true }), p = { bytes: small.data, w: small.info.width, h: small.info.height, filter: "DCTDecode" as const };
  const big = info.outputPath("poster.jpg"); await sharp(liver).resize(12000, 9000, { fit: "fill" }).jpeg().toFile(big); await give(page, big); await expect(page.locator("main figure")).toHaveCount(1, { timeout: 60000 }); await give(page, [{ name: "thesis.pdf", mimeType: "application/pdf", buffer: pdf(Array.from({ length: 70 }, () => p)) }]);
  await expect(page.getByText(/Stopped at 60 figures, in thesis.pdf/)).toBeVisible({ timeout: 200000 }); await expect(page.getByRole("heading", { name: /to check/ })).toBeVisible({ timeout: 800000 }); // 64,620 pairs, most of them copies: the worst case
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Save report" }).click()]); expect(fs.statSync((await d.path())!).size).toBeLessThan(60e6);
});

test("works with the network off, PDFs included", async ({ page, context }) => {
  await page.goto("/"); await page.waitForLoadState("networkidle"); await page.waitForTimeout(1500); await context.setOffline(true);
  await page.locator("#yours input[type=file]").setInputFiles({ name: "paper.pdf", mimeType: "application/pdf", buffer: pdf([await jpeg(liver)]) });
  await expect(page.getByRole("heading", { name: "to check" })).toBeVisible({ timeout: 60000 }); await expect(page).toHaveURL(/\/check/);
  await give(page, "e2e/fixtures/jpeg2000.pdf"); await expect(page.locator("main figure")).toHaveCount(2, { timeout: 60000 });
});
