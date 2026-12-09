# RuleSieve

> **Prompts are for judgment. Linters are for rules.**

Every `AGENTS.md`, `CLAUDE.md`, and `.cursorrules` file starts with good intentions and ends up stuffed with things a linter already knows how to catch: *"never use `any`"*, *"no `console.log`"*, *"use `===`"*, *"don't leave `TODO`s"*. You pay tokens for those lines on every single agent turn, and the model still forgets them half the time.

**RuleSieve** sifts your agent instruction file into three buckets:

| Bucket | What belongs here | What RuleSieve does with it |
| :--- | :--- | :--- |
| **Shift to Code** | Formatting, imports, banned APIs, `any`, `console.log`, `==` vs `===`, secrets | Generates real **ESLint / Biome / Ruff / ripgrep** checks, verifies them against a failing fixture using your local linter, and removes the line from your prompt |
| **Keep & Eval** | Architecture boundaries, migration safety, UX taste, domain judgment | Keeps the rule in your prompt and builds a runnable **With-Rule vs. Without-Rule A/B eval suite** (`parallax-eval.json`) to prove it actually changes agent behavior |
| **Prune** | Generic filler (*"write clean code"*, *"be concise"*, *"follow best practices"*) | Flags zero-signal fluff that burns context window tokens without moving the needle |

