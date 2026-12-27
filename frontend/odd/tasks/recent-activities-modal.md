# Recent activities modal — easy access, metrics, processing status, discoveries
Branch: `feat/recent-activities-modal` in both `/Users/erik/Code/Erik/trailscope` (frontend) and `/Users/erik/Code/Erik/strava` (backend, .NET solution). Delivery: work-unit commits per repo, ask-on-risk chain strategy. Test runner: frontend `pnpm --dir website lint` / `pnpm --dir website test` (Vitest) / `pnpm --dir website build`; backend `dotnet build` + `dotnet test` in the strava repo.

## Specs

S1. "Lättåtkomlig modal med senaste aktiviteter och deras beräknade meteiker" — a dedicated modal listing the user's recent Strava activities with their metrics: distance, moving time, elevation gain, sport type. Reached from a dedicated button in the map toolbar (same `CustomControl` style as Strava/Garmin buttons), visible only when signed in. Per user decision 2026-12-08: full scope (backend + frontend) and dedicated toolbar button.

S2. "Should be able to see list of recent activities" — the modal lists the 20 most recent activities, newest first. Each row links to the Strava activity (existing pattern in `StravaStatusModal`). Loading, error-with-retry, empty, and 401 (treated as empty, not an error) states follow the sibling modal patterns.

S3. "For each activity should see a small render of the route, name, length, etc" — each row shows the route thumbnail via the existing `StravaPolylinePreview`, the activity name (fallback "Unnamed activity"), local start date, and metrics: distance (km, 1 decimal), moving time ("1 h 30 min" / "45 min"), elevation gain (m), sport type. Null metrics render as absent/"—" without breaking layout.

S4. "For each activity should see processing status if not done yet" — each row shows per-stage status chips (peaks / paths / areas) with at least pending vs done, matching the current `StravaStatusModal` badges. The modal polls every 10 s while open, gated on `document.visibilityState === 'visible'` (existing pattern in `StravaStatusModal`), so pending items update live. The exact `ActivityProcessingStatus` shape is frozen on the backend; the frontend may derive richer states (queued/processing/excluded) from its optional fields, defensively.

S5. "For each activity should see new peaks, paths, regions" — each row shows the activity's discoveries that were NEW to the user: the peaks summited, paths visited, and areas/regions entered whose first-ever visit is attributed to this activity. Shown as chips with counts (e.g. "+2 peaks · 1 path · 3 areas") plus names where available (peak name + elevation, path name, area name with area type). Discovery data comes from the backend extension below.

## API contract (backend extension, frozen)

`GET /api/activityStatuses?limit=N` (session-authenticated, camelCase JSON) — each item gains these fields in addition to the existing ones (which stay byte-identical):

```jsonc
{
  // ...existing fields unchanged: activityId, activityName, startDateLocal, summaryPolyline, processingStatus
  "sportType": "TrailRun",            // string | null
  "distance": 21500.0,                 // number | null, metres
  "movingTime": 5400,                 // number | null, seconds
  "totalElevationGain": 850.0,        // number | null, metres
  "newDiscoveries": {                 // always present (object with arrays, possibly empty)
    "peaks":   [{ "name": "Galdhøpiggen", "elevation": 2469 }], // name | null, elevation | null
    "paths":   [{ "name": "Kungsleden" }],                     // name | null (unnamed paths allowed)
    "areas":   [{ "name": "Sarek", "areaType": "protected_area" }] // areaType: "country" | "region" | "protected_area"
  }
}
```

Attribution rule (backend): an entity (peak / path highway / area) is "new" for activity X iff X holds the `MIN(a.start_date_local)` among the user's activities linked to that entity; ties broken deterministically by the lower activity id. This mirrors the existing `firstAscent` / paths `SummarySql` attribution patterns. Caveat, accepted by design: attribution is by activity date, so an unprocessed older activity can later claim a discovery; the polling UI reflects updates. No DB schema changes — the junction tables (`activity_summits`, `activity_visited_tiles`, `activity_visited_areas`) are read as-is. Compute discoveries only for the returned page (limit items), in SQL where possible (no N+1).

Deployment order tolerance: a new frontend against an old backend must render gracefully (missing fields → "—", no crash).

## Tasks

