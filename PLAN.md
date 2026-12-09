# PLAN.md — Pivot Roadmap (Leverage Existing `index.html` + Add CLI)

## Phase 1: Evolve Existing `index.html` into Public OSS Leaderboard + Workbench
- [ ] Keep existing rule-pruning simulator, GSAP animations, and Canvas PNG score card in `index.html`.
- [ ] Add a **Public OSS Leaderboard** section at the top of the workbench backed by an inline/fetchable `leaderboard.json` dataset (15 real-world OSS repo profiles with Code %, Prompt %, Tokens Wasted/Run, and 1-click "Inspect Audit" loader).
- [ ] Replace generic README-badge focus with a **Run Locally on Private Repos** CLI panel (1-click copy command for `cli/rulesieve.mjs` + "Submit Repo to Leaderboard" GitHub PR link).
- [ ] Re-frame Pro CTA around the **$29 Pro CI & Eval Pack** (GitHub Action PR gate + Parallax multi-run eval suite) instead of paywalling basic browser copy-paste.

## Phase 2: Build Zero-Dependency Local CLI (`cli/rulesieve.mjs`)
- [ ] Create `cli/rulesieve.mjs` using only Node built-ins (`node:fs`, `node:path`, `node:child_process`).
- [ ] Auto-detect repo environment: `package.json`, ESLint (flat config vs `.eslintrc`), Biome (`biome.json`), TypeScript (`tsconfig.json`), and rule files (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.cursor/rules/*`).
- [ ] Classify rules, generate repo-aware check snippets + temporary failing fixture files, and **execute the local linter** (`npx eslint` / `npx biome`) to confirm each generated check actually catches the failing fixture.
- [ ] Output terminal Enforcement Score, `AGENTS.cleaned.md`, verified check files, and a runnable `parallax-eval.json` (3–5 test cases + grading rubric per judgment rule).

## Phase 3: Pro CI Pack & Open-Source Packaging
- [ ] Create `pro-pack/` template structure (GitHub Action `rulesieve-guard.yml` that comments on PRs adding lintable rules to `AGENTS.md`, plus `parallax-runner.mjs`).
- [ ] Add `LICENSE` (MIT) and a sharp `README.md` featuring the live leaderboard link (`https://rule-sieve.pages.dev/`), CLI quickstart, and Pro CI Pack link.

## Phase 4: Verify & Ship
- [ ] Test `cli/rulesieve.mjs` against `~/agy-proj/rule-sieve` and a sample JS/TS repo.
- [ ] Run `gemini-frontend-design` browser audit on updated `index.html` at `1440px` and `390px`.
- [ ] Push to `ignatiusmw/rule-sieve` -> auto-deploys to `rule-sieve.pages.dev`.
