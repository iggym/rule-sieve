# RuleSieve

**Turn agent prompt rules into verified code checks.**

Live Public OSS Leaderboard & Workbench: **[https://rule-sieve.pages.dev/](https://rule-sieve.pages.dev/)**

RuleSieve audits `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, and `.cursor/rules/*` files to separate deterministic lint checks (which belong in ESLint, Biome, Ruff, or CI) from genuine architectural judgment rules (which belong in lean prompts verified with With/Without A/B evals).

---

## Two Surfaces, Zero Dependencies

### 1. Public OSS Leaderboard & Browser Workbench (`index.html`)
Open **[https://rule-sieve.pages.dev/](https://rule-sieve.pages.dev/)** to:
- Compare **15 widely used open-source repositories** ranked by deterministic Code %, Prompt %, and Tokens Wasted/Run, with 1-click full audit inspection.
- Auto-audit any public GitHub repository via URL parameter:
  ```text
  https://rule-sieve.pages.dev/?repo=vercel/next.js/blob/canary/AGENTS.md
  ```
- Toggle individual rules live between `Enforce in code`, `Keep in prompt`, and `Delete` with real-time ratio bar, sieve flow, token savings, and `1200x630` Canvas PNG score card updates.
- Export a free 7-file cleaned PR bundle (`AGENTS.cleaned.md`, ESLint & Biome configs, CI script, unified patch, `parallax-eval.json`, and README badge).

### 2. Zero-Dependency Local CLI (`cli/rulesieve.mjs`)
Run locally inside any private repository using Node.js `>=18` built-ins only (`node:fs`, `node:path`, `node:child_process`) with **zero cloning and zero `node_modules` required**:

```bash
# Run directly in any private repo over HTTPS (Node >=18, zero npm/git required)
curl -fsSL https://raw.githubusercontent.com/ignatiusmw/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module - --verify

# Audit a specific rule file
curl -fsSL https://raw.githubusercontent.com/ignatiusmw/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module - ./AGENTS.md

# Export cleaned rules, repo-accurate check configs, and runnable parallax-eval.json
curl -fsSL https://raw.githubusercontent.com/ignatiusmw/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module - --verify --out ./rulesieve-out

# Or download once into your repo and run locally
curl -fsSL https://raw.githubusercontent.com/ignatiusmw/rule-sieve/main/cli/rulesieve.mjs -o rulesieve.mjs
node rulesieve.mjs --verify --json --max-code 0
```

**What `cli/rulesieve.mjs` does automatically:**
- Detects `package.json`, ESLint (`eslint.config.*` flat vs `.eslintrc*` legacy), Biome (`biome.json`), TypeScript (`tsconfig.json`), Python/Ruff (`pyproject.toml`), and rule files (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.cursor/rules/*`).
- Generates temporary failing fixtures for every deterministic rule and executes your local linter (`eslint`, `biome`, `ruff`, `rg`, or built-in Node verifier) to prove each check actually catches the violation.
- Outputs `<file>.cleaned.<ext>`, repo-matched linter configs, executable `ci-rulesieve-checks.sh`, and a runnable `parallax-eval.json` (3 domain-tailored test cases + weighted rubric per judgment rule).

---

## Submit Your Repo to the Public Leaderboard

Want to benchmark your open-source repository on **[rule-sieve.pages.dev](https://rule-sieve.pages.dev/)**?

1. Run `curl -fsSL https://raw.githubusercontent.com/ignatiusmw/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module - --verify --json` on your repo's rule file.
2. Open a pull request adding your entry to [`leaderboard.json`](./leaderboard.json) (see [`CONTRIBUTING.md`](./CONTRIBUTING.md) for the exact schema). GitHub Actions validates every leaderboard PR automatically.

---

## Pro CI & Eval Pack ($29 one-time)

Browser audits, PNG score cards, cleaned ZIP exports, and `cli/rulesieve.mjs` are free and MIT-licensed. Teams adopting RuleSieve across pull requests can grab the **Pro CI & Eval Pack** (`pro-pack/`):

- **GitHub Action PR Gate (`pro-pack/rulesieve-guard.yml`):** Automatically audits PRs touching `AGENTS.md` / `CLAUDE.md` / `.cursorrules` and posts an in-place PR comment flagging lintable rules and wasted tokens.
- **Parallax Multi-Run Eval Runner (`pro-pack/parallax-runner.mjs`):** Runs repeated With-Rule vs. Without-Rule A/B trials (`--runs 3`) across every judgment rule in `parallax-eval.json` and outputs `KEEP` / `REFINE` / `DELETE` verdicts with delta scores and standard deviation.
- **Unlimited in-browser A/B evals:** Activated directly via the **Pro CI Pack** button at [https://rule-sieve.pages.dev/](https://rule-sieve.pages.dev/).

See [`pro-pack/README.md`](./pro-pack/README.md) for drop-in CI and eval runner instructions.

---

## License

[MIT](./LICENSE)