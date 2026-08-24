/**
 * Highways overlay — MapLibre custom protocol + IndexedDB cache.
 *
 * Tile loading is fully delegated to MapLibre via the `idb-highways://` protocol.
 * The protocol handler checks IndexedDB first; on a miss it fetches from the API
 * and stores the result. MapLibre owns all scheduling, cancellation, and viewport
 * management.
 *
 * API contract
 * ============
 * GET /api/tiles/highways/{z}/{x}/{y}.pbf
 *   200 OK — Mapbox vector tile payload containing highway LineStrings with OSM tags.
 */

import maplibregl from 'maplibre-gl';
import { writable, derived, get } from 'svelte/store';
import { config } from '$lib/config';
import { db } from '$lib/db';
import {
    buildHighwayTileUrl,
    getDescendantHighwayTileCoordinates,
    getHighwayTileSourceWrittenAt,
    getStoredHighwayTileCoordinates,
    fetchHighwayTile,
    isHighwayTileResponseIncomplete,
    HIGHWAY_TILE_PROTOCOL,
    HIGHWAYS_TILE_TTL,
    normalizeWrappedTileX,
    parseHighwayProtocolTileUrl,
    type HighwayTileResult,
} from '$lib/components/map/highways-overlay/highway-tiles';
import {
    HIGHWAYS_VECTOR_SOURCE_ID,
    HIGHWAYS_VECTOR_LAYER_IDS,
    HIGHWAYS_VISITED_GEOJSON_SOURCE_ID,
    VISIT_COUNT_STATE_KEY,
} from '$lib/components/map/trails/highways-style';
import {
    HIGHWAYS_MAX_ZOOM,
    HIGHWAYS_RENDER_MIN_ZOOM,
    HIGHWAYS_TILE_ZOOM,
} from '$lib/components/map/zoom-constants';
import { visitedPathVisitCounts } from '$lib/stores/visited-paths';
import { loadVisitedTilesForViewport } from './visited-tiles';

// ── Protocol registration ────────────────────────────────────────────────────

let protocolRegistered = false;
let attachedMapInstance: maplibregl.Map | null = null;

