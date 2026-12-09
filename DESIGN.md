# DESIGN.md — Visual System & `gemini-frontend-design` Spec

## Visual Direction
Crisp gallery-light editorial workbench (**Stripe meets Apple meets Airbnb**). Open straight into the interactive RuleSieve workbench with clear figure-ground separation—no bloated marketing hero or 50/50 split.

## Palette & Surfaces
:root {
  --bg-page: #F7F8FA;
  --bg-surface: #FFFFFF;
  --bg-subtle: #F0F3F7;
  --border-hairline: #E3E8EE;
  --text-primary: #0A2540;
  --text-secondary: #425466;
  --text-muted: #697386;
  --accent: #635BFF;
  --accent-hover: #4F46E5;
  --code-green: #008A5E;
  --code-tint: #E8F7F1;
  --prompt-amber: #B45309;
  --prompt-tint: #FEF3C7;
  --prune-red: #BE123C;
  --prune-tint: #FFE4E6;
}

## Typography & Copy Hygiene
- **Font Families (Max 2):** System geometric sans + monospace.
- **Body Scale (Max 3 sizes):** `16px` primary, `14px` secondary/controls, `13px` table/metadata floor.
- **Copy Rules:** Sentence case everywhere; zero em-dashes or spaced en-dashes in HTML/JS strings; benefit-led headings; prose lines `<= 65ch`.
- **Forbidden Patterns:** No eyebrow kickers, no decorative non-interactive pills/chips inside cards, no hero stat strip.

## Layout Stages
1. **Single-Line Top Nav:** Wordmark left; BYOK Keys + Pro Unlock buttons right.
2. **Primary Workbench:** Full-width elevated input card (GitHub URL auto-loader + drag/drop + 3 sample buttons + `Audit rules` CTA).
3. **Asymmetric Results Stage:** Left column = Code vs. Prompt Ratio Bar, Tokens saved/run, Benchmark percentile. Right column = Flywheel Action Panel (Copy README Badge, Download X Score Card PNG, Download Pro JSZip Bundle).
4. **Rule Audit List:** Filter tabs (`All`, `Enforce in code`, `Test with eval`, `Ready to delete`). Side-by-side code check + failing example, or live With/Without A/B diff.
5. **Community Registry & History Strip:** Compact SVG score-over-time sparkline + 1-click "Contribute anonymized patterns" toggle.

## Motion (`GSAP 3`)
- `180ms-240ms` brisk `cubic-bezier(0.22, 1, 0.36, 1)` transitions on `transform` and `opacity` only.
- Animated ratio bar fill and number count-up on audit completion; strict `prefers-reduced-motion` fallback.
