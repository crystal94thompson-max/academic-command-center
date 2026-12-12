# Academic Command Center ("The Academic Edit")

Part of a two-app personal system with `steady-finance` (My Finance Planner). Read `ROADMAP.md` for phase status before starting work, and update it when a phase lands.

## Purpose
A calm academic planner and learning workspace for a working nursing student: structure, predictability, low cognitive load, bottom-up learning (foundations first, then mechanisms, then clinical application).

## Commands
- `npm run dev` / `npm run build` / `npm run typecheck`
- `npm test` (unit), `npm run preview` then `npm run test:e2e` (browser + accessibility)
- Before pushing: typecheck, unit tests and e2e must pass.

## Rules for this repo
- **Local-first.** Data lives in IndexedDB (Dexie). No servers, analytics, or external CDNs. Do not add network calls without asking.
- **This repo is public.** Never commit real personal data, grades, schedules, or patient information. Use clearly labelled sample data only. Clinical features must never store identifiable patient information.
- **Design principles:** predictable layouts, progressive disclosure (essentials first, details on demand), automation over manual entry, nonjudgmental wording, status never shown by colour alone, subtle optional motion, simple/standard/detailed views, adjustable text size.
- **Visual identity (shared with the finance app):** Warm Ivory #FAF6F0, Soft Blush #F2DCE3, Dusty Rose #C58D9D, Muted Mauve #9D7B91, Warm Taupe #B8A89B, Soft Sage #A7B5A0, Burgundy #75475B, Muted Gold #C4AA78. Headings Cormorant Garamond (Playfair Display acceptable), body Inter. Rounded cards, subtle shadows, minimal line icons.
- Keep modules modular; follow existing patterns in `src/` rather than introducing new ones.
- Work on a branch per phase (`phase-N-short-name`) and open a PR; do not push to `main` directly.
- Accessibility: WCAG 2.2 AA, verified by the axe e2e tests.
