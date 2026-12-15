# Commercial continuation · C0-A / C1-A / C1-B

2026-12-14 · Local implementation under the Phase 6Q boundary. The only active plan remains active/PHASE_6Q.md. No remote proof, elevated access, broker, billing, activation, or release authorization.

## Preflight and evidence

Clean clone of idmonz/Global-Terminal, main dfb4ecd818beea8a65d8e8ac0c40b60485ecbf01, prior 0a28ad6 and 3f1c292. Local branch feature/c1-personal-workspace. No tracked user edits. Input v1.1 preserved separately in the root, SHA-256 manifest checked, excluded via local git info and release allowlist. Reviewed both AGENTS, plans, roadmap, execution prompt, 6Q external report, scorecard, parity matrix, handoff 00–06, design and examples. Earlier product report counts are historical. Public main was unprotected on read. git ls-remote showed 12 heads (main and the 11 open Dependabot heads), no tags. GitHub PR search, per-head Actions and merge-base diffs of refs/pull/*/head gave the following accessible set. All unmerged. Closed/deleted branch history outside advertised refs unknown. Local paths in review_workspace/c1/paths.txt.

| PR | Head | State | CI | Touched |
|---|---|---|---|---|
| #1 | d3bd2b0 | open | success | web package + lock |
| #2 | 3746c8a | open | failure | requirements-openbb.txt |
| #3 | bc70972 | open | failure | requirements.txt |
| #4 | 431d7d5 | open | failure | web package + lock |
| #5 | c252587 | closed | failure | requirements-api.txt |
| #6 | 2ac7991 | open | failure | requirements.txt |
| #7 | a597465 | open | failure | web package + lock |
| #8 | 2d7e9d7 | open | failure | web package + lock |
| #9 | 86ca2a1 | open | failure | requirements.txt |
| #10 | b455177 | closed | failure | web package + lock |
| #11 | 3307495 | closed | success | web package + lock |
| #12 | f09d78f | open | success | requirements-api.txt |
| #13 | e40d456 | closed | failure | web package + lock |
| #14 | 3971547 | open | failure | web package + lock |
| #15 | e9e999c | closed | failure | quality workflow |
| #16 | bb4de9a | open | failure | quality + scheduler workflows |

Main push 30532059826 succeeded. Latest returned 100 scheduled runs for this SHA were skipped (including 49239660086). No proof of hosted execution. No changes to workflows, credentials, policies, migrations or gates.

## Decisions and gaps

- C0-A baseline on Windows, Node 24.16, Python 3.12.16 isolated to match quality CI. npm ci, 31 fixtures, runtime UI, lint and build pass. npm audit --audit-level=high fails with 7 moderate, 11 high and 2 critical, including [Next](https://github.com/advisories/GHSA-p293-qw3h-jr36) and [cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m). Separate security remediation required before any deployment. No bulk dependency updates. Local-only corrective work continues under master scope. Python compile, harness, smoke pass and 1,143 collected. Regression and ZIP results tracked in the final report. Raw logs under review_workspace/c1.
- Baseline Chrome fixture Home and World at 1440×960 and 390×844 inspected. No horizontal overflow. Heavy repeated navigation pushes market content below mobile fold. External requests blocked, Leaflet correctly falls back, both markers share 18°N 39°E. Home initial JS encoded 305,940 B.
- Keep Streamlit 1/8/14/20 as reference. Reuse Next static validation, symbol-workstation exact history, Watchlist membership, Attention and Daily Brief rows, map-news-event-fusion markers, product-routes and account preference proxy / SQLiteTenantPreferenceAdapter. Preserve existing Leaflet and FinanceChart routes. No fetches into EONET, USGS, or watchlist workers. Synthetic price, Watchlist and Brief datasets have different clocks and prices. Never join quotes by synonym, invent intraday history, or claim point-in-time availability.
- 6Q historical audit lists 28 archives, 51,305 files and 18/6/3/1 direct/behavior/review/blocked classes. Archives unavailable here. Prior EXTERNAL_REFERENCE_MASTER_UTILIZATION_ROADMAP restrictions remain. Behavior only for [Linear hierarchy](https://linear.app/now/behind-the-latest-design-refresh), [OpenBB linked inputs](https://docs.openbb.co/workspace/analysts/widgets/interacting-with-data), [Vercel keyboard and focus](https://vercel.com/design/guidelines). Use one workspace with a focused instrument, compact source sheet and mobile navigation. Replace speculative setup and AI panels with actual evidence. No proprietary source or screenshots redistributed.
- [Three renderer](https://threejs.org/docs/pages/WebGLRenderer.html), [instances](https://threejs.org/docs/pages/InstancedMesh.html), [cleanup](https://threejs.org/manual/pages/how-to-dispose-of-objects.html). Direct Three r180 MIT isolates one optional WebGL2 scene. [R3F 9 supports React 19](https://r3f.docs.pmnd.rs/getting-started/introduction), unnecessary for this scene. Next 16.2.12 local lazy-loading and server/client guidance checked. Offline 2D avoids tile requests and shares [Natural Earth 110m land](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/) with the globe under [public domain terms](https://www.naturalearthdata.com/about/terms-of-use/). No third-party market redistribution approved.

## Acceptance before implementation

1. Opt-in fixture shell only. Legacy routes stay usable. Create, skip, edit, reset, export, reload and isolate local profiles. Reject conflicts, forged tenant fields, cross-account access and unexpected schema. Profile changes reorder Home, review rows open evidence and support dismiss/undo. Preserve symbol, class, interval, as-of, mode and history.
2. Same event IDs, related hypotheses and source clocks on map, globe and keyboard list. No initial Three, no hidden network. Verify picking, loss/no WebGL fallback, reduced motion, 20 cycles, 300-marker lab and resource measurements.
3. Inspect production desktop, 390px, wide and zoomed screenshots, error and empty cases. Run focused and broad gates and inspect ZIP. Keep failures and blocked external gates explicit. Store evidence locally. No external publication.

## Progress

- C0-A inventory, initial UI and acceptance captured. C1-A connected to scoped storage and deterministic evidence. C1-B uses a single opt-in WebGL2 scene and a shared collocated-event selector. First inspection exposed an unlabeled mobile search control and ambiguous dialog focus restoration. Added an accessible name and explicit return focus before final regression.
- C1-A/B local flow verified. Scoped gain/loss colors after the light-mode audit and fixed Escape handling for a nonempty search input. See [verification, residual risks and next tickets](../C1_LOCAL_REPORT.md). No change to Phase 6Q completion criteria.
