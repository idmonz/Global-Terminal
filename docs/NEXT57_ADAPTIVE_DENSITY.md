# ORBIT NEXT 5.7 — Adaptive Home density
Scope: independent Home layout repair. Baseline remote 36b1a995b994fc80675218bd72ba0101e9b57b64, all three previous CI jobs succeeded. Phase 6Q remains sole active plan. No external provider/LLM/operations changes.

## Clean-room reference review (behavior only; no source, font, screenshot or assets imported)
- Robinhood Legend: widgets resize/reposition and surrounding layout adjusts when adding a widget. https://robinhood.com/us/en/support/articles/layouts-on-legend/
- TradingView: chart-side resizing and maximize, not whole-page scaling. https://www.tradingview.com/support/solutions/43000629993-i-would-like-to-resize-the-charts-of-my-layout/
- Power BI: per-visual responsive size/format, mobile prioritizes data and reconfigures labels/legend. https://learn.microsoft.com/power-bi/create-reports/power-bi-create-mobile-optimized-report-format-visuals
- IBM Carbon: purpose-dependent row heights, consistent aligned rows. https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines
- Cloudscape: comfortable/compact spacing with user control. https://cloudscape.design/foundation/visual-foundation/content-density/
- MDN: container queries respond to actual component width. https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries

## Acceptance before implementation
1. Remove the ghost grid cells (including the narrow Copilot spanning multiple rows). Desktop two intentional tracks: prototype primary+market across top and related+research+copilot across bottom; final selected primary+market+copilot across top, related+research across bottom (better vertical constraints), with no unoccupied cells. Tablet separate arrangements, mobile reading order matches intended sequence.
2. Do not solve dead space merely by stretching empty cards or zooming font. Compact desktop mode shortens chart row and control spacing, uses width-dependent layout, and shows useful existing data. Keep comfortable mode and mobile 44px targets.
3. Auto mode by height + width, container rules inside components; all original launch controls, data/provenance, linked actions and research states remain accessible. No new provider, no fake metrics. User can select density.
4. Browser geometry: 360×800, 390×844, 768×1024, 1024×768, 1280×720, 1440×900, 1920×1080, plus 2560×1440. Measure body height, fraction of usable content bounding area outside panel rectangles, first-viewport panel coverage, grid overlaps, per-panel internal overflow and equal launch controls. Empty outer canvas below final coherent row is valid; don't confuse it with internal holes.
5. Compare identical fixture baseline and new screenshots at 1024/1280/1440/1920; goal 1440×900 panel-bottom within viewport for default guest state; final added 1920×1080 and 2560×1440 as first-viewport acceptance, max internal canvas gap <= 12% (excluding intentional outer gutters), no overlap, no horizontal overflow. Verify compact/comfortable, resize, Korean light, links and keyboard. Long populated content may extend naturally; no fixed clipping. Real device tests remain separate.

## Selected solution and observed results
The earlier two-top/three-bottom candidate removed grid holes but exceeded the 1440×900 target. The intermediate three-top/two-bottom candidate still overflowed 1920×1080 because it revealed too many World rows under comfortable spacing. Final adapts both viewport height and component width, progressively revealing 4/8/12 available scenario rows at the tested desktop sizes. The wide market grid changes from six linear rows to two columns of mini quote plots; each instrument retains its last closed value, unit, delta and individual-scale trend. The home launch controls share height and width at each size, stack on a narrow phone, and retain original navigation. An actual current-frame 90-bar SIM chart preview and its close range replaces the unused lower canvas; revised snapshots are explicitly withheld. Existing watchlist items precede other instruments, distinguished with a star. No fabricated data or provider expansion.

| Viewport | Baseline page height | Final page height | Baseline grid gap | Final grid gap | Final panel bottom | Visible World scenarios |
|---|---:|---:|---:|---:|---:|---:|
| 360×800 | 2540 | 2409 | 2.0% | 1.8% | 2399 | 4 |
| 390×844 | 2560 | 2390 | 2.0% | 1.8% | 2380 | 4 |
| 768×1024 | 1585 | 1411 | 16.3% | 4.1% | 1399 | 4 |
| 1024×768 | 1447 | 1305 | 12.8% | 2.8% | 1290 | 4 |
| 1280×720 | 1218 | 912 | 27.1% | 2.9% | 900 | 4 |
| 1440×900 | 1245 | 900 | 27.6% | 2.8% | 885 | 4 |
| 1920×1080 | 1268 | 1080 | 24.3% | 2.2% | 1041 | 8 |
| 2560×1440 | 1440 | 1441 | 24.3% | 2.1% | 1411 | 12 |

The gap metric is unused area in the bounding rectangle of the five panels (including intentional gutters, not card-internal whitespace). It is not a measure of information content or commercial design quality. First-viewport coverage at 1440 increased from 81.1% to 95.4%. In 1440×900, actual quote row height is 46.3px in Auto/Compact vs 60.4px in Comfortable; at equal width and 1100 vs 720 px viewport height, Auto responds with the same corresponding row sizes. The 2560 mini quote plots intentionally have taller two-line cells; 2560 full document has 1px extra scroll due to fractional rounding. 1280×720 and narrower screens scroll vertically rather than lose information.

Verification: 15/15 local production browser checks, 8/8 viewport geometries, all 5 panels fit horizontally and have no measured internal vertical overflow, no page or HTTP errors, 61/61 web unit tests (including three added), production build/TypeScript PASS, harness single active plan PASS, nine focused release/security tests PASS, one unchanged lint warning. Screenshots inspected at desktop/tablet/phone and Korean light. Full new GitHub regression is a distinct gate after push. Previous baseline CI all three jobs passed. Real hardware, populated long-state matrix, independent participants, external data and actual AI remain outside this Home-only change.

Reproduce using a clean local production build, a free loopback 3475/8000 pair, Python dependencies per requirements-api.txt, and Chromium: `npm --prefix apps/web run build` then `CHROME_EXECUTABLE=/path/to/chrome ORBIT_VISUAL_OUT=/path/to/evidence npm --prefix apps/web run visual:phase57`. Browser script creates a temporary API DB and keeps its own output outside source when configured. Screenshot and JSON evidence are delivered separately.
