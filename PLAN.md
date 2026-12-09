# PLAN.md — Pivot Roadmap (Leverage Existing `index.html` + Add CLI)

## Phase 1: Evolve Existing `index.html` into Public OSS Leaderboard + Workbench
- [x] Keep existing rule-pruning simulator, GSAP animations, and Canvas PNG score card in `index.html`.
- [x] Add a **Public OSS Leaderboard** section at the top of the workbench backed by an inline/fetchable `leaderboard.json` dataset (15 real-world OSS repo profiles with Code %, Prompt %, Tokens Wasted/Run, and 1-click "Inspect Audit" loader).
- [x] Replace generic README-badge focus with a **Run Locally on Private Repos** CLI panel (1-click copy command for `cli/rulesieve.mjs` + "Submit Repo to Leaderboard" GitHub PR link).
- [x] Re-frame Pro CTA around the **$29 Pro CI & Eval Pack** (GitHub Action PR gate + Parallax multi-run eval suite) instead of paywalling basic browser copy-paste.

## Phase 2: Build Zero-Dependency Local CLI (`cli/rulesieve.mjs`)
- [x] Create `cli/rulesieve.mjs` using only Node built-ins (`node:fs`, `node:path`, `node:child_process`).
- [x] Auto-detect repo environment: `package.json`, ESLint (flat config vs `.eslintrc`), Biome (`biome.json`), TypeScript (`tsconfig.json`), and rule files (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.cursor/rules/*`).
- [x] Classify rules, generate repo-aware check snippets + temporary failing fixture files, and **execute the local linter** (`npx eslint` / `npx biome`) to confirm each generated check actually catches the failing fixture.
- [x] Output terminal Enforcement Score, `AGENTS.cleaned.md`, verified check files, and a runnable `parallax-eval.json` (3–5 test cases + grading rubric per judgment rule).

## Phase 3: Pro CI Pack & Open-Source Packaging
- [x] Create `pro-pack/` template structure (GitHub Action `rulesieve-guard.yml` that comments on PRs adding lintable rules to `AGENTS.md`, plus `parallax-runner.mjs`).
- [x] Add `LICENSE` (MIT) and a sharp `README.md` featuring the live leaderboard link (`https://rule-sieve.pages.dev/`), CLI quickstart, and Pro CI Pack link.

## Phase 4: Verify & Ship
- [x] Test `cli/rulesieve.mjs` against `rule-sieve` and a sample JS/TS repo.
- [x] Run `gemini-frontend-design` browser audit on updated `index.html` at `1440px` and `390px`.
- [x] Push to `iggym/rule-sieve` -> auto-deploys to `rule-sieve.pages.dev`.

## Phase 5: Complete Monetization & v1.0 Ship
- [x] Add Cloudflare Pages Function (`functions/api/pro/[[route]].js`) for Stripe Checkout, HMAC-signed `RSPRO-1` license keys, email/key restore, gated Pro CI pack bundle generation, and optional hosted A/B evals.
- [x] Remove unpaid public `pro-pack/` templates from the repo and generate them server-side behind license verification (`rulesieve-guard.yml`, `rulesieve-autopr.yml`, `scripts/rulesieve-autopr.mjs`, `scripts/parallax-runner.mjs`, `scripts/install-pro-pack.mjs`).
- [x] Align web and CLI `parallax-eval.json` schemas (`rules[]`) and add `--leaderboard-entry` to `cli/rulesieve.mjs`.
- [x] Add zero-dependency smoke test (`test/smoke.mjs`) and comprehensive `README.md`.
