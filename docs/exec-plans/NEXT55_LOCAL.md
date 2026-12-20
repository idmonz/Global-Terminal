# UX-08 connected research · local acceptance record

No operational change. PHASE_6Q remains the only active plan. No remote data, hosted DB, market ingestion, live model, account operation, trade, payment, notification or deployment.

## Before edits

Isolated clone of feature/orbit-next-v5.2 at 252d8889c80fa914e1cb9d341af1849b1333c9bb. Draft 17 is open. All 128 prior decision records and referenced digests, three archives and 2,014 source files matched. The original worktree stays separate. Independent probes reproduced four-way vote rejection, nested cadence override, and eight historical accounting results. Compile, smoke, harness, web install and tests passed. Baseline full pytest -x, release inspection and browser capture run separately on the same baseline. Preserve all failures.

## Acceptance before implementation

Use a new 4.1 identity for 4+ decision quorum, weighted scores, 500/1000 lookbacks and guards against nested frames. Check 4.0 trace identity. Aim for explicit no-fill on stale input and no exposure to unavailable peer values. Verify CPU limits separately.

In the Markets context, resolve aliases, issuer, asset type, evidence, revision, publication and observation times for two synthetic companies. Test filings and revisions, a supply-chain hypothesis from World and two-currency portfolio inspection. Share cursor and range across price, comparative chart and events. Separate brush from visual zoom and pin from hover. Check legend visibility, source drill, changes and sparklines using actual browser input. Verify old links and C3 journeys. Record remaining scope per 128+54 IDs. Do not promote a partial acceptance.

## Reuse and clean room

|Boundary reviewed|Decision|
|---|---|
|lib/market_identity, asset_universe, SymbolWorkstation, ProgressiveSymbolWorkstation|Preserve existing routes. Issuer, listing and contract IDs are separate. No live directory lookup.|
|news, news_intelligence, news_asset_linker, catalyst_graph, event_asset_graph, workspace_event_linker|Keep legacy news workflow. Use closed local documents with revision and knowledge time for this graph.|
|map_news_event_fusion, osint_entity_matcher, pages/6_News|Keep approximate World layers. Expose explicit evidence for simulated links. No causal inference from proximity.|
|fundamentals, openbb_fundamental_factor, static/api-fixtures/news and financial-fundamentals|No guaranteed publication/revision alignment with the study. Do not silently join or fetch.|
|WatchlistDesk, FinanceChart, MarketMapScreener, orbit/Runtime, QuantChart|Keep existing charts and execution evidence. Share canonical routes and a contextual comparison surface. No broker functions.|

Behavior only. No third-party screenshots, code, text, logos, map tiles or pricing feeds incorporated. See the supporting URLs in the QA report.
