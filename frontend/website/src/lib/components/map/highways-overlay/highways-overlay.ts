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

import * as maplibregl from 'maplibre-gl';
import { writable, derived, get } from 'svelte/store';
import { config } from '#lib/config.js';
import { db } from '#lib/db.js';
import { settings } from '#lib/logic/settings.js';
import { recordPerfOperation } from '#lib/perf/perf-sink.js';
import {
    buildHighwayTileUrl,
    getDescendantHighwayTileCoordinates,
    getHighwayTileSourceWrittenAt,
    fetchHighwayTile,
    isHighwayTileResponseIncomplete,
    refreshHighwayTiles,
    HIGHWAY_TILE_PROTOCOL,
    HIGHWAYS_TILE_TTL,
    normalizeWrappedTileX,
    parseHighwayProtocolTileUrl,
    type HighwayProtocolTileCoordinates,
    type HighwayTileResult,
} from '#lib/components/map/highways-overlay/highway-tiles.js';
import {
    HIGHWAYS_VECTOR_SOURCE_ID,
    HIGHWAYS_VECTOR_LAYER_IDS,
    HIGHWAYS_VISITED_GEOJSON_SOURCE_ID,
    VISIT_COUNT_STATE_KEY,
} from '#lib/components/map/trails/highways-style.js';
import {
    HIGHWAYS_MAX_ZOOM,
    HIGHWAYS_REFRESH_MIN_ZOOM,
    HIGHWAYS_RENDER_MIN_ZOOM,
    HIGHWAYS_TILE_ZOOM,
} from '#lib/components/map/zoom-constants.js';
import { visitedPathVisitCounts } from '#lib/stores/visited-paths.js';
import { lngLatToTileIndices } from '#lib/components/map/geo.js';
import { loadVisitedTilesForViewport } from './visited-tiles';

type TileRequestPriority = {
    zoomDelta: number;
    distanceSq: number;
    sequence: number;
};

type QueuedNetworkFetch = {
    signal: AbortSignal;
    z: number;
    x: number;
    y: number;
    priority: TileRequestPriority;
    resolve: () => void;
    reject: (error: DOMException) => void;
};

function compareTileRequestPriority(a: TileRequestPriority, b: TileRequestPriority) {
    if (a.zoomDelta !== b.zoomDelta) {
        return a.zoomDelta - b.zoomDelta;
    }
    if (a.distanceSq !== b.distanceSq) {
        return a.distanceSq - b.distanceSq;
    }
    return a.sequence - b.sequence;
}

// ── Protocol registration ────────────────────────────────────────────────────

let protocolRegistered = false;
let attachedMapInstance: maplibregl.Map | null = null;
let notifyHighwayProtocolViewportChange: (() => void) | null = null;
let resetVisibleHighwaysViewportSignature: (() => void) | null = null;

