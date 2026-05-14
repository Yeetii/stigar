/**
 * Highways overlay data used by the trails UI, loaded by slippy tile.
 *
 * API contract
 * ============
 * GET /api/tiles/highways/{z}/{x}/{y}.pbf
 *   Tile zoom is determined by the current map zoom level, allowing for multi-zoom highway fetching.
 *
 *   200 OK — Mapbox vector tile payload containing highway LineStrings with OSM tags as properties.
 */

import { config } from '$lib/config';
import { db } from '$lib/db';
import { writable, derived } from 'svelte/store';
import { lngLatToTileIndices } from '$lib/components/map/geo';
import {
    decodeHighwayVectorTilePayload,
    fetchHighwayTile,
    hasHighwayFeatures,
    isUsableHighwayTileCacheEntry,
} from '$lib/components/map/highways-overlay/highway-tiles';

export type DebugTileInfo = {
    x: number;
    y: number;
    status: 'loaded' | 'pending' | 'failed' | 'canceled' | 'unknown';
    featureCount: number;
};
export const debugHighwayTiles = writable<DebugTileInfo[]>([]);

const currentHighwayZoom = writable<number>(12);
export const highwayCurrentZoom = derived(currentHighwayZoom, (z) => z);

function refreshDebugHighwayTiles() {
    const tiles: DebugTileInfo[] = [];
    const visibleKeys = new Set([
        ...state.desiredTiles,
        ...state.scheduledTiles,
        ...state.activeTileRequests.keys(),
    ]);

    for (const key of visibleKeys) {
        const [x, y] = key.split(',').map(Number);
        const status = state.scheduledTiles.has(key)
            ? 'pending'
            : state.canceledTiles.has(key)
              ? 'canceled'
              : state.failedTiles.has(key)
                ? 'failed'
                : state.cachedTiles.has(key)
                  ? 'loaded'
                  : state.loadedTiles.has(key)
                    ? 'unknown'
                    : 'unknown';
        tiles.push({ x, y, status, featureCount: state.tileData.get(key)?.features.length ?? 0 });
    }

    debugHighwayTiles.set(tiles);
}
const MAX_CONCURRENT_TILE_REQUESTS = 4;
const MAX_PENDING_TILE_FETCHES = 5;

type TileRequest = { requestId: number; controller: AbortController };

type HighwaysState = {
    loadedTiles: Set<string>;
    cachedTiles: Set<string>;
    failedTiles: Set<string>;
    canceledTiles: Set<string>;
    scheduledTiles: Set<string>;
    activeTileRequests: Map<string, TileRequest>;
    pendingTiles: Array<{ x: number; y: number }>;
    desiredTiles: Set<string>;
    desiredTileRanks: Map<string, number>;
    tileData: Map<string, GeoJSON.FeatureCollection>;
    activeRequestCount: number;
    currentZoom: number;
};

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
    return { type: 'FeatureCollection', features: [] };
}

const state: HighwaysState = {
    loadedTiles: new Set(),
    cachedTiles: new Set(),
    failedTiles: new Set(),
    canceledTiles: new Set(),
    scheduledTiles: new Set(),
    activeTileRequests: new Map(),
    pendingTiles: [],
    desiredTiles: new Set(),
    desiredTileRanks: new Map(),
    tileData: new Map(),
    activeRequestCount: 0,
    currentZoom: 12,
};

let nextRequestId = 1;
const DEBUG_ADMIN_KEY_STORAGE_KEY = 'debug-admin-key';

export const highwaysData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());

