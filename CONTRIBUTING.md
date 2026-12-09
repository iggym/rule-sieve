# Contributing to RuleSieve

Thank you for helping keep agent rule files lean and verifiable!

## Submit a Repository to the Public OSS Leaderboard

1. Run the RuleSieve CLI on your public repository's rule file (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, or `.cursor/rules/*.mdc`):

   ```bash
   curl -fsSL https://raw.githubusercontent.com/ignatiusmw/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module - --verify --json
   ```

2. Fork this repository and add your repository entry to [`leaderboard.json`](./leaderboard.json) following the `rulesieve.leaderboard.v1` schema:

   ```json
   {
     "repo": "owner/repo",
     "file": "AGENTS.md",
     "stack": "TypeScript",
     "totalRules": 10,
     "codePct": 40,
     "promptPct": 50,
     "prunePct": 10,
     "tokensWasted": 96,
     "topFinding": "Short factual summary of lintable rules vs judgment guidance",
     "rules": "# AGENTS.md (owner/repo profile)\n\n- ..."
   }
   ```

3. Open a pull request against `main`. GitHub Actions (`RuleSieve CI`) automatically checks:
   - Valid `rulesieve.leaderboard.v1` JSON schema
   - Unique `owner/repo` slug and percentages summing to `100`
   - Clean copy hygiene (no em-dashes or spaced en-dashes)

Once merged, Cloudflare Pages automatically updates **[https://rule-sieve.pages.dev/](https://rule-sieve.pages.dev/)**.

## Contributing to the CLI or Web Workbench

- **Zero dependencies:** `cli/rulesieve.mjs` and `pro-pack/parallax-runner.mjs` must use Node.js (`>=18`) built-ins only.
- **Single-file frontend:** `index.html` has no build step and only allows `GSAP 3`, `JSZip`, and `Cloudflare Web Analytics` external scripts.
- **Local checks before opening a PR:**

  ```bash
  npm run check
  npm run audit
  ```