export function registerHighwayTileProtocol() {
    if (protocolRegistered) return;
    protocolRegistered = true;

    // Debounce the cache bust so that multiple highway tiles loading at the same time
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
    const networkFetchQueue: QueuedNetworkFetch[] = [];
    let queuedRequestSequence = 0;
    let viewportSnapshot: { zoom: number; centerX: number; centerY: number } | null = null;

    function updateViewportSnapshot() {
        const map = attachedMapInstance;
        if (!map) {
            viewportSnapshot = null;
            return;
        }

        const zoom = Math.round(map.getZoom());
        const center = map.getCenter();
        const scale = 2 ** zoom;
        const centerX = ((center.lng + 180) / 360) * scale;
        const normalizedLat = Math.max(Math.min(center.lat, 85.05112878), -85.05112878);
        const latRad = (normalizedLat * Math.PI) / 180;
        const centerY =
            ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;

        viewportSnapshot = { zoom, centerX, centerY };
    }

    function getTileRequestPriority(z: number, x: number, y: number): TileRequestPriority {
        const snapshot = viewportSnapshot;
        if (!snapshot) {
            return {
                zoomDelta: 0,
                distanceSq: 0,
                sequence: queuedRequestSequence++,
            };
        }

        const scale = 2 ** (snapshot.zoom - z);
        const tileCenterX = (x + 0.5) * scale;
        const tileCenterY = (y + 0.5) * scale;
        const dx = tileCenterX - snapshot.centerX;
        const dy = tileCenterY - snapshot.centerY;

        return {
            zoomDelta: Math.max(0, snapshot.zoom - z),
            distanceSq: dx * dx + dy * dy,
            sequence: queuedRequestSequence++,
        };
    }

    function removeQueuedFetch(entry: QueuedNetworkFetch) {
        const idx = networkFetchQueue.indexOf(entry);
        if (idx >= 0) {
            networkFetchQueue.splice(idx, 1);
        }
    }

    function refreshQueuedFetchPriorities() {
        for (const entry of networkFetchQueue) {
            const refreshed = getTileRequestPriority(entry.z, entry.x, entry.y);
            // Keep the original enqueue order as the tie-breaker.
            entry.priority = { ...refreshed, sequence: entry.priority.sequence };
        }
    }

    function sortQueuedFetches() {
        refreshQueuedFetchPriorities();
        networkFetchQueue.sort((a, b) => compareTileRequestPriority(a.priority, b.priority));
    }

    function pruneObsoleteQueuedFetches() {
        for (let index = networkFetchQueue.length - 1; index >= 0; index--) {
            const entry = networkFetchQueue[index];
            if (!entry.signal.aborted) {
                continue;
            }

            networkFetchQueue.splice(index, 1);
            entry.reject(new DOMException('Aborted', 'AbortError'));
        }
    }

    /**
     * Every move/zoom event only updates the priority snapshot and the queue order.
     * Tiles are cancelled by MapLibre through their abort signal, so queued requests
     * must never be rejected on viewport events (that used to abort tiles MapLibre
     * still needed and left them permanently pending).
     */
    function handleViewportChange() {
        updateViewportSnapshot();
        pruneObsoleteQueuedFetches();
        sortQueuedFetches();
    }

    // Keep the protocol handler's snapshot warm while the map moves/zooms without
    // cancelling queued requests: MapLibre aborts tiles it no longer needs through
    // each request's own AbortSignal.
    notifyHighwayProtocolViewportChange = handleViewportChange;
    handleViewportChange();

    function acquireFetchSlot(
        signal: AbortSignal,
        z: number,
        x: number,
        y: number,
        priority: TileRequestPriority
    ): Promise<void> {
        if (activeNetworkFetches < MAX_CONCURRENT_TILE_FETCHES) {
            activeNetworkFetches++;
            return Promise.resolve();
        }
        return new Promise<void>((resolve, reject) => {
            const entry: QueuedNetworkFetch = {
                signal,
                z,
                x,
                y,
                priority,
                resolve: () => {
                    signal.removeEventListener('abort', onAbort);
                    resolve();
                },
                reject: (error) => {
                    signal.removeEventListener('abort', onAbort);
                    reject(error);
                },
            };

            function onAbort() {
                removeQueuedFetch(entry);
                entry.reject(new DOMException('Aborted', 'AbortError'));
            }

            networkFetchQueue.push(entry);
            sortQueuedFetches();
            signal.addEventListener('abort', onAbort, { once: true });
        });
    }

    function releaseFetchSlot(): void {
        // Transfer the slot to the next queued request, or decrement if empty.
        while (networkFetchQueue.length > 0) {
            const next = networkFetchQueue.shift()!;
            if (next.signal.aborted) {
                next.reject(new DOMException('Aborted', 'AbortError'));
                continue;
            }
            next.resolve();
            return;
        }
        activeNetworkFetches--;
    }

    async function handleHighwayTileRequest(
        params: { url: string },
        abortController: AbortController
    ): Promise<{ data: ArrayBuffer }> {
        const { z, x, y } = parseHighwayProtocolTileUrl(params.url);
        const now = Date.now();
        const requestPriority = getTileRequestPriority(z, x, y);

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
            // and re-fetch in the background. Always write a usable fresh response
            // to IDB so the next map load picks it up, but never bust MapLibre here:
            // a bust re-requests every tile, which would start another round of
            // revalidation and loop indefinitely while the tile stays incomplete.
            const stalePayload = cached.payload;
            const revalKey = `${z},${x},${y}`;
            if (!revalidatingTiles.has(revalKey)) {
                revalidatingTiles.add(revalKey);
                (async () => {
                    try {
                        const freshResponse = await fetch(
                            buildHighwayTileUrl(config.apiUrl, z, x, y)
                        );
                        if (!freshResponse.ok || freshResponse.status === 204) return;
                        const freshPayload = await freshResponse.arrayBuffer();
                        // A cancelled or empty response must not wipe a usable cached tile.
                        if (freshPayload.byteLength === 0) return;
                        const freshIsComplete = !isHighwayTileResponseIncomplete(
                            freshResponse.headers
                        );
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
            await acquireFetchSlot(abortController.signal, z, x, y, requestPriority);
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
                    // those ancestor tiles are re-fetched with the now-available canonical z12 data.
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
    }

    maplibregl.addProtocol(HIGHWAY_TILE_PROTOCOL, async (params, abortController) => {
        const startedAt = performance.now();
        let outcome = 'ok';
        try {
            return await handleHighwayTileRequest(params, abortController);
        } catch (error) {
            outcome =
                error instanceof DOMException && error.name === 'AbortError' ? 'aborted' : 'error';
            throw error;
        } finally {
            recordPerfOperation(`highways.tile.${outcome}`, performance.now() - startedAt);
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
    coord?: { canonical?: { z: number; x: number; y: number } };
};

function canonicalKey(e: TileDataEvent): string | null {
    const c = e.tile?.tileID?.canonical ?? e.coord?.canonical;
    return c ? `${c.z},${c.x},${c.y}` : null;
}

function logHighwaysOverlayPerf(
    label: string,
    durationMs: number,
    extra?: Record<string, unknown>
) {
    if (!import.meta.env.DEV) {
        return;
    }

    const roundedDurationMs = Number(durationMs.toFixed(1));
    console.debug(`[highways] ${label}: ${roundedDurationMs}ms`, extra ?? '');
}

type VisibleHighwaysViewportSignature = {
    roundedZoom: number;
    tileZoom: number;
    westTile: number;
    southTile: number;
    eastTile: number;
    northTile: number;
    bearingBucket: number;
    pitchBucket: number;
};

function getVisibleHighwaysViewportSignature(
    mapInstance: maplibregl.Map
): VisibleHighwaysViewportSignature {
    const bounds = mapInstance.getBounds();
    const zoom = mapInstance.getZoom();
    const roundedZoom = Math.round(zoom);
    const tileZoom = Math.max(HIGHWAYS_RENDER_MIN_ZOOM, Math.min(HIGHWAYS_MAX_ZOOM, roundedZoom));
    const scale = 2 ** tileZoom;
    const westTile = Math.floor(((bounds.getWest() + 180) / 360) * scale);
    const eastTile = Math.floor(((bounds.getEast() + 180) / 360) * scale);

    const clampLat = (lat: number) => Math.max(Math.min(lat, 85.05112878), -85.05112878);
    const latToTileY = (lat: number) => {
        const latRad = (clampLat(lat) * Math.PI) / 180;
        return Math.floor(
            ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale
        );
    };

    const southTile = latToTileY(bounds.getSouth());
    const northTile = latToTileY(bounds.getNorth());

    return {
        roundedZoom,
        tileZoom,
        westTile,
        southTile,
        eastTile,
        northTile,
        bearingBucket: Math.round(mapInstance.getBearing() / 5),
        pitchBucket: Math.round(mapInstance.getPitch() / 5),
    };
}

function sameVisibleHighwaysViewportSignature(
    a: VisibleHighwaysViewportSignature | null,
    b: VisibleHighwaysViewportSignature
): boolean {
    return (
        a?.roundedZoom === b.roundedZoom &&
        a.tileZoom === b.tileZoom &&
        a.westTile === b.westTile &&
        a.southTile === b.southTile &&
        a.eastTile === b.eastTile &&
        a.northTile === b.northTile &&
        a.bearingBucket === b.bearingBucket &&
        a.pitchBucket === b.pitchBucket
    );
}

/**
 * Attach highways data tracking to a map instance.
 * Returns a cleanup function that removes the listeners.
 */
export function attachHighwaysToMap(mapInstance: maplibregl.Map): () => void {
    attachedMapInstance = mapInstance;
    notifyHighwayProtocolViewportChange?.();
    const pendingTiles = new Set<string>();
    const failedTiles = new Set<string>();
    const emptyFeatureCollection: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: [],
    };
    let lastVisibleHighwaysViewportSignature: VisibleHighwaysViewportSignature | null = null;
    resetVisibleHighwaysViewportSignature = () => {
        lastVisibleHighwaysViewportSignature = null;
    };

    function getQueryableHighwayLayerIds() {
        return [
            HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
            HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashed,
        ].filter((id) => mapInstance.getLayer(id) != null);
    }

    function getVisibleHighwayFeatures() {
        const layerIds = getQueryableHighwayLayerIds();
        return layerIds.length > 0
            ? mapInstance.queryRenderedFeatures(undefined, { layers: layerIds })
            : [];
    }

    function refreshVisitedHighwaysData(
        visibleFeatures: maplibregl.MapGeoJSONFeature[] = getVisibleHighwayFeatures()
    ) {
        const t0 = performance.now();
        const visitedSource = mapInstance.getSource(HIGHWAYS_VISITED_GEOJSON_SOURCE_ID);
        if (visitedSource?.type !== 'geojson') {
            return;
        }

        if (!get(settings.showHighwaysOverlay) || !get(settings.showExploredTrails)) {
            (visitedSource as maplibregl.GeoJSONSource).setData(emptyFeatureCollection);
            return;
        }

        const counts = get(visitedPathVisitCounts);
        if (counts.size === 0) {
            (visitedSource as maplibregl.GeoJSONSource).setData(emptyFeatureCollection);
            return;
        }

        const visitedFeatures: GeoJSON.Feature[] = [];
        for (const feature of visibleFeatures) {
            const osmId = String(feature.properties?.osmId ?? '');
            if (!osmId) {
                continue;
            }

            const visitCount = counts.get(osmId);
            if (visitCount == null) {
                continue;
            }

            visitedFeatures.push({
                type: 'Feature',
                id: feature.id,
                geometry: feature.geometry,
                properties: {
                    ...feature.properties,
                    [VISIT_COUNT_STATE_KEY]: visitCount,
                },
            });
        }

        (visitedSource as maplibregl.GeoJSONSource).setData({
            type: 'FeatureCollection',
            features: visitedFeatures,
        });
        logHighwaysOverlayPerf('refreshVisitedHighwaysData', performance.now() - t0, {
            visibleFeatureCount: visibleFeatures.length,
            visitedFeatureCount: visitedFeatures.length,
        });
    }

    function refreshHighwaysData(
        visibleFeatures: maplibregl.MapGeoJSONFeature[] = getVisibleHighwayFeatures()
    ) {
        const t0 = performance.now();
        if (!get(settings.showHighwaysOverlay) && !get(settings.showExploredTrails)) {
            highwaysData.set(emptyFeatureCollection);
            return;
        }

        highwaysData.set({ type: 'FeatureCollection', features: visibleFeatures });
        _currentZoom.set(Math.round(mapInstance.getZoom()));
        logHighwaysOverlayPerf('refreshHighwaysData', performance.now() - t0, {
            visibleFeatureCount: visibleFeatures.length,
        });
    }

    function refreshHighwaysDataAfterViewportSettles() {
        const t0 = performance.now();
        // Kick off visited tile loads only after movement settles. This keeps
        // zoom interactions responsive while preserving the existing viewport-based
        // loading behavior for explored trail counts.
        loadVisitedTilesForViewport(mapInstance);
        const viewportSignature = getVisibleHighwaysViewportSignature(mapInstance);
        if (
            sameVisibleHighwaysViewportSignature(
                lastVisibleHighwaysViewportSignature,
                viewportSignature
            )
        ) {
            logHighwaysOverlayPerf(
                'refreshHighwaysDataAfterViewportSettles.skip',
                performance.now() - t0,
                {
                    reason: 'viewport-signature-unchanged',
                    viewportSignature,
                }
            );
            return;
        }

        const queryStart = performance.now();
        const visibleFeatures = getVisibleHighwayFeatures();
        // Only a settled viewport may be latched. The idle fallback can run while tiles
        // are still loading; latching its partial result would skip the real refresh once
        // the source data finishes loading.
        if (mapInstance.areTilesLoaded()) {
            lastVisibleHighwaysViewportSignature = viewportSignature;
        }
        logHighwaysOverlayPerf('getVisibleHighwayFeatures', performance.now() - queryStart, {
            visibleFeatureCount: visibleFeatures.length,
        });
        refreshVisitedHighwaysData(visibleFeatures);
        refreshHighwaysData(visibleFeatures);
        logHighwaysOverlayPerf('refreshHighwaysDataAfterViewportSettles', performance.now() - t0, {
            visibleFeatureCount: visibleFeatures.length,
        });
    }

    const VISITED_REFRESH_DEBOUNCE_MS = 100;
    const HIGHWAYS_REFRESH_DEBOUNCE_MS = 100;

    let refreshVisitedHighwaysTimer: ReturnType<typeof setTimeout> | null = null;
    let refreshVisitedHighwaysAfterMove = false;
    let refreshVisitedHighwaysAfterIdle = false;
    function scheduleRefreshVisitedHighwaysData() {
        if (mapInstance.isMoving()) {
            refreshVisitedHighwaysAfterMove = true;
            return;
        }

        if (!mapInstance.areTilesLoaded()) {
            refreshVisitedHighwaysAfterIdle = true;
            return;
        }

        refreshVisitedHighwaysAfterIdle = false;
        if (refreshVisitedHighwaysTimer !== null) {
            clearTimeout(refreshVisitedHighwaysTimer);
        }
        refreshVisitedHighwaysTimer = setTimeout(() => {
            refreshVisitedHighwaysTimer = null;
            refreshVisitedHighwaysData();
        }, VISITED_REFRESH_DEBOUNCE_MS);
    }

    let refreshHighwaysDataTimer: ReturnType<typeof setTimeout> | null = null;
    let refreshHighwaysAfterMove = false;
    let refreshHighwaysAfterIdle = false;
    const REFRESH_IDLE_FALLBACK_MS = 400;

    function scheduleHighwaysDataRefresh(delayMs: number) {
        if (refreshHighwaysDataTimer !== null) {
            clearTimeout(refreshHighwaysDataTimer);
        }
        refreshHighwaysDataTimer = setTimeout(() => {
            refreshHighwaysDataTimer = null;
            refreshHighwaysDataAfterViewportSettles();
        }, delayMs);
    }

    function scheduleRefreshHighwaysData() {
        if (mapInstance.isMoving()) {
            refreshHighwaysAfterMove = true;
            return;
        }

        if (!mapInstance.areTilesLoaded()) {
            // Tiles may stay pending while a fetch is in flight (or after an aborted
            // tile). Keep waiting for idle, but also refresh after a short fallback so
            // the overlay never freezes on stale data after a move/zoom.
            refreshHighwaysAfterIdle = true;
            scheduleHighwaysDataRefresh(REFRESH_IDLE_FALLBACK_MS);
            return;
        }

        refreshHighwaysAfterIdle = false;
        scheduleHighwaysDataRefresh(HIGHWAYS_REFRESH_DEBOUNCE_MS);
    }

    function flushDeferredViewportRefreshes() {
        const shouldRefreshVisited = refreshVisitedHighwaysAfterMove;
        const shouldRefreshHighways = refreshHighwaysAfterMove;
        refreshVisitedHighwaysAfterMove = false;
        refreshHighwaysAfterMove = false;

        if (shouldRefreshVisited) {
            scheduleRefreshVisitedHighwaysData();
        }
        if (shouldRefreshHighways) {
            scheduleRefreshHighwaysData();
        }
    }

    function onIdle() {
        if (refreshVisitedHighwaysAfterIdle) {
            scheduleRefreshVisitedHighwaysData();
        }
        if (refreshHighwaysAfterIdle) {
            scheduleRefreshHighwaysData();
        }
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
            scheduleRefreshVisitedHighwaysData();
            scheduleRefreshHighwaysData();
            refreshDebugTiles();
        }
    }

    function onMoveEnd() {
        flushDeferredViewportRefreshes();
        scheduleRefreshVisitedHighwaysData();
        scheduleRefreshHighwaysData();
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

    function onViewportQueueReset() {
        notifyHighwayProtocolViewportChange?.();
    }

    function onViewportQueueRefresh() {
        notifyHighwayProtocolViewportChange?.();
    }

    // Re-query the visited overlay whenever the visit count store changes
    // (once at startup when the API response arrives).
    const unsubVisitCounts = visitedPathVisitCounts.subscribe(() => {
        lastVisibleHighwaysViewportSignature = null;
        scheduleRefreshVisitedHighwaysData();
    });
    const unsubShowExploredTrails = settings.showExploredTrails.subscribe(() => {
        lastVisibleHighwaysViewportSignature = null;
        scheduleRefreshVisitedHighwaysData();
    });
    const unsubShowHighwaysOverlay = settings.showHighwaysOverlay.subscribe(() => {
        lastVisibleHighwaysViewportSignature = null;
        scheduleRefreshVisitedHighwaysData();
        scheduleRefreshHighwaysData();
    });

    mapInstance.on('sourcedataloading', onSourceDataLoading);
    mapInstance.on('sourcedata', onSourceData);
    mapInstance.on('error', onError as (e: maplibregl.ErrorEvent) => void);
    mapInstance.on('movestart', onViewportQueueReset);
    mapInstance.on('zoomstart', onViewportQueueReset);
    mapInstance.on('move', onViewportQueueRefresh);
    mapInstance.on('zoom', onViewportQueueRefresh);
    mapInstance.on('moveend', onMoveEnd);
    mapInstance.on('idle', onIdle);

    scheduleRefreshVisitedHighwaysData();
    scheduleRefreshHighwaysData();

    return () => {
        if (refreshVisitedHighwaysTimer !== null) {
            clearTimeout(refreshVisitedHighwaysTimer);
            refreshVisitedHighwaysTimer = null;
        }
        refreshVisitedHighwaysAfterMove = false;
        refreshVisitedHighwaysAfterIdle = false;
        if (refreshHighwaysDataTimer !== null) {
            clearTimeout(refreshHighwaysDataTimer);
            refreshHighwaysDataTimer = null;
        }
        refreshHighwaysAfterMove = false;
        refreshHighwaysAfterIdle = false;
        unsubVisitCounts();
        unsubShowExploredTrails();
        unsubShowHighwaysOverlay();
        if (attachedMapInstance === mapInstance) {
            attachedMapInstance = null;
            resetVisibleHighwaysViewportSignature = null;
        }
        mapInstance.off('sourcedataloading', onSourceDataLoading);
        mapInstance.off('sourcedata', onSourceData);
        mapInstance.off('error', onError as (e: maplibregl.ErrorEvent) => void);
        mapInstance.off('movestart', onViewportQueueReset);
        mapInstance.off('zoomstart', onViewportQueueReset);
        mapInstance.off('move', onViewportQueueRefresh);
        mapInstance.off('zoom', onViewportQueueRefresh);
        mapInstance.off('moveend', onMoveEnd);
        mapInstance.off('idle', onIdle);

        if (attachedMapInstance === null) {
            notifyHighwayProtocolViewportChange = null;
        }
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
        { setTiles: (tiles: string[]) => void } | undefined;
    source?.setTiles([`${HIGHWAY_TILE_PROTOCOL}://{z}/{x}/{y}?t=${Date.now()}`]);
}

// ── Force refresh ────────────────────────────────────────────────────────────

function getViewportTileCoordinatesForZoom(
    map: maplibregl.Map,
    zoom: number
): Array<{ z: number; x: number; y: number }> {
    const bounds = map.getBounds();
    const scale = 2 ** zoom;
    const maxIndex = scale - 1;
    const clampLat = (lat: number) => Math.max(Math.min(lat, 85.05112878), -85.05112878);
    const toTileX = (lng: number) =>
        Math.max(0, Math.min(maxIndex, Math.floor(((lng + 180) / 360) * scale)));
    const toTileY = (lat: number) => {
        const latRad = (clampLat(lat) * Math.PI) / 180;
        const value = Math.floor(
            ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale
        );
        return Math.max(0, Math.min(maxIndex, value));
    };

    const west = toTileX(bounds.getWest());
    const east = toTileX(bounds.getEast());
    const north = toTileY(bounds.getNorth());
    const south = toTileY(bounds.getSouth());
    const tiles: Array<{ z: number; x: number; y: number }> = [];

    for (let x = west; x <= east; x++) {
        for (let y = north; y <= south; y++) {
            tiles.push({ z: zoom, x, y });
        }
    }

    return tiles;
}

/**
 * Visible highway tiles for the current viewport at the tile zoom MapLibre actually
 * renders (clamped to the overlay's supported zoom range).
 */
export function getVisibleHighwayTilesForRefresh(
    map: maplibregl.Map
): Array<{ z: number; x: number; y: number }> {
    const zoom = Math.max(
        HIGHWAYS_RENDER_MIN_ZOOM,
        Math.min(HIGHWAYS_MAX_ZOOM, Math.floor(map.getZoom()))
    );
    return getViewportTileCoordinatesForZoom(map, zoom);
}

/** Canonical z12 tile that serves the given tile coordinates at any zoom. */
export function getCanonicalHighwayTileCoordinates(
    z: number,
    x: number,
    y: number
): HighwayProtocolTileCoordinates {
    if (z >= HIGHWAYS_TILE_ZOOM) {
        const shift = z - HIGHWAYS_TILE_ZOOM;
        return {
            z: HIGHWAYS_TILE_ZOOM,
            x: normalizeWrappedTileX(x >> shift, HIGHWAYS_TILE_ZOOM),
            y: y >> shift,
        };
    }

    const shift = HIGHWAYS_TILE_ZOOM - z;
    return {
        z: HIGHWAYS_TILE_ZOOM,
        x: normalizeWrappedTileX(x << shift, HIGHWAYS_TILE_ZOOM),
        y: y << shift,
    };
}

/**
 * Canonical z12 shards that serve a visible tile at any zoom. A tile below z12 spans
 * multiple canonical shards, so refreshing it requires requesting every intersecting shard.
 */
export function getCanonicalHighwayTileCoordinatesForTile(tile: {
    z: number;
    x: number;
    y: number;
}): HighwayProtocolTileCoordinates[] {
    if (tile.z >= HIGHWAYS_TILE_ZOOM) {
        return [getCanonicalHighwayTileCoordinates(tile.z, tile.x, tile.y)];
    }

    const shift = HIGHWAYS_TILE_ZOOM - tile.z;
    const count = 1 << shift;
    const startX = tile.x << shift;
    const startY = tile.y << shift;
    const shards: HighwayProtocolTileCoordinates[] = [];
    for (let dx = 0; dx < count; dx++) {
        for (let dy = 0; dy < count; dy++) {
            shards.push({
                z: HIGHWAYS_TILE_ZOOM,
                x: normalizeWrappedTileX(startX + dx, HIGHWAYS_TILE_ZOOM),
                y: startY + dy,
            });
        }
    }
    return shards;
}

/**
 * Refresh request tile for a canonical z12 tile. The public refresh endpoints only
 * accept zooms 14+, and each z14 tile maps to exactly one canonical z12 parent shard.
 */
export function getHighwayRefreshRequestTile(
    canonicalTile: HighwayProtocolTileCoordinates
): HighwayProtocolTileCoordinates {
    const shift = HIGHWAYS_REFRESH_MIN_ZOOM - HIGHWAYS_TILE_ZOOM;
    return {
        z: HIGHWAYS_REFRESH_MIN_ZOOM,
        x: canonicalTile.x << shift,
        y: canonicalTile.y << shift,
    };
}

/**
 * Force-refresh a highway tile from the backend and replace the local cached payload.
 *
 * Tile storage and zoom architecture
 * ===================================
 * Highway tiles are fetched and cached at their requested zoom level, including z13+.
 *
 * Lower zoom tiles (z < 12) are computed by the backend by aggregating canonical z12 shards.
 * Refreshing any tile rebuilds the canonical z12 shard that serves it server-side. The
 * public refresh endpoints only accept zooms 14+, so the client requests a z14 child of
 * the canonical z12 tile to refresh that shard (plus seam neighbors), then reloads the
 * canonical z12 payload. After the refresh succeeds the canonical tile, its low-zoom
 * ancestors and its z13-16 descendants are evicted from IndexedDB and only affected
 * visible tiles are reloaded in MapLibre.
 */
export async function forceRefreshHighwayTile(
    z: number,
    x: number,
    y: number
): Promise<HighwayTileResult> {
    const canonicalTile = getCanonicalHighwayTileCoordinates(z, x, y);

    try {
        const refreshResponse = await refreshHighwayTiles(config.apiUrl, [
            getHighwayRefreshRequestTile(canonicalTile),
        ]);
        const shardResult = refreshResponse.tiles.find(
            (tile) =>
                tile.z === canonicalTile.z &&
                tile.x === canonicalTile.x &&
                tile.y === canonicalTile.y
        );
        if (!shardResult?.refreshed) {
            throw new Error(`Failed to refresh highway tile ${z}/${x}/${y}`);
        }

        const refreshedTile = await fetchHighwayTile(
            config.apiUrl,
            canonicalTile.z,
            canonicalTile.x,
            canonicalTile.y,
            undefined,
            { cache: 'no-store' }
        );

        // Evict ancestor and descendant tiles only after the backend refresh succeeds. If a
        // fetch fails, keeping the existing local cache lets the next retry start from a
        // usable map state instead of a missing tile.
        await db.highwaytiles.bulkDelete(getRelatedHighwayTileKeys(canonicalTile));

        if (refreshedTile.payload.byteLength > 0) {
            await db.highwaytiles.put({
                z: canonicalTile.z,
                x: canonicalTile.x,
                y: canonicalTile.y,
                time: Date.now(),
                payload: refreshedTile.payload,
                isComplete: refreshedTile.isComplete,
                sourceWrittenAt: refreshedTile.sourceWrittenAt,
            });
        } else {
            await db.highwaytiles.delete([canonicalTile.z, canonicalTile.x, canonicalTile.y]);
        }

        return refreshedTile;
    } finally {
        await scheduleTargetedHighwayTileRefresh();
    }
}

/**
 * Collect the IndexedDB keys whose cached payloads depend on a refreshed canonical z12
 * tile: the tile itself, its low-zoom ancestors (z7-11) and its overzoom descendants
 * (z13-16).
 */
export function getRelatedHighwayTileKeys(
    canonicalTile: HighwayProtocolTileCoordinates
): [number, number, number][] {
    const keys: [number, number, number][] = [];
    for (let tz = HIGHWAYS_RENDER_MIN_ZOOM; tz < canonicalTile.z; tz++) {
        const dz = canonicalTile.z - tz;
        keys.push([tz, normalizeWrappedTileX(canonicalTile.x >> dz, tz), canonicalTile.y >> dz]);
    }

    keys.push([canonicalTile.z, canonicalTile.x, canonicalTile.y]);

    for (const descendant of getDescendantHighwayTileCoordinates(
        canonicalTile.z,
        canonicalTile.x,
        canonicalTile.y,
        HIGHWAYS_MAX_ZOOM
    )) {
        keys.push([descendant.z, descendant.x, descendant.y]);
    }

    return keys;
}

/**
 * Right-click "Refresh highways here" action: refreshes the canonical z12 shards behind
 * the visible highway tiles (at any zoom) in one authenticated batch request, then evicts
 * the affected cached tiles at every zoom and reloads the visible tiles. Each canonical
 * shard is requested through one of its z14 children because refresh only accepts z14+.
 */
export async function refreshHighwaysInViewport(
    map: maplibregl.Map
): Promise<{ refreshed: number; failed: number }> {
    const visibleTiles = getVisibleHighwayTilesForRefresh(map);
    const canonicalTiles = new Map<string, { z: number; x: number; y: number }>();
    for (const tile of visibleTiles) {
        for (const canonical of getCanonicalHighwayTileCoordinatesForTile(tile)) {
            canonicalTiles.set(`${canonical.z}/${canonical.x}/${canonical.y}`, canonical);
        }
    }

    // One batch request accepts at most 64 tiles; at very low zooms a viewport spans
    // hundreds of canonical z12 shards, so refresh the ones nearest the center first.
    const MAX_REFRESH_TILES_PER_ACTION = 64;
    let canonicalTilesToRefresh = [...canonicalTiles.values()];
    if (canonicalTilesToRefresh.length > MAX_REFRESH_TILES_PER_ACTION) {
        const center = map.getCenter();
        const centerTile = lngLatToTileIndices(center.lng, center.lat, HIGHWAYS_TILE_ZOOM);
        canonicalTilesToRefresh = canonicalTilesToRefresh
            .map((tile) => ({
                tile,
                distance: (tile.x - centerTile.x) ** 2 + (tile.y - centerTile.y) ** 2,
            }))
            .sort((a, b) => a.distance - b.distance)
            .slice(0, MAX_REFRESH_TILES_PER_ACTION)
            .map((entry) => entry.tile);
    }

    const tilesToRefresh = canonicalTilesToRefresh.map(getHighwayRefreshRequestTile);
    const response = await refreshHighwayTiles(config.apiUrl, tilesToRefresh);
    const refreshedTiles = response.tiles.filter((tile) => tile.refreshed);
    const failed = response.tiles.length - refreshedTiles.length;

    const keysToDelete = new Set<string>();
    for (const tile of refreshedTiles) {
        for (const key of getRelatedHighwayTileKeys({ z: tile.z, x: tile.x, y: tile.y })) {
            keysToDelete.add(`${key[0]}/${key[1]}/${key[2]}`);
        }
    }

    if (keysToDelete.size > 0) {
        const keys = [...keysToDelete].map(
            (key) => key.split('/').map(Number) as [number, number, number]
        );
        await db.highwaytiles.bulkDelete(keys);
    }

    await scheduleTargetedHighwayTileRefresh();
    return { refreshed: refreshedTiles.length, failed };
}

let targetedRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let targetedRefreshResolvers: Array<() => void> = [];

/**
 * Reload the current viewport's highway tiles in MapLibre so evicted ancestors and
 * descendants are re-fetched through the protocol handler. Coalesces many per-tile
 * refreshes into one pass.
 */
export function scheduleTargetedHighwayTileRefresh(): Promise<void> {
    return new Promise<void>((resolve) => {
        targetedRefreshResolvers.push(resolve);
        if (targetedRefreshTimer !== null) {
            clearTimeout(targetedRefreshTimer);
        }
        targetedRefreshTimer = setTimeout(() => {
            targetedRefreshTimer = null;
            const resolvers = targetedRefreshResolvers;
            targetedRefreshResolvers = [];
            refreshHighwayTilesInMap();
            resolvers.forEach((done) => done());
        }, 0);
    });
}

function refreshHighwayTilesInMap(): void {
    const map = attachedMapInstance;
    if (!map) return;

    const mapWithRefresh = map as maplibregl.Map & {
        refreshTiles?: (
            sourceId: string,
            tileIds?: Array<{ z: number; x: number; y: number }>
        ) => void;
    };

    resetVisibleHighwaysViewportSignature?.();

    if (typeof mapWithRefresh.refreshTiles === 'function') {
        const targets = getVisibleHighwayTilesForRefresh(map);
        if (targets.length > 0) {
            mapWithRefresh.refreshTiles(HIGHWAYS_VECTOR_SOURCE_ID, targets);
        }
        return;
    }

    // Fallback for older MapLibre versions: a source tile-URL bump reloads visible tiles.
    bustHighwaysTileCache();
}
