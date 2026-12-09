# PLAN.md — Phased Build Roadmap

## Phase 1: `gemini-frontend-design` Workbench, Local Engine & Direct Manipulation
- [x] Build single-file `index.html` implementing all 5 dimensions of `gemini-frontend-design` and `DESIGN.md`.
- [x] Implement `?repo=` URL auto-loader, tactile drag-and-drop reader, and 3 sample presets.
- [x] Build local zero-key rule classifier (`IMPORT_BOUNDARY`, `TYPE_CHECK`, `BAN_RULE`, `STYLE_LINT`, `JUDGMENT`) + deterministic ESLint/Biome/ripgrep check & failing example generator.
- [x] Wire GSAP 3 animated interactivity: live rule-state toggles (real-time tweening of ratio bar, token counter, and percentile), staggered tab filtering, and tactile copy feedback.

## Phase 2: Built-In Flywheel & Network Effect Modules
- [x] **README Badge Generator:** Live-updating shields.io Markdown badge synced to current pruned score, linking to `https://rule-sieve.pages.dev/?repo=<current_repo>`.
- [x] **Viral Score Card PNG:** Client-side HTML5 `<canvas>` renderer exporting a 1200x630 shareable audit card.
- [x] **Community Rule Registry & Benchmark Percentile:** Initial seed percentiles + opt-in "Share anonymized rule patterns" action.

## Phase 3: BYOK Fallback Chain, Animated A/B Evals & Stripe Pro Unlock
- [x] Add BYOK modal (`localStorage` keys for Gemini, Groq, optional CF Worker AI) with live connection test.
- [x] Wire `callAI()` fallback chain (`Gemini -> Groq -> CF Workers AI`) for Deep Scan + animated With/Without A/B Eval diff reveal & delta meter (1 free eval gate).
- [x] Wire Stripe Payment Link redirect (`?unlocked=true&session_id=...`) -> unlock unlimited evals, animated SVG score-history sparkline, and **JSZip Pro Bundle** (`AGENTS.cleaned.md`, lint configs, `.patch`, `parallax-eval.json`).

## Phase 4: Full-Dimension `gemini-frontend-design` Critique & Deploy
- [x] Audit `index.html` in the browser tool at `1440px` and `390px` across all 5 `gemini-frontend-design` dimensions (hierarchy, typography/copy hygiene, layout, accessibility/focus, state completeness) + `prefers-reduced-motion`.
- [x] Verify live rule-toggle tweening, `?repo=` auto-audit, PNG score card download, `?unlocked=true&session_id=test` unlock, and JSZip export.
- [x] Deploy to Cloudflare Pages (`rule-sieve.pages.dev`).
