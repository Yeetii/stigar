# Lazy-load optional /app overlays

Objective: Keep optional map overlays out of the initial `/app` bundle by loading them on demand, and split heavy vendors into stable cacheable chunks. Branch: `perf/lazy-load-app-overlays`. Delivery: single work unit (under 400 authored lines); no PR created by the agent. Test runner: `pnpm --dir website test`, `pnpm --dir website lint`, `pnpm --dir website build`.

## Specs

S1. User request (verbatim): "yes do 1" — referring to the investigation recommendation: "Lazy-load optional `/app` overlays + add `manualChunks`". Authorized scope: the optional overlay packages rendered in `website/src/routes/[[language]]/app/+page.svelte` behind `{#if $activeOverlayPackages?.includes(id)}` and the `build.rollupOptions.output.manualChunks` config in `website/vite.config.ts`.

S2. Acceptance: each optional overlay package (`visited`, `peaks-parks`, `poi`, `races`, `trails`, `statshunters`, `weather`, `meshcore`) is loaded through a dynamic `import()`, so its component code is absent from the entry chunk and present in a separate lazy chunk. Default `activeOverlayPackages` is `[]`, so a fresh user downloads no overlay code until activation. Verified: 12 lazy chunks referenced from the `/app` node; `trafikverket` (WebcamsLayer) absent from the app node and present in one lazy chunk.

S3. Acceptance: repeated toggling of a package reuses the same loaded module; a failed load is not cached permanently (a later activation retries). Verified by 4 unit tests in `lazy-overlays.test.ts`.

S4. Acceptance: existing always-mounted components, overlay controller behaviour, keyboard quick-switch, meshcore admin gate (`$adminKey`), and the embed route's static import of `OverpassLayerInit` keep working; no unrequested behaviour changes. Verified by full suite and build; template conditions and admin gate unchanged.

S5. Acceptance: `pnpm --dir website test`, `pnpm --dir website lint`, and `pnpm --dir website build` pass, and built client output shows overlay components in separate chunks. Verified: 40 files / 294 tests pass, build succeeds; one pre-existing Prettier warning in `highways-overlay.ts` (file untouched).

S6. User request (verbatim): "ok try improving StreetViewControl/mapillary-js, ElevationPanel/chart.js too". Authorized scope: defer `mapillary-js` (runtime + CSS) so it is not in the initial `/app` graph, and defer `chart.js/auto` so it is not in the initial `/app` graph, without changing the visible controls or panel behaviour.

S7. Acceptance for Chart.js: `elevation-profile.ts` no longer statically imports `chart.js/auto`; Chart.js loads once on first `ElevationProfile` construction, registers `chartjs-plugin-zoom`, applies the same font default, and all existing chart behaviour (tooltips, overlays, subscriptions) is unchanged. The homepage and embed route keep working.

S8. Acceptance for Mapillary: `mapillary.ts` no longer statically imports the `mapillary-js` runtime or CSS; the viewer is created on first activation (`add()`), errors are surfaced, and `remove()`/`closePopup()`/mouse-enter behaviour is unchanged. `StreetViewControl` keeps its toggle, source switch and Google fallback.

## Tasks

- T1 — S3: add `createOverlayLoader` helper with promise cache + failure eviction, plus `lazy-overlays.test.ts` (RED → GREEN). Route: inline. Status: done (RED: cannot find module; GREEN: 4/4 pass). Commit: ba3f8610.
- T2 — S1, S2, S4: replace the 12 static overlay imports and 8 conditional template groups in `app/+page.svelte` with dynamic loading through the helper. Route: inline. Status: done. Commit: ba3f8610.
- T3 — S1, S5: add vendor chunk grouping in `website/vite.config.ts` using Rolldown's `codeSplitting.groups` (Vite 8's supported form of manual chunking). Route: inline. Status: done — single MapLibre group only; see L4. Commit: ba3f8610.
- T4 — S5: build, inspect emitted chunks, run full tests + lint. Route: inline. Status: done. Commit: ba3f8610.
- T5 — S7: defer `chart.js/auto` in `elevation-profile.ts` by folding it into the existing async initialization promise. Route: inline. Status: done. Commit: feaf8de2.
- T6 — S8: defer the `mapillary-js` runtime and CSS in `mapillary.ts` behind an idempotent lazy viewer initializer. Route: inline. Status: done. Commit: feaf8de2.
- T7 — S6-S8: verify full suite, lint, build, and chunk placement for both vendors. Route: inline. Status: done. Commit: feaf8de2.