export function registerHighwayTileProtocol() {
    if (protocolRegistered) return;
    protocolRegistered = true;

    // Debounce the cache bust so that multiple z12 tiles loading at the same time
    // only trigger a single setTiles call.
    let bustPending = false;
    function scheduleBust() {
        if (bustPending) return;
        bustPending = true;
        setTimeout(() => {
            bustPending = false;
            bustHighwaysTileCache();
        }, 0);
    }

    const revalidatingTiles = new Set<string>();

    // Limit simultaneous network fetches so rapid zoom changes don't fan out
    // into dozens of in-flight requests, each of which still costs a browser
    // connection slot and JS overhead even when the abort signal fires.
    const MAX_CONCURRENT_TILE_FETCHES = 8;
    let activeNetworkFetches = 0;
    const networkFetchQueue: Array<() => void> = [];

    function acquireFetchSlot(signal: AbortSignal): Promise<void> {
        if (activeNetworkFetches < MAX_CONCURRENT_TILE_FETCHES) {
            activeNetworkFetches++;
            return Promise.resolve();
        }
        return new Promise<void>((resolve, reject) => {
            function tryResolve() {
                signal.removeEventListener('abort', onAbort);
                resolve();
            }
            function onAbort() {
                const idx = networkFetchQueue.indexOf(tryResolve);
                if (idx >= 0) {
                    networkFetchQueue.splice(idx, 1);
                }
                reject(new DOMException('Aborted', 'AbortError'));
            }
            networkFetchQueue.push(tryResolve);
            signal.addEventListener('abort', onAbort, { once: true });
        });
    }

    function releaseFetchSlot(): void {
        // Transfer the slot to the next queued request, or decrement if empty.
        while (networkFetchQueue.length > 0) {
            const next = networkFetchQueue.shift()!;
            next();
            return;
        }
        activeNetworkFetches--;
    }

    maplibregl.addProtocol(HIGHWAY_TILE_PROTOCOL, async (params, abortController) => {
        const { z, x, y } = parseHighwayProtocolTileUrl(params.url);
        const now = Date.now();

        const cached = await db.highwaytiles.get([z, x, y]);

        // Short-circuit if MapLibre cancelled this tile while the IDB lookup ran
        // (e.g. the user zoomed past this zoom level). Prevents starting a network
        // fetch for a tile that is no longer needed.
        if (abortController.signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
        }

        const isFreshEntry =
            cached !== undefined &&
            (cached.z == null || cached.z === z) &&
            cached.payload.byteLength > 0 &&
            now - cached.time < HIGHWAYS_TILE_TTL;

        if (isFreshEntry && cached !== undefined) {
            if (cached.isComplete !== false) {
                // Fast path: fresh complete entry — serve from cache.
                return { data: cached.payload };
            }

            // Stale-while-revalidate: incomplete but fresh — serve cached payload
            // and re-fetch in the background. If the API returns updated or
            // now-complete data, update IDB and bust MapLibre's tile cache.
            const stalePayload = cached.payload;
            const revalKey = `${z},${x},${y}`;
            if (!revalidatingTiles.has(revalKey)) {
                revalidatingTiles.add(revalKey);
                (async () => {
                    try {
                        const freshResponse = await fetch(
                            buildHighwayTileUrl(config.apiUrl, z, x, y)
                        );
                        if (!freshResponse.ok) return;
                        const freshPayload = await freshResponse.arrayBuffer();
                        const freshIsComplete = !isHighwayTileResponseIncomplete(
                            freshResponse.headers
                        );
                        if (
                            freshIsComplete ||
                            freshPayload.byteLength !== stalePayload.byteLength
                        ) {
                            db.highwaytiles
                                .put({
                                    z,
                                    x,
                                    y,
                                    time: Date.now(),
                                    payload: freshPayload,
                                    isComplete: freshIsComplete,
                                    sourceWrittenAt: getHighwayTileSourceWrittenAt(
                                        freshResponse.headers
                                    ),
                                })
                                .catch(() => {});
                            // Only bust MapLibre's tile cache when the tile transitions to
                            // complete. Busting for still-incomplete updates would cause
                            // MapLibre to re-request all tiles, triggering another round of
                            // stale-while-revalidate fetches and an infinite loop.
                            if (freshIsComplete) {
                                scheduleBust();
                            }
                        }
                    } catch {
                        // Ignore background revalidation errors.
                    } finally {
                        revalidatingTiles.delete(revalKey);
                    }
                })().catch(() => {});
            }
            return { data: stalePayload };
        }

        // Throttle concurrent network fetches so rapid zoom changes don't spawn
        // dozens of in-flight requests. Queued requests respect the abort signal
        // and are dropped without fetching if MapLibre cancels them first.
        let fetchSlotAcquired = false;
        try {
            await acquireFetchSlot(abortController.signal);
            fetchSlotAcquired = true;

            // Re-check after potentially waiting in the queue.
            if (abortController.signal.aborted) {
                throw new DOMException('Aborted', 'AbortError');
            }

            const response = await fetch(buildHighwayTileUrl(config.apiUrl, z, x, y), {
                signal: abortController.signal,
            });

            if (!response.ok) {
                throw new Error(`Highway tile ${z}/${x}/${y}: ${response.status}`);
            }

            const payload = await response.arrayBuffer();
            const isComplete = !isHighwayTileResponseIncomplete(response.headers);

            // Release the slot as soon as the body is consumed so queued requests
            // can start; the remaining work is purely local (IDB writes, bust).
            releaseFetchSlot();
            fetchSlotAcquired = false;

            if (z >= HIGHWAYS_TILE_ZOOM && isComplete && payload.byteLength > 0) {
                db.highwaytiles
                    .put({
                        z,
                        x,
                        y,
                        time: now,
                        payload,
                        sourceWrittenAt: getHighwayTileSourceWrittenAt(response.headers),
                    })
                    .catch(() => {});

                if (z === HIGHWAYS_TILE_ZOOM) {
                    // Check whether any low-zoom ancestor tiles were previously marked
                    // incomplete (IDB entries with a zero-length payload used as persistent
                    // markers). If so, clear the markers and bust MapLibre's tile cache so
                    // those ancestor tiles are re-fetched with the now-available z12 data.
                    // Run as fire-and-forget so MapLibre receives the tile data immediately.
                    (async () => {
                        const ancestorKeys: [number, number, number][] = [];
                        for (let tz = HIGHWAYS_RENDER_MIN_ZOOM; tz < HIGHWAYS_TILE_ZOOM; tz++) {
                            const dz = HIGHWAYS_TILE_ZOOM - tz;
                            ancestorKeys.push([tz, x >> dz, y >> dz]);
                        }
                        const ancestors = await Promise.all(
                            ancestorKeys.map((k) => db.highwaytiles.get(k))
                        );
                        const incompleteKeys = ancestorKeys.filter(
                            (_, i) => ancestors[i] !== undefined
                        );
                        if (incompleteKeys.length > 0) {
                            db.highwaytiles.bulkDelete(incompleteKeys).catch(() => {});
                            scheduleBust();
                        }
                    })().catch(() => {});
                }
            } else if (z < HIGHWAYS_TILE_ZOOM) {
                if (payload.byteLength > 0) {
                    // Cache low-zoom tiles (complete or incomplete) with their actual payload
                    // so they can be served immediately on subsequent requests. Incomplete
                    // entries trigger stale-while-revalidate the next time they are requested.
                    db.highwaytiles
                        .put({
                            z,
                            x,
                            y,
                            time: now,
                            payload,
                            isComplete,
                            sourceWrittenAt: getHighwayTileSourceWrittenAt(response.headers),
                        })
                        .catch(() => {});
                }
            }

            return { data: payload };
        } finally {
            if (fetchSlotAcquired) {
                releaseFetchSlot();
            }
        }
    });
}

