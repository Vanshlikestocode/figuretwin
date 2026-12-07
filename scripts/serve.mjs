// Serves the production export with the same headers as vercel.json, for browser tests.
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, normalize } from "node:path";
const headers = Object.fromEntries(JSON.parse(readFileSync("vercel.json")).headers[0].headers.map((h) => [h.key, h.value]));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon", ".mjs": "text/javascript", ".wasm": "application/wasm", ".jpg": "image/jpeg", ".txt": "text/plain" };
createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/\/$/, "");
  const file = [path, `${path}.html`, `${path}/index.html`].map((p) => join("out", p)).find((p) => existsSync(p) && statSync(p).isFile());
  res.writeHead(file ? 200 : 404, { ...headers, "Cache-Control": path.startsWith("/_next/static") ? "public, max-age=31536000, immutable" : path.startsWith("/pdf") ? "public, max-age=86400" : "public, max-age=0, must-revalidate", "Content-Type": TYPES[extname(file ?? "x.html")] ?? "application/octet-stream" });
  res.end(readFileSync(file ?? "out/404.html"));
}).listen(3924, "127.0.0.1", () => console.log("http://127.0.0.1:3924"));
