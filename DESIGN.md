# DESIGN.md — Visual System, Animated Interactivity & `gemini-frontend-design` Spec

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

## `gemini-frontend-design` Full-Dimension Compliance
1. **Visual Hierarchy & First Impression:** Benefit-led headline (`-0.03em` tracking, `1.05` line-height, no italic splits). Zero pre-heading eyebrows/kickers, zero decorative non-interactive chips/badges, zero 3-4 column hero stat strips.
2. **Typography & Copy Hygiene:** Max 2 font families (system geometric sans + monospace), max 3 body sizes (`16px` primary, `14px` controls, `13px` metadata floor). Sentence case everywhere; zero em-dashes or spaced en-dashes in UI strings; prose `<= 65ch`.
3. **Layout & Spatial Rhythm:** Single-line sticky top nav; asymmetric results stage (left: live ratio bar, token savings, benchmark percentile; right: flywheel actions); generous whitespace and hairline borders.
4. **Contrast, Accessibility & Responsiveness:** WCAG AA contrast on all text/controls; keyboard-navigable tabs/modals with visible focus rings; zero horizontal overflow at `390px` and `1440px`.
5. **State Completeness:** Explicit empty, loading (skeleton/progress), success, error, and Pro-unlocked states with clear recovery actions.

## Animated Interactivity & Direct-Manipulation Loops (GSAP 3)
Motion must be functional and tied to user manipulation—never decorative idle loops.
- **Live Rule-Pruning Simulator (Direct Manipulation):** Users can toggle any rule between `Enforce in code`, `Keep in prompt`, or `Delete`—the Code vs. Prompt ratio bar, Tokens Saved/Run counter, Benchmark Percentile, and README Badge preview tween smoothly in real time (`GSAP.to`, `220ms`, `power2.out`).
- **Animated Filter & Re-Sort Transitions:** Switching tabs (`All`, `Enforce in code`, `Test with eval`, `Ready to delete`) choreographs card entrance/exit (`transform`/`opacity`, `stagger: 0.035`, `180ms-240ms`).
- **Interactive A/B Diff Scrubber:** Side-by-side With vs. Without rule outputs expand via smooth height/clip-path reveal, with a delta-score meter animation (`-10` to `+10`).
- **Tactile Micro-Feedback:** Copy buttons morph cleanly into a check state (`transform`/`opacity`), drag-and-drop zone highlights with hairline border + elevation shift, and score-history SVG sparkline draws on via `stroke-dashoffset`.
- **Performance & Motion Safety:** Animate `transform`, `opacity`, and `clip-path` only. Never `transition: all`. Honor `@media (prefers-reduced-motion: reduce)` globally.
