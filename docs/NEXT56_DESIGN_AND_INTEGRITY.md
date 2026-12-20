# ORBIT NEXT 5.6 — local visual cohesion and connected research increment
Baseline: v5.5 `0b646bb2ac6468a40ef1b7bc37b136455529cf5a`. Phase 6Q is still the only active execution plan. This is a local research increment, not a launch, paid feature, live feed, scheduler or external model approval.

## Reference selection & token derivation
The selected user-provided reference images were re-inspected. The B reference is ElifTech's Finance Virtual Assistant Dashboard & Chatbot, a public design case, not a logged-in production UX test. Public original: https://dribbble.com/shots/24361895-Finance-Virtual-Assistant-Dashboard-Chatbot and https://dribbble.com/shots/24361914-Finance-Virtual-Assistant-Dashboard-Chatbot .
Observed image principles: near-black neutral shell, structured information, a single premium AI visual, restrained mint/green accents. Sampled compressed screenshot pixels (not extracted CSS): header/neutral ≈ #1d1c21, ground ≈ #050409, AI panel ≈ #16574c. Do not copy these literal proprietary tokens or artwork. Design independent ORBIT surfaces using existing semantic dark/light colors.
- A: Robinhood Legend layout customization https://robinhood.com/us/en/support/articles/layouts-on-legend/ ; TradingView synchronization https://www.tradingview.com/support/solutions/43000629992-how-to-sync-the-charts-of-my-layout/ . Data and chart dominate; panel ratios persist without distorting controls.
- A + evidence: Koyfin company snapshots https://www.koyfin.com/features/company-snapshots/ ; Quartr search https://quartr.com/features/global-search . The data point, company, publication, evidence and related assets are connected with explicit time/currency.
- C: user-selected geobrowser globe reference. The spatial canvas is primary; layers and playback are subordinate. Original geospatial imagery rights remain gated.
- D: user-selected Composer strategy editor reference. Keep domain-specific node/conditional hierarchy and selected details, not a proprietary clone.
- Dembrandt (https://github.com/dembrandt/dembrandt) is a reference for extraction methodology. The selected B image is a design shot, not a browser DOM; extracting Dribbble's outer site CSS would be misleading. Instead we derive independent design rules from the screenshot and capture the actual ORBIT computed CSS with Playwright in `capture-next56.mjs`. No claim of having extracted exact external proprietary UI tokens.

## Independent design tokens
`apps/web/src/components/next/home-tokens.css` is the first reusable token layer: spacing 4/8/12/16/24/32 px; panel radius 14, hero 20, control 8; display clamp 27–42 px, sections 18, body 14, labels 12. Existing theme semantics (dark #0d0e10, panel #191a1e, text #f3f5f5, mint #85eaca/light counterparts) retained. High contrast action, actual Lucide icons, numerical tabular figures.
- Home: brand-led hero, equal Grid launch areas at every container width, identical internal style and interactive state. At desktop three columns; tablet two; phone one. Research time, distinct SIM source and scale. No decorative badge inflation.
- Radar: actionable new-user empty state (not a blank table), old scan/replay gate retained.
- Lens: common price sparkline path preserving missing time slots, timestamps, currency, dataset mode, independent scale. All-missing chart explicitly shows no observations rather than NaN geometry.
- Lens: local as-of hour step, latest SIM, source counts from already available documents. Real-time adapters, live rights, scheduler and polling not enabled.
- Korean copy: natural short action labels, no generic AI claims or unapproved live data. Fixture event/company names still in English; full localization pending.
- A/C/D workstations retain domain layout and existing behavior. This increment does not claim complete per-screen visual or interaction redesign.

## Acceptance discipline
The baseline 182 rows are 74 PASS / 80 FAIL / 18 NOT_RUN / 10 BLOCKED. This increment re-triages all 98 unresolved local/not-run requirements in separate evidence. Partial proof is not promoted to aggregate PASS. All enabled modules, production authorization and real device tests retain the original gates.
7 interactions: local Lens targeted browser checks for synchronized cursor without mutation, tooltip, legend toggle/solo/reset, brush/zoom, source drill down/back, delta, sparkline provenance. The legacy and Formula workspaces do not yet share full bidirectional context or a common runtime, so the corresponding conjunctive acceptance tests remain open.