export function loadHighwaysForBounds(
    bounds: [[number, number], [number, number]],
    zoom: number = state.currentZoom
) {
    if (zoom !== state.currentZoom) {
        // Zoom level changed: abort all in-flight requests and clear tile data so
        // tiles fetched at the old zoom don't bleed through while new ones load.
        for (const request of state.activeTileRequests.values()) {
            request.controller.abort();
        }
        state.activeTileRequests.clear();
        state.scheduledTiles.clear();
        state.pendingTiles.length = 0;
        state.loadedTiles.clear();
        state.cachedTiles.clear();
        state.failedTiles.clear();
        state.canceledTiles.clear();
        state.tileData.clear();
        state.activeRequestCount = 0;
        updateHighwaysData();
    }
    state.currentZoom = zoom;
    currentHighwayZoom.set(zoom);
    const [[west, south], [east, north]] = bounds;
    const minimum = lngLatToTileIndices(west, south, zoom);
    const maximum = lngLatToTileIndices(east, north, zoom);

    const xMin = Math.min(minimum.x, maximum.x);
    const xMax = Math.max(minimum.x, maximum.x);
    const yMin = Math.min(minimum.y, maximum.y);
    const yMax = Math.max(minimum.y, maximum.y);

    state.desiredTiles.clear();
    state.desiredTileRanks.clear();

    const centerX = (xMin + xMax) / 2;
    const centerY = (yMin + yMax) / 2;
    const tiles: Array<{ x: number; y: number }> = [];
    for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
            tiles.push({ x, y });
        }
    }
    tiles.sort(
        (a, b) =>
            (a.x - centerX) ** 2 +
            (a.y - centerY) ** 2 -
            ((b.x - centerX) ** 2 + (b.y - centerY) ** 2)
    );

    tiles.forEach(({ x, y }, index) => {
        state.desiredTileRanks.set(`${x},${y}`, index);
    });

    for (const { x, y } of tiles) {
        state.desiredTiles.add(`${x},${y}`);
        scheduleTile(x, y);
    }

    for (const [key, request] of state.activeTileRequests) {
        if (state.desiredTiles.has(key)) continue;
        state.scheduledTiles.delete(key);
        state.canceledTiles.add(key);
        request.controller.abort();
    }

    for (let index = state.pendingTiles.length - 1; index >= 0; index--) {
        const key = `${state.pendingTiles[index].x},${state.pendingTiles[index].y}`;
        if (state.desiredTiles.has(key)) continue;
        state.scheduledTiles.delete(key);
        state.canceledTiles.add(key);
        state.pendingTiles.splice(index, 1);
    }

    normalizePendingTiles();
}

function normalizePendingTiles() {
    state.pendingTiles.sort((left, right) => {
        const leftRank =
            state.desiredTileRanks.get(`${left.x},${left.y}`) ?? Number.POSITIVE_INFINITY;
        const rightRank =
            state.desiredTileRanks.get(`${right.x},${right.y}`) ?? Number.POSITIVE_INFINITY;
        return leftRank - rightRank;
    });

    while (state.pendingTiles.length > MAX_PENDING_TILE_FETCHES) {
        const removed = state.pendingTiles.pop();
        if (!removed) break;
        state.scheduledTiles.delete(`${removed.x},${removed.y}`);
        state.canceledTiles.add(`${removed.x},${removed.y}`);
    }

    refreshDebugHighwayTiles();
}

function scheduleTile(x: number, y: number) {
    const key = `${x},${y}`;
    if (state.loadedTiles.has(key) || state.scheduledTiles.has(key)) return;
    state.canceledTiles.delete(key);
    state.scheduledTiles.add(key);
    refreshDebugHighwayTiles();

    if (state.activeRequestCount < MAX_CONCURRENT_TILE_REQUESTS) {
        void startTileFetch(x, y);
    } else {
        state.pendingTiles.push({ x, y });
        normalizePendingTiles();
    }
}

function updateHighwaysData() {
    let merged = emptyFeatureCollection();

    for (const tileData of state.tileData.values()) {
        merged = mergeFeatureCollections(merged, tileData);
    }

    highwaysData.set(merged);
}

function storeTileData(key: string, data: GeoJSON.FeatureCollection, cached = false) {
    state.canceledTiles.delete(key);
    state.loadedTiles.add(key);
    if (cached) {
        state.cachedTiles.add(key);
    } else {
        state.cachedTiles.delete(key);
    }
    state.tileData.set(key, data);
    updateHighwaysData();
    refreshDebugHighwayTiles();
}

