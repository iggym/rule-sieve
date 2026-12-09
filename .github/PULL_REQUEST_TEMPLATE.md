## Summary
<!-- Describe what this PR adds or fixes (for example: Add owner/repo to Public OSS Leaderboard) -->

## Type of change
- [ ] Public OSS Leaderboard submission (`leaderboard.json`)
- [ ] Local CLI improvement (`cli/rulesieve.mjs`)
- [ ] Web workbench update (`index.html`)
- [ ] Pro CI & Eval Pack (`pro-pack/`)
- [ ] Documentation

## Verification checklist
- [ ] Ran `node cli/rulesieve.mjs --verify` locally
- [ ] Confirmed `leaderboard.json` passes schema checks (`codePct + promptPct + prunePct = 100`, unique `owner/repo`)
- [ ] Zero new external `node_modules` dependencies added