Test-first note for T5/T6: no runnable deterministic unit test covers `ElevationProfile` or `MapillaryLayer` (their dependencies are DOM/browser-only), so RED→GREEN is not applicable; proportionate proof is the existing full suite plus build-output inspection of chunk placement.

## Log

L1: "yes do 1" (2026-11-20) — user accepted investigation item 1 verbatim: "Lazy-load optional `/app` overlays + add `manualChunks`".

L2: Exploration found `activeOverlayPackages` defaults to `[]` in `settings.ts:471`, so fresh users load zero overlays; `OverpassLayerInit` is also statically imported by `Embedding.svelte:7` (separate embed route); overlay components take no props. Chosen design: tiny injectable `createOverlayLoader` helper (testable cache + failure eviction) plus `{#await}` blocks in the route template. All tasks inline: no parallel units and no context-backstop reason, so no writer trigger.

L3: Measured against a detached `HEAD` worktree (client build emitted; its prerender step failed in the scratch copy because env/base config was not copied, so only client JS was compared). `/app` node: 1,682,373 B → 1,631,851 B (−50,522 B, −3.0%). The 12 lazy chunks total 46,101 B. Total chunk bytes: 3,542,431 B → 3,603,991 B (+1.7%, chunk overhead). Correction: my earlier claim that this was the "biggest mobile first-load win" was overstated — the optional overlays are small; the app chunk is dominated by MapLibre and always-mounted panels.

L4: Vendor grouping A/B under Rolldown: no groups 85 chunks / 3,604,538 B; four groups 89 / 4,660,811 B (+1.06 MB duplication); two groups 87 / 4,660,911 B; single MapLibre group 86 / 3,603,991 B. Kept only the single group; a second group reintroduced ~1 MB of duplicated shared modules. `chartjs-plugin-zoom` deliberately stays ungrouped so its on-demand import remains lazy.

L5: Next candidate for a real first-load win (not authorized in this task): lazy-load always-mounted heavy panels such as `StreetViewControl` (mapillary-js) and `ElevationPanel` (chart.js), which dominate the 1.6 MB `/app` node.

L6: Commits ba3f8610 (implementation) and 9456023f (evidence). RDD mode on (global); `gentle-ai review assess --base-ref d0d5e5de --committed-only --json` → risk `medium`, `review_due: false`, reason `under_budget`; no native review and no independent verifier (no high-risk item). Worktree clean at close.

L7 (2026-11-22): user asked to defer the two remaining heavy vendors too: "ok try improving StreetViewControl/mapillary-js, ElevationPanel/chart.js too". Exploration: `ElevationProfile.svelte` is statically imported by the homepage, embed route and `ElevationPanel`, so component-level lazy-loading cannot remove Chart.js from the homepage; deferring the Chart.js module inside `elevation-profile.ts` is the single lever for all three. `MapillaryLayer` is imported only by `StreetViewControl`, so deferring the mapillary-js runtime/CSS inside `mapillary.ts` needs no component changes. Both keep their public APIs and visible behaviour.

L8 (2026-11-22): T5 folded `chart.js/auto` into the existing async init `Promise.all` in `elevation-profile.ts` (type-only imports retained for `Chart`, `ChartOptions`, `ChartEvent`; font default applied on load). T6 replaced the static mapillary-js runtime/CSS imports with an idempotent `ensureViewer()` called from `add()`, with failure eviction and a null guard in `onMouseEnter`. Verification: 294 tests pass, lint clean apart from the pre-existing `highways-overlay.ts` warning, full build + prerender succeeds. `/app` node: 1,631,851 B → 573,580 B (−1,058,271 B, −65%). Total client JS stays roughly constant (~5.9 MB), so this is moved code, not duplication. Mapillary chunk is referenced only by a dynamic `import()` in the app node; Chart.js internals are absent from the app node entirely. `mapillary.<hash>.css` is emitted as a separate lazy asset. Test-first exception: no runnable unit test covers these DOM-only classes, so proof is the full suite plus build-output inspection.
