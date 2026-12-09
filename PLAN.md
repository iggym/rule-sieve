# PLAN.md — Phased Build Roadmap

## Phase 1: `gemini-frontend-design` Workbench & Local Deterministic Engine
- [x] Build single-file `index.html` strictly adhering to `DESIGN.md` and `gemini-frontend-design` skill rules.
- [x] Implement URL query auto-loader (`?repo=owner/repo/blob/main/CLAUDE.md`), drag-and-drop reader, and 3 sample presets.
- [x] Build local zero-key rule classifier (`IMPORT_BOUNDARY`, `TYPE_CHECK`, `BAN_RULE`, `STYLE_LINT`, `JUDGMENT`) + deterministic ESLint/Biome/ripgrep check & failing example generator.
- [x] Render asymmetric results stage with GSAP-animated ratio bar, token-savings calculator, and filterable rule list.

## Phase 2: Built-In Flywheel & Network Effect Modules
- [x] **README Badge Generator:** Dynamic shields.io Markdown badge linking back to `https://rule-sieve.pages.dev/?repo=<current_repo>` with 1-click copy.
- [x] **Viral Score Card PNG:** Client-side HTML5 `<canvas>` renderer exporting a 1200x630 shareable audit card.
- [x] **Community Rule Registry & Benchmark Percentile:** Initial seed percentiles + opt-in "Share anonymized rule patterns" action.

## Phase 3: BYOK Fallback Chain, A/B Evals & Stripe Pro Unlock
- [x] Add BYOK modal (`localStorage` keys for Gemini, Groq, optional CF Worker AI) with live connection test.
- [x] Wire `callAI()` fallback chain (`Gemini -> Groq -> CF Workers AI`) for Deep Scan + With/Without A/B Eval runner (1 free eval gate).
- [x] Wire Stripe Payment Link redirect (`?unlocked=true&session_id=...`) -> unlock unlimited evals, score history sparkline, and **JSZip Pro Bundle** (`AGENTS.cleaned.md`, lint configs, `.patch`, `parallax-eval.json`).

## Phase 4: `gemini-frontend-design` Visual Critique & Deploy
- [x] Run full-page browser visual critique at `1440px` and `390px`.
- [x] Verify `?repo=...` auto-audit, PNG score card download, `?unlocked=true&session_id=test` unlock, and JSZip export.
- [ ] Deploy to Cloudflare Pages (`rule-sieve.pages.dev`).
