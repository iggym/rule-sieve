# Contributing to RuleSieve

Thank you for helping keep agent rule files lean and verifiable!

## Submit a Repository to the Public OSS Leaderboard

1. Run the RuleSieve CLI on your public repository's rule file (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.windsurfrules`, or `.cursor/rules/*.mdc`) to generate a ready-to-paste leaderboard entry:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs | node --input-type=module - --leaderboard-entry owner/repo
   ```

2. Fork this repository and append the JSON object to the `repos` array in [`leaderboard.json`](./leaderboard.json) following the `rulesieve.leaderboard.v1` schema:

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

## Contributing to the CLI, Pages Function, or Web Workbench

- **Zero dependencies:** `cli/rulesieve.mjs` and `functions/api/pro/[[route]].js` must use Node.js (`>=18`) / Web standard built-ins only.
- **Single-file frontend:** `index.html` has no build step and only allows `GSAP 3`, `JSZip`, and `Cloudflare Web Analytics` external scripts.
- **Local checks before opening a PR:**

  ```bash
  npm run check
  npm test
  ```
