# Highway refresh per zoom and user-triggered map refresh

Objective: make highway tile refresh work at every zoom level, make it user-accessible (rate-limited per user/IP) from a map right-click menu, and fix move/zoom tile loading. Branch: `feat/highways-refresh-per-zoom`. Delivery: ask-on-risk; forecast ~420 authored lines across backend + frontend. Test runner: `dotnet test backend/strava.sln`, `pnpm --dir frontend/website test`, `pnpm --dir frontend/website lint`.

## Specs

S1. "There is still issues with refreshing highways is producting mixed results, some in the tile get refreshed but not all. And not at all zooms."
- Backend `RefreshTileAsync` must refresh the underlying canonical z12 shards for every zoom: for `z < 12` rebuild the intersecting z12 shards (not only the index JSON), then rebuild the index. For `z >= 12` refresh the shard(s) that serve the tile (z13+ maps to its parent z12 shard) and rebuild the tile.
- A z12 tile refresh must also rebuild the directly adjacent z12 shard when a way that overlaps the shared edge exists in the refreshed shard, so neighboring tiles do not stay stale (seam behavior).
- `ShardFeatureClient.RefreshShards` must be bounded (parallelism cap) and must not fail the whole refresh when one shard fails; it returns partial results and the tile build still succeeds for the shards that did rebuild.

S2. "make refreshing not an admin action. Let every user do it but rate limit it heavily by user/ip."
- `GET /api/tiles/highways/{z}/{x}/{y}.pbf?forceRefresh=true` stays the refresh trigger, but the admin-key requirement is removed. Any authenticated user (session cookie or Bearer session token, via `UserAuthenticationService`) may call it. Anonymous callers get 401.
- Heavy rate limiting: an in-memory sliding/fixed-window limiter partitioned by authenticated userId AND by client IP, configured with small limits (e.g. 1 refresh request per 60 s per user and per IP, burst 3). Return 429 with `Retry-After` when exceeded. Limits are configurable via `AppConfig` (`HighwayRefresh:UserLimit`, `HighwayRefresh:UserWindowSeconds`, etc., with safe defaults).
- Client IP resolution trusts `X-Forwarded-For` (Tailscale Funnel sets it) only from the local proxy; the first hop from XFF is used for Funnel/local requests, otherwise `RemoteIpAddress`. Verify with unit tests that a forged XFF from a non-proxy peer is not trusted or that limiter still keys on the real peer.

S3. "It should be an action accessible by right clicking on the map."
- On the map right-click (contextmenu), when the highways overlay is enabled (trails overlay package or `showHighwaysOverlay`), show a context menu item "Refresh highways here" that refreshes the visible highway tiles at every zoom: the current viewport's tile coordinates at the clamped tile zoom (z7..16), including low-zoom ancestor behavior, plus any zoomed descendant cache entries.
- The frontend must request refresh per tile (or a small batch) through the same authorized endpoint, handle 401 (prompt login/no-op), and 429 (toast with retry-after).
- Refresh must evict/replace IDB entries for the refreshed tiles, descendants z13-16, and low-zoom ancestors, then reload only those tiles in MapLibre (use `map.refreshTiles(sourceId, tileIds)` when available; fall back to `setTiles` bust).
- Do not treat `Cache-Control: no-store` on a complete force-refresh response as incomplete: completeness is decided by `X-Tile-Incomplete` only, so forced tiles are cached as complete and the stale-while-revalidate loop stops. `X-Tile-Source-Written-At` should still be set and stored.
- Keep the existing debug overlay z12 click path working for admins (it can call the same public refresh now).

