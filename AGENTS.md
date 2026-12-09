# AGENTS.md — RuleSieve Workspace Rules

## Project Identity & Active Skills
- **App Name:** RuleSieve (`rule-sieve.pages.dev` + `cli/rulesieve.mjs`)
- **Required Design Skill:** Use `gemini-frontend-design` for all UI, layout, typography, copy, and visual QA updates to `index.html`.
- **Architecture:** Dual-surface open-sourceable tool:
  1. **Web App (`index.html`):** Single-file vanilla HTML5/CSS3/ES6+ JS on Cloudflare Pages. Hosts the **Public OSS Agent-Rules Leaderboard**, interactive rule-pruning workbench, and PNG score-card generator. Zero build step.
  2. **Local CLI (`cli/rulesieve.mjs`):** Zero-dependency single-file Node.js ES module (`node:fs`, `node:path`, `node:child_process`). Reads real repo configs (`package.json`, ESLint, Biome, `tsconfig.json`), generates repo-accurate checks, verifies failing examples against the local linter, and exports runnable eval suites.
  3. **Pro API (`functions/api/pro/[[route]].js`):** Zero-dependency Cloudflare Pages Function handling Stripe Checkout, HMAC-signed `RSPRO-1` license keys, email/key restore, gated Pro CI & Eval Pack bundle generation, and optional hosted A/B evals.

## Hard Stack Constraints
- **Frontend:** Single-file `index.html`, CDNs limited to `GSAP 3`, `JSZip`, `Cloudflare Web Analytics`. Stripe meets Apple meets Airbnb gallery-light aesthetic.
- **CLI & Edge API:** Pure Node.js built-ins (`>=18`) / Web standard APIs only. Zero `node_modules` required to run.
- **Monetization:** Stripe Checkout via `/api/pro/checkout` (with optional Payment Link fallback) for the **Pro CI & Eval Pack** (GitHub Action workflow + auto-PR script + Parallax multi-run eval harness).
- **Copy Hygiene:** Sentence case, zero em-dashes or spaced en-dashes in UI strings, no decorative eyebrow kickers or hero stat strips.
