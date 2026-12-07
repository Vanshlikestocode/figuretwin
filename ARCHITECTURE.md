# Architecture
A static Next.js site. No server code, no accounts, no analytics. The Content-Security-Policy only allows connections to the site itself.

    file -> decode (canvas / utif2 / pdf.js) -> split.ts -> prepPanel (grey, SIFT) -> every pair -> match -> report.html

- `src/engine/` is plain TypeScript with no browser calls, so **the benchmark and the website run the same code**.
  - `split.ts` panels from white space, rules and seams; tells photo / blot-like grey / drawn.
  - `sift.ts` keypoints, plus the descriptor each would have in a mirror.
  - `match.ts` proposes alignments (keypoints; the 8 whole-panel turns and flips), tightens the fit, then asks block by block whether the pictures agree. `model.ts` turns that evidence into a score.
- Browser: one worker prepares, up to four compare. Files stay in memory and are gone when the tab closes.
- `bench/` downloads CC BY papers, splits them **by paper**, plants duplicates with a different image library, fits on train, reports on test. The paper list and per-paper results are never published: some untouched papers will really contain repeats.