- T1 — S3 metrics — delegated (W1, strava repo) — DONE. `ActivityStatusDto` + SportType/Distance/MovingTime/TotalElevationGain (float?, matching entity); existing fields untouched. Commit: fa146aa (strava).
- T2 — S5 discoveries — delegated (W1, strava repo) — DONE. `ActivityFirstVisitQueries.cs` (DISTINCT ON + MIN(start_date_local), id tie-break, SQL-side page filter) + `ActivityNewDiscoveryResolver.cs` (peak/path/area name+type resolution mirroring GetSummitsStats/GetVisitedAreas). Commit: fa146aa (strava).
- T3 — S1–S4 logic — delegated (W2, trailscope) — DONE. `recent-activities.ts` + 17 Vitest tests, RED→GREEN observed (1 suite fail before module existed → 17/17). Commit: f18c129f.
- T4 — S1, S2 modal + entry — delegated (W2, trailscope) — DONE. `RecentActivitiesModal.svelte` (10 s visibility-gated polling, 401-as-empty), `RecentActivitiesButton.svelte` (authenticated toolbar control), mount in `app/+page.svelte`, "Recent activity processing" section removed from `StravaStatusModal` (cards/last-updated/error+retry/profile polling kept), `GET /activityStatuses` documented in `API.md`. Commit: f18c129f.
- T5 — all — seam verification — inline (parent) — DONE. Backend: `dotnet build` 0 warnings/0 errors; `dotnet test Stigar.Workers.Tests` 415/415 (incl. pre-existing GetActivityStatusesTests against the extended endpoint); Core.Tests 284 pass + 46 fail — ALL 46 are the pre-existing `Postgres` Testcontainers collection failing with DockerUnavailableException (no Docker daemon locally; identical for pre-existing Postgres test files; the 5 new PostGIS attribution tests are in that CI-only collection, RED not claimed locally). Frontend: `pnpm --dir website test` 42 files / 329 tests passed; `pnpm --dir website lint` clean (only the pre-existing highways-overlay prettier warning); `pnpm --dir website build` passed (prerender + sitemap); pre-commit hook re-ran lint + related tests on commit. Differential check: no residual `activityStatuses`/`StravaPolylinePreview`/`fetchActivityStatuses` references in `StravaStatusModal`; diff confined to declared surfaces in both repos (strava's unrelated untracked `deploy/scripts/diagnose-spatial-queries.sql` unstaged and untouched). RDD assess (per work unit, base-ref main, committed-only): both repos `risk: medium`, `review_due: false` (`under_budget`); no review transaction started.

## Log

L1: "**Senaste aktiviteter**\n- Lättåtkomlig modal med senaste aktiviteter och deras beräknade meteiker\n- Should be able to see list of recent activities\n- For each activity should see a small render of the route, name, length, etc\n- For each activity should see processing status if not done yet\n- For each activity should see new peaks, paths, regions"

L2: 2026-12-08 — User decisions via choice page: (1) scope = "Backend + frontend (rekommenderas)" — extend the `activityStatuses` API in the sibling `strava` repo with metrics + per-activity discoveries, then build the modal in `website`; (2) entry = "Egen knapp i kartverktygsraden (rekommenderas)" — a dedicated map-toolbar button visible only when signed in; the activity list moves out of the sync-status modal, which then shows only counters.

L3: 2026-12-08 — Exploration (backend map by delegated explorer, spot-checked `GetActivityStatuses.cs`): `GET /api/activityStatuses` = `Stigar.Api/Endpoints/User/GetActivityStatuses.cs` (session auth; `ActivityStatusDto` has id/name/startDateLocal/summaryPolyline/processingStatus only; loads all user activities in memory, limit 1–100 default 10, ordered by start_date_local DESC). All Strava metrics already persisted on `Stigar.Core/Models/Activity.cs` (Distance, MovingTime, TotalElevationGain, SportType, etc.). Per-activity attribution exists in junction tables (`activity_summits`, `activity_visited_tiles` with `highway_ids[]`, `activity_visited_areas`) with unused `GetByActivity` repo methods; no discoveries endpoint exists. "New" is derivable via MIN(start_date_local) joins — the same pattern as `firstAscent` in `GetAllSummitedPeaks.cs` and paths `SummarySql` in `ActivityJunctionRepositories.cs`. Junction `created_at` is NOT usable (rows deleted/reinserted per reprocessing; DB-default NOW()). Area names/types resolve at read time like `GetVisitedAreas.cs` (protected areas ∪ admin boundaries ∪ synthesized `country:XX`). `lastProcessingError` is only ever cleared, never written. Frontend: entry points are `StravaAuth.svelte` (dropdown → status/routes modals), `app/+page.svelte` mounts map controls; `StravaPolylinePreview` renders SVG thumbnails from summary polylines; sibling modals use hardcoded English copy (locale JSON is Crowdin-managed — do not add keys).

L4: 2026-12-08 — Branches created: `feat/recent-activities-modal` in both repos. strava repo was on clean `main` (one unrelated untracked `deploy/scripts/diagnose-spatial-queries.sql` left untouched).

L5: 2026-12-08 — Close. Route: T1+T2 delegated to one backend writer, T3+T4 delegated to one frontend writer (Writer trigger: two independent units with disjoint edit surfaces across two repositories, launched in one turn); T5 seam verification inline. Evidence in the Tasks section. Risk: none (additive optional API fields, no schema change, no shared-code break; junction tables read-only). Deviations: none on the wire; two implementation notes — metrics are `float?` matching the entity, and unresolvable areas are omitted rather than emitting a fourth areaType. Discovery chips render as consistent `+N kind(s)` labels rather than the doc's mixed example. Commits: strava `fa146aa` (one work unit); trailscope `f18c129f` (code) + `870df90c` (feature doc) — trailscope pre-commit hook auto-runs website lint + related tests. Both branches unpushed; push/PR remain the user's decision. Delivery: each repo under one work-unit commit; no chain strategy needed. Pending (environmental, not failures): the 5 new PostGIS attribution tests (Testcontainers) execute only in CI — Docker daemon absent locally; `dotnet test Stigar.Core.Tests` shows the pre-existing 46 Postgres-collection failures identical to baseline on machines without Docker. Visual verification of the modal against a live backend not performed (no local API session available in this session).

L6: 2026-12-09 — CI fix (user-supplied GitHub Actions output): the only failing test was `HighwayFirstVisits_AttributeAcrossTilesAndReturnShardTiles` — `GetHighwayTileVisitsAsync` returned one row per (activity, tile), so a highway linked by several page activities (`way/10` in both the older and the newer activity's tile rows) was duplicated. Root cause: `HighwayTileVisitSql` lacked `DISTINCT ON (highway_id)`. Fix: DISTINCT ON with the same first-visit ordering (`start_date_local, activity id`, then lowest tile) — one row per highway, deterministic. The resolver was unaffected (it dedupes tiles and builds paths from `GetHighwayFirstVisitsAsync`, which passed in CI). Local verification: `dotnet build` 0 warnings/0 errors, `dotnet test Stigar.Workers.Tests` 415/415; the PostGIS test itself still requires Docker and is CI-verified (the other 45 Postgres tests passed in CI). Commit: strava `3b7e858`.
