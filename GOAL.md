# GOAL.md — RuleSieve Leaderboard + CLI Wedge & Open-Source Strategy

## Core Wedge
Developers will not paste private repos into a browser or trust unverified LLM lint configs. RuleSieve splits the job cleanly:
1. **Public Web Leaderboard (`rule-sieve.pages.dev`):** Audits 15–20 famous open-source repos' `CLAUDE.md` / `AGENTS.md` / `.cursorrules` files, ranks them by **Code vs. Prompt Enforcement Score** and **Tokens Wasted / Run**, and generates shareable 1200x630 PNG score cards for X/LinkedIn.
2. **Local CLI (`cli/rulesieve.mjs`):** Runs locally in private repos with zero dependencies, inspects real `package.json` + linter configs, verifies generated checks against actual failing fixtures, and outputs a clean `AGENTS.cleaned.md` + `parallax-eval.json` multi-run test suite.

## Growth Flywheel (Open-Source + Content Loop)
1. **Publish Leaderboard:** Ship pre-audited scores of popular OSS repos on `rule-sieve.pages.dev` -> post top/bottom rankings on X/HN -> drives immediate traffic and debate.
2. **Try & Share:** Devs test their own public repo (`?repo=owner/repo`) or paste rules -> download PNG score card -> share on feeds.
3. **Drop to CLI:** Every web audit surfaces a 1-click CLI command to run verified checks on private repos.
4. **Monetize ($29 Pro CI Pack via Stripe):** Teams adopting the CLI buy the **Pro CI & Eval Pack** (drop-in `.github/workflows/rulesieve-guard.yml` PR gate + Parallax multi-run eval runner + team config templates).
5. **Open-Source Moat:** Open-sourcing `index.html` + `cli/rulesieve.mjs` under MIT drives GitHub stars, community-submitted OSS leaderboard entries (via PR to `leaderboard.json`), and inbound leads for Parallax.