// ── Stores ───────────────────────────────────────────────────────────────────

/** Merged GeoJSON of all currently-visible highway features (for elevation profile, unexplored, etc.) */
export const highwaysData = writable<GeoJSON.FeatureCollection>({
    type: 'FeatureCollection',
    features: [],
});

const _currentZoom = writable<number>(12);
/** The zoom level at which highway tiles are currently being rendered. */
export const highwayCurrentZoom = derived(_currentZoom, (z) => z);

// ── Debug tile tracking ──────────────────────────────────────────────────────

export type DebugTileInfo = {
    x: number;
    y: number;
    status: 'loaded' | 'pending' | 'failed' | 'canceled' | 'unknown';
    featureCount: number;
};

export const debugHighwayTiles = writable<DebugTileInfo[]>([]);

// ── Map attachment ───────────────────────────────────────────────────────────

type TileDataEvent = maplibregl.MapSourceDataEvent & {
    sourceId: string;
    tile?: { tileID?: { canonical?: { z: number; x: number; y: number } } };
};

function canonicalKey(e: TileDataEvent): string | null {
    const c = e.tile?.tileID?.canonical;
    return c ? `${c.z},${c.x},${c.y}` : null;
}

/**
 * Attach highways data tracking to a map instance.
 * Returns a cleanup function that removes the listeners.
 */