S4. "Including move" — fix move/zoom tile loading:
- Do not abort queued fetches on every `move`/`zoom` event: `handleViewportChange('refresh')` should re-sort priorities without bumping `viewportGeneration`/pruning queued fetches. Bump generation only on `moveend`/`zoomend` (settle) or when the interaction generation changes.
- On `movestart`/`zoomstart` ('begin') keep aborting obsolete active fetches only once per interaction, not repeatedly; queued fetches keep the generation of the current interaction so they are not pruned while panning.
- In the protocol handler, an aborted/abort-signal request must still settle MapLibre's tile (throw AbortError is handled by MapLibre when tile.aborted; when MapLibre swallowed undefined previously the tile stayed pending). Fix `canonicalKey` to read `e.coord?.canonical` as well as `e.tile?.tileID?.canonical` so pending/failed tracking works.
- `onMoveEnd` must schedule the data refresh without depending on `areTilesLoaded()` alone: after moveend, refresh when tiles settle or after a short fallback timeout, so the overlay data is not stranded waiting for `idle`.

S5. Non-goals: do not change highway zoom profile thresholds, do not remove the debug overlay, do not change the admin-only admin boundary refresh.

## Tasks

T1. S1 — Backend refresh at all zooms + seam shards + partial refresh. Route: inline. Status: DONE — `BlobTileService.RefreshTileAsync` refreshes intersecting z12 shards for z<12 then rebuilds index; `RefreshTilesAsync` batch; `RefreshShardsWithSeamsAsync` + `FindSeamNeighborShardKeysAsync` rebuild adjacent shards when owned features touch a shard edge; `ShardFeatureClient.RefreshShards` returns `ShardRefreshResult` with partial failures. Evidence: `ShardStackTests` 18/18.
T2. S2 — Public authenticated forceRefresh + heavy per-user/per-IP rate limiting + client IP trust. Route: inline. Status: DONE — `HighwayRefreshRateLimiter` (HighwayRefresh:* keys, defaults 3/300s user, 6/300s IP), `HighwayRefreshClientIp` trusts loopback XFF, `GetHighwayTilePbf` 401/429+Retry-After, `POST /api/tiles/highways/refresh` batch endpoint. Evidence: `HighwayRefreshEndpointTests` 12/12, full `Stigar.Workers.Tests` 479/479.
T3. S3 — Frontend right-click "Refresh highways here", protocol completeness fix, targeted MapLibre refresh + descendant eviction. Route: inline. Status: DONE — `CoordinatesPopup` right-click popup (open right-click on map when highways overlay enabled) gains "Refresh highways here" button in `TrackpointPopup`; `runHighwayRefreshAction` maps 401/429/errors to toasts; `refreshHighwaysInViewport` posts canonical z12 batch (max 64 nearest center), evicts canonical+ancestors+descendants; `scheduleTargetedHighwayTileRefresh` uses `map.refreshTiles` with `setTiles` fallback; `isHighwayTileResponseIncomplete` is X-Tile-Incomplete only; `forceRefreshHighwayTile` targets canonical tile. Evidence: `highways-overlay` tests 28/28, site 416/416.
T4. S4 — Move/zoom generation + tile tracking + idle fallback. Route: inline. Status: DONE — queue only prunes aborted signals; move/zoom re-sorts by priority without aborting; `Fetch` passes MapLibre AbortSignal; `canonicalKey` reads `coord.canonical`; `scheduleRefreshHighwaysData` falls back after 400ms when tiles not loaded; `getVisibleHighwayTilesForRefresh` uses floor tile zoom.
T5. Docs (`backend/API.md` highway tile section) + tests + full verification. Route: inline. Status: DONE — `backend/API.md` documents `GET /tiles/highways/{z}/{x}/{y}.pbf` auth/rate-limit/headers and `POST /tiles/highways/refresh`; bruno request added; frontend tests/lint/build pass; backend Workers tests pass (Core Testcontainers tests fail only due to unavailable Docker, pre-existing).

## Log

L1 (2026-12-28): "There is still issues with refreshing highways is producting mixed results, some in the tile get refreshed but not all. And not at all zooms. Investigate what can be done to improve the situation, don't start anything yet. Including move" — investigated read-only and reported root causes.

L2 (2026-12-28): "Yes get on it. While building "Make refresh explicit per zoom" make move to make refreshing not an admin action. Let every user do it but rate limit it heavily by user/ip. It should be an action accessible by right clicking on the map." — authorized implementation on branch `feat/highways-refresh-per-zoom`; feature doc created.
