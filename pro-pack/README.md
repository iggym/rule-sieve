# RuleSieve Pro CI & Eval Pack

Drop-in automation templates to keep agent rule files (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.cursor/rules/*`) lean on every pull request and verify judgment rules with multi-run A/B evals.

## What's Included

1. **`rulesieve-guard.yml`**
   GitHub Actions workflow that runs automatically whenever a pull request edits an agent rule file:
   - Executes `node cli/rulesieve.mjs --verify --json` against the repo's real linter setup.
   - Posts (and updates in-place) a PR comment listing any deterministic lintable rules or generic fluff added, along with tokens wasted per 1,000 agent runs.
   - Supports optional strict enforcement via `FAIL_ON_CODE: "true"` and `MAX_CODE_RULES: "0"`.

2. **`parallax-runner.mjs`**
   Zero-dependency Node.js (`>=18`) multi-run With/Without A/B eval harness:
   - Reads `parallax-eval.json` exported by `cli/rulesieve.mjs --verify --out ./rulesieve-out`.
   - Runs `N` repeated With-Rule vs. Without-Rule trials per test case (using `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENAI_API_KEY`, or `--dry-run` for offline rubric testing).
   - Aggregates mean lift, standard deviation, `-10` to `+10` delta score, and verdict (`KEEP`, `REFINE`, `DELETE`) into `parallax-results.json` and an optional Markdown PR summary.

## Quickstart

### 1. Install the GitHub Action PR gate

```bash
mkdir -p .github/workflows
cp pro-pack/rulesieve-guard.yml .github/workflows/rulesieve-guard.yml
```

Keep `cli/rulesieve.mjs` in your repository (or pin it in CI), commit, and open a PR touching `AGENTS.md` or `CLAUDE.md` to see the automated RuleSieve Guard comment.

### 2. Run multi-run Parallax evals on judgment rules

```bash
# Export cleaned rules + parallax-eval.json
node cli/rulesieve.mjs --verify --out ./rulesieve-out

# Test the runner offline first (0 API calls)
node pro-pack/parallax-runner.mjs ./rulesieve-out/parallax-eval.json --dry-run --runs 3

# Run live multi-run A/B trials with your own key (BYOK)
GEMINI_API_KEY="your-key" node pro-pack/parallax-runner.mjs \
  ./rulesieve-out/parallax-eval.json \
  --runs 3 \
  --out ./rulesieve-out/parallax-results.json \
  --markdown ./rulesieve-out/parallax-report.md
```