export function attachHighwaysToMap(mapInstance: maplibregl.Map): () => void {
    attachedMapInstance = mapInstance;
    const pendingTiles = new Set<string>();
    const failedTiles = new Set<string>();

    function refreshHighwaysData() {
        // Kick off visited tile loads for the current viewport (no-ops for
        // already-loaded tiles, so cheap after warm-up).
        loadVisitedTilesForViewport(mapInstance);

        const layerIds = [
            HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
            HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashed,
        ].filter((id) => mapInstance.getLayer(id) != null);
        const features =
            layerIds.length > 0
                ? mapInstance.queryRenderedFeatures(undefined, { layers: layerIds })
                : [];
        highwaysData.set({ type: 'FeatureCollection', features });
        _currentZoom.set(Math.round(mapInstance.getZoom()));

        // Populate the visited-path GeoJSON overlay for this viewport.
        // Using a GeoJSON source avoids setFeatureState on the vector source,
        // eliminating the per-feature state-lookup cost during tile buffer builds.
        const counts = get(visitedPathVisitCounts);
        const visitedSource = mapInstance.getSource(HIGHWAYS_VISITED_GEOJSON_SOURCE_ID);
        if (visitedSource?.type === 'geojson') {
            const visitedFeatures: GeoJSON.Feature[] = [];
            if (counts.size > 0) {
                for (const f of features) {
                    const osmId = String(f.properties?.osmId ?? '');
                    if (osmId && counts.has(osmId)) {
                        visitedFeatures.push({
                            type: 'Feature',
                            id: f.id,
                            geometry: f.geometry,
                            properties: {
                                ...f.properties,
                                [VISIT_COUNT_STATE_KEY]: counts.get(osmId)!,
                            },
                        });
                    }
                }
            }
            (visitedSource as maplibregl.GeoJSONSource).setData({
                type: 'FeatureCollection',
                features: visitedFeatures,
            });
        }
    }

    // Debounce refreshHighwaysData so that rapid tile-load events during zooming
    // (which fire isSourceLoaded on every batch) don't call the expensive
    // querySourceFeatures on every event. 150 ms is enough to coalesce a full
    // zoom gesture while staying imperceptible for the elevation-profile and
    // unexplored consumers that read this data.
    let refreshDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    function scheduleRefreshHighwaysData() {
        if (refreshDebounceTimer !== null) {
            clearTimeout(refreshDebounceTimer);
        }
        refreshDebounceTimer = setTimeout(() => {
            refreshDebounceTimer = null;
            refreshHighwaysData();
        }, 150);
    }

    function refreshDebugTiles() {
        const tiles: DebugTileInfo[] = [];
        for (const key of pendingTiles) {
            const [, x, y] = key.split(',').map(Number);
            tiles.push({ x, y, status: 'pending', featureCount: 0 });
        }
        for (const key of failedTiles) {
            if (pendingTiles.has(key)) continue;
            const [, x, y] = key.split(',').map(Number);
            tiles.push({ x, y, status: 'failed', featureCount: 0 });
        }
        debugHighwayTiles.set(tiles);
    }

    function onSourceDataLoading(e: maplibregl.MapSourceDataEvent) {
        const ev = e as TileDataEvent;
        if (ev.sourceId !== HIGHWAYS_VECTOR_SOURCE_ID) return;
        const key = canonicalKey(ev);
        if (key) {
            pendingTiles.add(key);
            refreshDebugTiles();
        }
    }

    function onSourceData(e: maplibregl.MapSourceDataEvent) {
        const ev = e as TileDataEvent;
        if (ev.sourceId !== HIGHWAYS_VECTOR_SOURCE_ID) return;
        const key = canonicalKey(ev);
        if (key) {
            pendingTiles.delete(key);
            failedTiles.delete(key);
        }
        if (ev.isSourceLoaded) {
            scheduleRefreshHighwaysData();
            refreshDebugTiles();
        }
    }

    function onError(e: ErrorEvent & { sourceId?: string; tile?: TileDataEvent['tile'] }) {
        if (e.sourceId !== HIGHWAYS_VECTOR_SOURCE_ID) return;
        const key = canonicalKey(e as unknown as TileDataEvent);
        if (key) {
            pendingTiles.delete(key);
            failedTiles.add(key);
            refreshDebugTiles();
        }
    }

    // Re-query the visited overlay whenever the visit count store changes
    // (once at startup when the API response arrives).
    const unsubVisitCounts = visitedPathVisitCounts.subscribe(() => {
        scheduleRefreshHighwaysData();
    });

    mapInstance.on('sourcedataloading', onSourceDataLoading);
    mapInstance.on('sourcedata', onSourceData);
    mapInstance.on('error', onError as (e: maplibregl.ErrorEvent) => void);
    mapInstance.on('moveend', scheduleRefreshHighwaysData);

    return () => {
        if (refreshDebounceTimer !== null) {
            clearTimeout(refreshDebounceTimer);
            refreshDebounceTimer = null;
        }
        unsubVisitCounts();
        if (attachedMapInstance === mapInstance) {
            attachedMapInstance = null;
        }
        mapInstance.off('sourcedataloading', onSourceDataLoading);
        mapInstance.off('sourcedata', onSourceData);
        mapInstance.off('error', onError as (e: maplibregl.ErrorEvent) => void);
        mapInstance.off('moveend', scheduleRefreshHighwaysData);
    };
}

