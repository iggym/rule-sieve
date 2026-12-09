# GOAL.md — RuleSieve Product, Flywheel & Network Effects

## Thesis
Teams accumulate prompt rules (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules`) that silently rot, burn tokens on every run, and cannot be verified. RuleSieve converts enforceable rules into code the team owns and proves via A/B evals whether remaining judgment rules actually work.

## Built-In Business Flywheel (Zero-CAC Growth Loop)
1. **Audit (Free):** Paste rules or enter a public GitHub URL (`?repo=owner/repo`) -> instant deterministic **Code vs. Prompt Score** + **Tokens Wasted / Run**.
2. **Viral Artifacts (Distribution):**
   - **README Enforcement Badge:** 1-click copyable Markdown badge linking directly to `https://rule-sieve.pages.dev/?repo=owner/repo`.
   - **Shareable Score Card (Client-Side Canvas PNG):** 1-click download of a crisp 1200x630 social card for X / LinkedIn threads.
   - **Deep-Linkable Audits:** `?repo=owner/repo/blob/main/CLAUDE.md` auto-fetches and audits on load.
3. **Monetize ($19 Pro Unlock via Stripe Payment Link):**
   - Free tier: score, deterministic lint checks, and 1 free A/B eval.
   - Pro: unlimited With/Without A/B Evals, 1-click **JSZip PR Bundle** (`AGENTS.cleaned.md`, ESLint/Biome/CI configs, `.patch`, `parallax-eval.json`), and historical score tracking.
4. **Re-Entry:** Merged PR adds README badge -> external devs click badge -> audit their own repos -> cycle compounds.

## Network Effects (Compounding Data Moat)
- **Community Rule-to-Check Registry:** Opt-in 1-click contribution of anonymized `(rule pattern -> lint check + eval verdict)` records.
- **Benchmark Gravity:** Displays *"Your repo beats X% of audited repos"* using registry percentiles.
- **Parallax Funnel:** Pro exports include a `parallax-eval.json` harness spec.
