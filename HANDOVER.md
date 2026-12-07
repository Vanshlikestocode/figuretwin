# Handover (8 December 2026)

At the review gate. Nothing committed, pushed or deployed. Read `review/NOTES.md`.

- Run: `npm run dev`, http://localhost:3914 (`/check?demo=1` for the app).
- Engine is frozen: the held-out test has been run once (`bench/data/papers-hires-test.json`, published as `src/data/bench.json`). Changing `src/engine` makes that number stale, and the test papers must not be tuned on.
- `bench/crops.mjs`, `show.mjs`, `splitview.mjs` are private looks at real papers: never publish their output.
- After review: e2e, accessibility, hostile files, security scan, independent review, then ask the user about GitHub, Vercel and the name.