**Live Workbench & Public OSS Leaderboard:** [https://rule-sieve.pages.dev/](https://rule-sieve.pages.dev/)

---

## 10-Second Quickstart (Zero Install, Zero Dependencies)

Run RuleSieve directly on any local repository with Node.js 18+:

```bash
# Audit your repo's rule file (AGENTS.md, CLAUDE.md, .cursorrules, etc.)
curl -fsSL https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module -

# Audit AND verify generated checks against your local ESLint / Biome / Ruff
curl -fsSL https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module - --verify

# Export cleaned prompt file, linter configs, patch, and Parallax eval suite
curl -fsSL https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module - --verify --out .rulesieve-out
```

Or save a local copy:

```bash
curl -fsSL https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs -o rulesieve.mjs
node rulesieve.mjs --verify --out .rulesieve-out
```

---

## Before and After

**Before (`AGENTS.md`, 6 rules, ~110 tokens/run):**

```markdown
# AGENTS.md
- Never use `any` in TypeScript files.
- Always use `===` instead of `==`.
- Do not leave `console.log` statements in production code.
- Write clean, maintainable, well-documented code.
- Explain database migration rollback risks before editing schema files.
- Prefer small, reversible PRs over sweeping rewrites.
```

**After running `node rulesieve.mjs --verify --out .rulesieve-out`:**

1. `AGENTS.cleaned.md` keeps only the **2 judgment rules** (migration rollback risks, small reversible PRs), cutting ~67% of prompt rules.
2. `eslint.rulesieve.config.mjs` / `biome.rulesieve.json` / `ci-rulesieve-checks.sh` enforce `@typescript-eslint/no-explicit-any`, `eqeqeq`, and `no-console` deterministically on every commit, verified against a temporary failing fixture with your local linter.
3. `parallax-eval.json` gives you 3 test cases and a 0-100 rubric for each of the 2 remaining judgment rules so you can measure their real behavioral lift.

---

## Supported Rule Files & Detected Toolchains

RuleSieve automatically scans the repository root and common agent directories:

- `AGENTS.md`, `AGENTS.override.md`
- `CLAUDE.md`, `.claude/CLAUDE.md`
- `.cursorrules`, `.cursor/rules/*`
- `.windsurfrules`, `.clinerules`, `.clinerules/*`
- `GEMINI.md`, `.github/copilot-instructions.md`

It reads your project configuration (`package.json`, `eslint.config.*`, `.eslintrc*`, `biome.json`, `biome.jsonc`, `ruff.toml`, `pyproject.toml`, `tsconfig.json`) so generated checks match the tools you already run.

---

## CLI Reference

| Flag | Description |
| :--- | :--- |
| `--file <path>` | Audit a specific rule file instead of auto-discovering |
| `--verify` | Synthesize temporary failing fixtures and run your local ESLint / Biome / Ruff to confirm each generated check catches violations |
| `--out <dir>` | Write cleaned rule file, linter configs, `ci-rulesieve-checks.sh`, `rulesieve.patch`, and `parallax-eval.json` into `<dir>` |
| `--max-code <n>` | Exit with code `1` if more than `<n>` lintable rules remain in the prompt file |
| `--fail-on-code` | Shortcut for `--max-code 0` (ideal for CI gates) |
| `--json` | Print machine-readable JSON audit report to stdout |
| `--leaderboard-entry <owner/repo>` | Output a schema-valid JSON entry ready to paste into [`leaderboard.json`](./leaderboard.json) |
| `--no-color` | Disable ANSI terminal colors |
| `-h`, `--help` | Print CLI usage and exit |

### Generated Artifacts (`--out <dir>`)

| File | Purpose |
| :--- | :--- |
| `<FILE>.cleaned.md` | Prompt file with lintable and generic rules stripped, preserving judgment rules |
| `eslint.rulesieve.config.mjs` | Ready-to-merge ESLint flat config rules |
| `biome.rulesieve.json` | Ready-to-merge Biome linter rules |
| `ci-rulesieve-checks.sh` | Standalone `ripgrep` shell gate for rules without an AST linter plugin |
| `rulesieve.patch` | Unified diff (`git apply` ready) for the cleaned prompt file |
| `parallax-eval.json` | Canonical `parallax.eval.v1` suite with test cases and grading rubrics for remaining judgment rules |

---

## Free CI Gate (GitHub Actions)

Block new lintable rules from creeping back into `AGENTS.md` using a 10-line workflow:

```yaml
name: RuleSieve Check
on: [pull_request]
jobs:
  rulesieve:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Fail if lintable rules exist in prompt files
        run: |
          curl -fsSL https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs \
            | node --input-type=module - --fail-on-code --no-color
```

---

## Web Workbench (`https://rule-sieve.pages.dev/`)

The single-file web workbench requires no login for core workflows:

- **Public OSS Leaderboard:** Browse and inspect real-world rule audits across popular open-source repositories.
- **Interactive Rule Sieve:** Paste any `AGENTS.md` / `CLAUDE.md` / `.cursorrules` or load a public GitHub repo URL to classify every rule line-by-line.
- **With/Without A/B Evals:** Run 1 free A/B eval out of the box, or connect your own Gemini or Groq API key (stored locally in `localStorage`) for BYOK runs.
- **Free 7-File PR ZIP Export:** Download cleaned markdown, ESLint config, Biome config, `ci-rulesieve-checks.sh`, `rulesieve.patch`, `parallax-eval.json`, and a README badge in one click.
- **PNG Score Card:** Render and copy/download a shareable Canvas score card of your Enforcement Score and tokens saved per run.

---

## Submit Your Repo to the Public OSS Leaderboard

1. Generate a schema-valid entry from your repository root:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs \
     | node --input-type=module - --leaderboard-entry owner/repo
   ```

2. Open [`leaderboard.json`](https://github.com/iggym/rule-sieve/edit/main/leaderboard.json), append the JSON object to the `repos` array, and open a pull request.
3. GitHub Actions validates the schema, uniqueness, and copy hygiene automatically. Once merged, your repo appears live on `rule-sieve.pages.dev`.

---

## Pro CI & Eval Pack ($29 One-Time)

Teams that want automated PR enforcement, cleanup PR generation, and multi-run statistical evals across CI can unlock the **Pro CI & Eval Pack** directly in the workbench via Stripe Checkout.

### What Is Included

| File / Capability | What It Does |
| :--- | :--- |
| `.github/workflows/rulesieve-guard.yml` | Self-contained PR gate that audits changed rule files, posts a summary comment on the pull request, and enforces `--max-code` budgets |
| `.github/workflows/rulesieve-autopr.yml` + `scripts/rulesieve-autopr.mjs` | Weekly or on-demand cleanup bot (`--dry-run`, `--apply`, `--open-pr`) that shifts newly added lintable rules into ESLint/Biome/CI checks and opens a PR |
| `scripts/parallax-runner.mjs` | Multi-run With-Rule vs. Without-Rule statistical eval runner supporting `RULESIEVE_PRO_KEY` hosted evals, Gemini, Groq, OpenAI, Anthropic, and `--dry-run` CI smoke tests |
| `scripts/install-pro-pack.mjs` | One-command repo installer that copies workflows and scripts cleanly |
| **Portable `RSPRO-1` License Key** | HMAC-SHA256 signed key verified by `/api/pro/verify`, restorable across devices by key or checkout email, and usable in CI via `RULESIEVE_PRO_KEY` |
| **Unlimited In-Browser A/B Evals** | Removes the 1-free-eval browser cap (uses your BYOK key or the hosted Pro eval endpoint when configured) |

---

## Architecture & Self-Hosting (Cloudflare Pages)

RuleSieve is built with zero npm runtime dependencies:

```
rule-sieve/
├── index.html                      # Single-file web workbench, leaderboard, PNG score card, Pro dialog
├── leaderboard.json                # Public OSS Agent-Rules Leaderboard dataset
├── cli/
│   └── rulesieve.mjs               # Zero-dependency Node >=18 CLI
├── functions/
│   └── api/pro/[[route]].js        # Cloudflare Pages Function (Stripe Checkout, RSPRO-1 keys, Pro bundle, hosted eval)
└── test/
    └── smoke.mjs                   # Zero-dependency end-to-end test suite
```

### Cloudflare Pages Environment Variables

To run the Pro backend on your own Cloudflare Pages deployment, configure these environment variables in **Settings -> Environment variables**:

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `STRIPE_SECRET_KEY` | For live checkout | Stripe secret key (`sk_live_...` or `sk_test_...`) used to create Checkout Sessions, verify `session_id`s, and look up purchases by checkout email |
| `PRO_LICENSE_SECRET` | Recommended | Dedicated HMAC-SHA256 secret for signing/verifying `RSPRO-1` keys (falls back to `STRIPE_SECRET_KEY` if unset) |
| `PRO_ADMIN_TOKEN` | Optional | Bearer token for `POST /api/pro/mint` to issue complimentary/team keys via API (falls back to `STRIPE_SECRET_KEY`) |
| `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENAI_API_KEY` | Optional | Enables hosted With/Without A/B evals via `POST /api/pro/eval` for Pro license holders |
| `STRIPE_PAYMENT_LINK` | Optional | Static Stripe Payment Link fallback if you prefer not to use Checkout Sessions |
| `PRO_PACK_UPSTREAM_URL` | Optional | Override URL if you host custom Pro pack artifacts externally |

### Minting a Team License Key (Admin)

```bash
curl -sS -X POST https://rule-sieve.pages.dev/api/pro/mint \
  -H "Authorization: Bearer $PRO_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"email":"team@company.com","note":"team-seat"}'
```

---

## Local Verification & Testing

```bash
# Syntax check CLI, Pages Function, and smoke suite
npm run check

# Run full 36-check end-to-end smoke suite (CLI, leaderboard entry, Pro API, generated Pro pack, Parallax runner)
npm test
```

---

## Privacy

- All browser audits, rule edits, BYOK keys, and PNG score cards run 100% locally in your browser.
- The local CLI never uploads your source code or proprietary rule files anywhere.
- Only explicit clicks on **"Share to Leaderboard"** or opt-in anonymized pattern contributions send summary metadata.

## Contributing & License

Contributions are welcome! See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for leaderboard PR instructions and code hygiene rules.

Released under the [MIT License](./LICENSE).