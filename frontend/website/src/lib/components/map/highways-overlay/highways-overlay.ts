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
} from '#lib/components/map/highways-overlay/highway-tiles.js';
import {
    HIGHWAYS_VECTOR_SOURCE_ID,
    HIGHWAYS_VECTOR_LAYER_IDS,
    HIGHWAYS_VISITED_GEOJSON_SOURCE_ID,
    VISIT_COUNT_STATE_KEY,
} from '#lib/components/map/trails/highways-style.js';
import {
    HIGHWAYS_MAX_ZOOM,
    HIGHWAYS_RENDER_MIN_ZOOM,
    HIGHWAYS_TILE_ZOOM,
} from '#lib/components/map/zoom-constants.js';
import { visitedPathVisitCounts } from '#lib/stores/visited-paths.js';
import { loadVisitedTilesForViewport } from './visited-tiles';

type TileRequestPriority = {
    zoomDelta: number;
    distanceSq: number;
    sequence: number;
};

type QueuedNetworkFetch = {
    signal: AbortSignal;
    generation: number;
    priority: TileRequestPriority;
    resolve: () => void;
    reject: (error: DOMException) => void;
};

type ActiveNetworkFetch = {
    abortController: AbortController;
    interactionGeneration: number;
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
let notifyHighwayProtocolViewportChange: ((kind: 'begin' | 'refresh') => void) | null = null;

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
    const networkFetchQueue: QueuedNetworkFetch[] = [];
    const activeFetchControllers = new Set<ActiveNetworkFetch>();
    let queuedRequestSequence = 0;
    let viewportGeneration = 0;
    let interactionGeneration = 0;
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

    function sortQueuedFetches() {
        networkFetchQueue.sort((a, b) => compareTileRequestPriority(a.priority, b.priority));
    }

    function pruneObsoleteQueuedFetches() {
        for (let index = networkFetchQueue.length - 1; index >= 0; index--) {
            const entry = networkFetchQueue[index];
            const obsolete = entry.signal.aborted || entry.generation !== viewportGeneration;
            if (!obsolete) {
                continue;
            }

            networkFetchQueue.splice(index, 1);
            entry.reject(new DOMException('Aborted', 'AbortError'));
        }
    }

    function abortObsoleteActiveFetches() {
        for (const entry of activeFetchControllers) {
            if (entry.interactionGeneration === interactionGeneration) {
                continue;
            }

            entry.abortController.abort();
        }
    }

    function handleViewportChange(kind: 'begin' | 'refresh') {
        updateViewportSnapshot();
        if (kind === 'begin') {
            interactionGeneration++;
            abortObsoleteActiveFetches();
        }
        viewportGeneration++;
        pruneObsoleteQueuedFetches();
        sortQueuedFetches();
    }

    notifyHighwayProtocolViewportChange = handleViewportChange;
    handleViewportChange('refresh');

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
                generation: viewportGeneration,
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
            if (next.signal.aborted || next.generation !== viewportGeneration) {
                next.reject(new DOMException('Aborted', 'AbortError'));
                continue;
            }
            next.resolve();
            return;
        }
        activeNetworkFetches--;
    }

    maplibregl.addProtocol(HIGHWAY_TILE_PROTOCOL, async (params, abortController) => {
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
        let activeFetchEntry: ActiveNetworkFetch | null = null;
        try {
            await acquireFetchSlot(abortController.signal, z, x, y, requestPriority);
            fetchSlotAcquired = true;

            // Re-check after potentially waiting in the queue.
            if (abortController.signal.aborted) {
                throw new DOMException('Aborted', 'AbortError');
            }

            activeFetchEntry = {
                abortController,
                interactionGeneration,
            };
            activeFetchControllers.add(activeFetchEntry);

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
            if (activeFetchEntry) {
                activeFetchControllers.delete(activeFetchEntry);
            }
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
    const tileZoom = Math.max(HIGHWAYS_RENDER_MIN_ZOOM, Math.min(HIGHWAYS_TILE_ZOOM, roundedZoom));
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
    notifyHighwayProtocolViewportChange?.('refresh');
    const pendingTiles = new Set<string>();
    const failedTiles = new Set<string>();
    const emptyFeatureCollection: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: [],
    };
    let lastVisibleHighwaysViewportSignature: VisibleHighwaysViewportSignature | null = null;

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
        if (sameVisibleHighwaysViewportSignature(lastVisibleHighwaysViewportSignature, viewportSignature)) {
            logHighwaysOverlayPerf('refreshHighwaysDataAfterViewportSettles.skip', performance.now() - t0, {
                reason: 'viewport-signature-unchanged',
                viewportSignature,
            });
            return;
        }

        const queryStart = performance.now();
        const visibleFeatures = getVisibleHighwayFeatures();
        lastVisibleHighwaysViewportSignature = viewportSignature;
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
    function scheduleRefreshHighwaysData() {
        if (mapInstance.isMoving()) {
            refreshHighwaysAfterMove = true;
            return;
        }

        if (!mapInstance.areTilesLoaded()) {
            refreshHighwaysAfterIdle = true;
            return;
        }

        refreshHighwaysAfterIdle = false;
        if (refreshHighwaysDataTimer !== null) {
            clearTimeout(refreshHighwaysDataTimer);
        }
        refreshHighwaysDataTimer = setTimeout(() => {
            refreshHighwaysDataTimer = null;
            refreshHighwaysDataAfterViewportSettles();
        }, HIGHWAYS_REFRESH_DEBOUNCE_MS);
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
        notifyHighwayProtocolViewportChange?.('begin');
    }

    function onViewportQueueRefresh() {
        notifyHighwayProtocolViewportChange?.('refresh');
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
        let refreshedTile: HighwayTileResult;

        if (storedTile.z < HIGHWAYS_TILE_ZOOM) {
            const canonicalDescendants = getDescendantHighwayTileCoordinates(
                storedTile.z,
                storedTile.x,
                storedTile.y,
                HIGHWAYS_TILE_ZOOM
            ).filter(({ z: descendantZ }) => descendantZ === HIGHWAYS_TILE_ZOOM);

            await Promise.all(
                canonicalDescendants.map(({ z: descendantZ, x: descendantX, y: descendantY }) =>
                    fetchHighwayTile(
                        config.apiUrl,
                        descendantZ,
                        descendantX,
                        descendantY,
                        undefined,
                        {
                            forceRefresh: true,
                            adminKey,
                        }
                    )
                )
            );

            refreshedTile = await fetchHighwayTile(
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
        } else {
            refreshedTile = await fetchHighwayTile(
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
        }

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