async function startTileFetch(
    x: number,
    y: number,
    options: { skipCache?: boolean; forceRefresh?: boolean; adminKey?: string | null } = {}
) {
    const key = `${x},${y}`;
    const z = state.currentZoom;
    const controller = new AbortController();
    const requestId = nextRequestId++;
    state.activeRequestCount++;
    state.activeTileRequests.set(key, { requestId, controller });

    let loadedData: GeoJSON.FeatureCollection | undefined;

    try {
        const now = Date.now();
        const cachedTile = options.skipCache ? undefined : await db.highwaytiles.get([z, x, y]);

        if (isUsableHighwayTileCacheEntry(cachedTile, z, now)) {
            const cachedData = decodeHighwayVectorTilePayload(cachedTile.payload, z, x, y);
            if (hasHighwayFeatures(cachedData)) {
                loadedData = cachedData;
                if (state.activeTileRequests.get(key)?.requestId === requestId) {
                    storeTileData(key, cachedData, true);
                }
                return loadedData;
            }

            void db.highwaytiles.delete([z, x, y]);
        }

        const highwayTile = await fetchHighwayTile(config.apiUrl, z, x, y, controller.signal, {
            forceRefresh: options.forceRefresh,
            adminKey: options.adminKey,
        });
        loadedData = highwayTile.data;

        if (state.activeTileRequests.get(key)?.requestId === requestId) {
            storeTileData(key, highwayTile.data, false);
        }

        if (hasHighwayFeatures(highwayTile.data)) {
            try {
                await db.highwaytiles.put({
                    z,
                    x,
                    y,
                    time: now,
                    payload: highwayTile.payload,
                });

                if (state.activeTileRequests.get(key)?.requestId === requestId) {
                    state.cachedTiles.add(key);
                    refreshDebugHighwayTiles();
                }
            } catch (error) {
                console.error('Failed to cache highway tile', z, x, y, error);
            }
        }

        return loadedData;
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
            state.failedTiles.delete(key);
            refreshDebugHighwayTiles();
            return;
        }
        state.canceledTiles.delete(key);
        state.loadedTiles.delete(key);
        state.cachedTiles.delete(key);
        state.tileData.delete(key);
        updateHighwaysData();
        refreshDebugHighwayTiles();
        if (options.forceRefresh) {
            throw error;
        }
    } finally {
        const isCurrentRequest = state.activeTileRequests.get(key)?.requestId === requestId;
        if (isCurrentRequest) {
            state.scheduledTiles.delete(key);
            state.activeTileRequests.delete(key);
            refreshDebugHighwayTiles();
        }
        state.activeRequestCount = Math.max(0, state.activeRequestCount - 1);
        drainPending();
    }
}

export async function forceRefreshHighwayTile(x: number, y: number) {
    const key = `${x},${y}`;
    const adminKey =
        typeof window === 'undefined'
            ? null
            : window.localStorage.getItem(DEBUG_ADMIN_KEY_STORAGE_KEY);
    const existingRequest = state.activeTileRequests.get(key);
    existingRequest?.controller.abort();

    state.pendingTiles = state.pendingTiles.filter((tile) => tile.x !== x || tile.y !== y);

    const previousTileData = state.tileData.get(key);
    const wasLoaded = state.loadedTiles.has(key);
    const wasCached = state.cachedTiles.has(key);

    state.scheduledTiles.add(key);
    state.canceledTiles.delete(key);
    state.failedTiles.delete(key);
    state.loadedTiles.delete(key);
    state.cachedTiles.delete(key);
    state.tileData.delete(key);
    updateHighwaysData();
    refreshDebugHighwayTiles();

    await db.highwaytiles.delete([state.currentZoom, x, y]);

    try {
        const refreshed = await startTileFetch(x, y, {
            skipCache: true,
            forceRefresh: true,
            adminKey,
        });
        return refreshed ?? emptyFeatureCollection();
    } catch (error) {
        state.failedTiles.add(key);
        if (wasLoaded && previousTileData) {
            state.loadedTiles.add(key);
            if (wasCached) {
                state.cachedTiles.add(key);
            }
            state.tileData.set(key, previousTileData);
            updateHighwaysData();
            refreshDebugHighwayTiles();
        }
        throw error;
    }
}

function drainPending() {
    normalizePendingTiles();
    while (
        state.activeRequestCount < MAX_CONCURRENT_TILE_REQUESTS &&
        state.pendingTiles.length > 0
    ) {
        const next = state.pendingTiles.shift();
        if (!next) return;
        void startTileFetch(next.x, next.y);
    }
}

function mergeFeatureCollections(
    existing: GeoJSON.FeatureCollection,
    incoming: GeoJSON.FeatureCollection
): GeoJSON.FeatureCollection {
    const mergedFeatures = [...existing.features];
    const existingIds = new Set(
        existing.features.filter((f) => f.id != null).map((f) => String(f.id))
    );
    for (const feature of incoming.features) {
        if (feature.id == null) {
            mergedFeatures.push(feature);
            continue;
        }
        const featureId = String(feature.id);
        if (existingIds.has(featureId)) continue;
        existingIds.add(featureId);
        mergedFeatures.push(feature);
    }
    return { ...existing, features: mergedFeatures };
}
