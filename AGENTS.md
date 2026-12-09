# AGENTS.md — RuleSieve Workspace Rules

## Project Identity & Active Skills
- **App Name:** RuleSieve (`rule-sieve.pages.dev`)
- **Required Design Skill:** Invoke `gemini-frontend-design` (from `google-gemini/demolab`) for all UI, layout, typography, copy, and visual QA decisions.
- **Core Function:** Scan agent rule files (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules`, `SKILL.md`), convert deterministic rules into code checks + failing examples, run with/without A/B evals on judgment rules, and power a viral **Code vs. Prompt Enforcement** badge + community rule-registry flywheel.

## Hard Stack Constraints
- **Single-File Architecture:** Entire frontend in one standalone `index.html` (inline `<style>` + `<script>`). Zero build step (no `npm`, React, TypeScript, Vite, Tailwind).
- **Allowed CDNs:** `GSAP 3`, `JSZip`, `Cloudflare Web Analytics` (`beacon.min.js`).
- **AI Inference (BYOK Fallback Chain):**
  1. Google Gemini Free Tier (`gemini-2.5-flash`, JSON mode)
  2. Groq Free Tier (`llama-3.3-70b-versatile`, JSON mode)
  3. Cloudflare Workers AI (optional user Worker URL)
- **Monetization:** Stripe Payment Link (`?unlocked=true&session_id={CHECKOUT_SESSION_ID}` -> `localStorage.setItem("rs_pro_unlocked", "true")` + `history.replaceState`).
- **Zero-Cost Flywheel Backend (Optional 15-line Cloudflare Worker + D1):** Anonymized telemetry endpoint (`POST /api/registry`). Degrade gracefully to bundled `localStorage` + static benchmark data if unset.

## `gemini-frontend-design` Compliance Rules
- Honor the **Stripe meets Apple meets Airbnb** crisp gallery-light direction.
- No pre-heading eyebrows/kickers, no decorative non-interactive chips/badges above headings or inside cards, no 3-4 column hero stat strips.
- Sentence case for all UI labels and table headers; no text smaller than `13px` above the fold; max 2 font families and 3 body sizes.
- Benefit-led headings; zero em-dashes or spaced en-dashes in generated HTML/JS copy.
- Brisk transitions (`140ms-240ms`, `cubic-bezier(0.22, 1, 0.36, 1)`), animate `transform`/`opacity`/`clip-path` only, never `transition: all`, honor `prefers-reduced-motion`.