/**
 * Bust MapLibre's internal tile cache for the highways source so it re-fetches
 * all tiles via the protocol handler (which will now read the updated IndexedDB).
 */
function bustHighwaysTileCache() {
    const map = attachedMapInstance;
    if (!map) return;
    const source = map.getSource(HIGHWAYS_VECTOR_SOURCE_ID) as
        | { setTiles: (tiles: string[]) => void }
        | undefined;
    source?.setTiles([`${HIGHWAY_TILE_PROTOCOL}://{z}/{x}/{y}?t=${Date.now()}`]);
}

// ── Force refresh ────────────────────────────────────────────────────────────

/**
 * Force-refresh a highway tile from the backend and replace the local cached payload.
 *
 * Tile storage and zoom architecture
 * ===================================
 * Highway tiles are fetched and cached only at zoom levels up to HIGHWAYS_TILE_ZOOM (12).
 * Higher zoom levels (13–14) are overzoomed by MapLibre from z12 tiles and are never
 * stored in IndexedDB.
 *
 * Lower zoom tiles (z < 12) are computed by the backend by aggregating z12 shards.
 * After force-refreshing a z12 tile, the backend can serve freshly computed versions
 * of any ancestor (lower-zoom) tiles that were previously incomplete. We therefore
 * evict all ancestor tiles from IndexedDB so the protocol handler re-fetches them.
 * This only applies to tiles the backend had marked incomplete — already-complete
 * lower-zoom tiles will continue to be served from their existing server-side cache.
 */
export async function forceRefreshHighwayTile(
    z: number,
    x: number,
    y: number,
    adminKey: string | null = null
): Promise<HighwayTileResult> {
    const storedTile = getStoredHighwayTileCoordinates(z, x, y, HIGHWAYS_TILE_ZOOM);

    try {
        const refreshedTile = await fetchHighwayTile(
            config.apiUrl,
            storedTile.z,
            storedTile.x,
            storedTile.y,
            undefined,
            {
                forceRefresh: true,
                adminKey,
            }
        );

        // Evict ancestor tiles only after the backend refresh succeeds. If a mirror
        // fetch fails, keeping the existing local cache lets the next retry start
        // from a usable map state instead of a missing tile.
        const ancestorKeys: [number, number, number][] = [];
        for (let tz = HIGHWAYS_RENDER_MIN_ZOOM; tz < storedTile.z; tz++) {
            const dz = storedTile.z - tz;
            ancestorKeys.push([
                tz,
                normalizeWrappedTileX(storedTile.x >> dz, tz),
                storedTile.y >> dz,
            ]);
        }

        const descendantKeys = getDescendantHighwayTileCoordinates(
            storedTile.z,
            storedTile.x,
            storedTile.y,
            HIGHWAYS_MAX_ZOOM
        ).map(
            ({ z: descendantZ, x: descendantX, y: descendantY }) =>
                [descendantZ, descendantX, descendantY] as [number, number, number]
        );

        const relatedKeys = [...ancestorKeys, ...descendantKeys];
        if (relatedKeys.length > 0) {
            await db.highwaytiles.bulkDelete(relatedKeys);
        }

        if (refreshedTile.payload.byteLength > 0) {
            await db.highwaytiles.put({
                z: storedTile.z,
                x: storedTile.x,
                y: storedTile.y,
                time: Date.now(),
                payload: refreshedTile.payload,
                isComplete: refreshedTile.isComplete,
                sourceWrittenAt: refreshedTile.sourceWrittenAt,
            });
        } else {
            await db.highwaytiles.delete([storedTile.z, storedTile.x, storedTile.y]);
        }

        return refreshedTile;
    } finally {
        bustHighwaysTileCache();
    }
}
