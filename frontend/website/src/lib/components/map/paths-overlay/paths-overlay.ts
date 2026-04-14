/**
 * Paths Overlay — OSM hiking/cycling paths from the API, loaded by slippy tile.
 *
 * API contract
 * ============
 * GET /api/paths/{x}/{y}
 *   Tile zoom is fixed at 11.
 *
 *   200 OK — GeoJSON FeatureCollection of path LineStrings with OSM tags as properties.
 */

import { config } from '$lib/config';
import { db } from '$lib/db';
import { writable } from 'svelte/store';

const PATHS_TILE_ZOOM = 11;
const MAX_CONCURRENT_TILE_REQUESTS = 4;
const PATHS_TILE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_TILE_SPAN = 3; // max tiles in each dimension before we skip fetching

type TileRequest = { requestId: number; controller: AbortController };

type PathsState = {
    loadedTiles: Set<string>;
    scheduledTiles: Set<string>;
    activeTileRequests: Map<string, TileRequest>;
    pendingTiles: Array<{ x: number; y: number }>;
    desiredTiles: Set<string>;
    activeRequestCount: number;
};

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
    return { type: 'FeatureCollection', features: [] };
}

const state: PathsState = {
    loadedTiles: new Set(),
    scheduledTiles: new Set(),
    activeTileRequests: new Map(),
    pendingTiles: [],
    desiredTiles: new Set(),
    activeRequestCount: 0,
};

let nextRequestId = 1;

export const pathsData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());

export function resetPaths() {
    for (const [, request] of state.activeTileRequests) request.controller.abort();
    state.activeTileRequests.clear();
    state.pendingTiles.length = 0;
    state.activeRequestCount = 0;
    state.loadedTiles.clear();
    state.scheduledTiles.clear();
    state.desiredTiles.clear();
    pathsData.set(emptyFeatureCollection());
}

export function loadPathsForBounds(bounds: [[number, number], [number, number]]) {
    const [[west, south], [east, north]] = bounds;
    const minimum = lngLatToTileIndices(west, south, PATHS_TILE_ZOOM);
    const maximum = lngLatToTileIndices(east, north, PATHS_TILE_ZOOM);

    const xMin = Math.min(minimum.x, maximum.x);
    const xMax = Math.max(minimum.x, maximum.x);
    const yMin = Math.min(minimum.y, maximum.y);
    const yMax = Math.max(minimum.y, maximum.y);

    if (xMax - xMin + 1 > MAX_TILE_SPAN || yMax - yMin + 1 > MAX_TILE_SPAN) {
        return;
    }

    state.desiredTiles.clear();

    for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
            state.desiredTiles.add(`${x},${y}`);
            scheduleTile(x, y);
        }
    }

    for (const [key, request] of state.activeTileRequests) {
        if (state.desiredTiles.has(key)) continue;
        state.scheduledTiles.delete(key);
        request.controller.abort();
    }

    for (let index = state.pendingTiles.length - 1; index >= 0; index--) {
        const key = `${state.pendingTiles[index].x},${state.pendingTiles[index].y}`;
        if (state.desiredTiles.has(key)) continue;
        state.scheduledTiles.delete(key);
        state.pendingTiles.splice(index, 1);
    }
}

function scheduleTile(x: number, y: number) {
    const key = `${x},${y}`;
    if (state.loadedTiles.has(key) || state.scheduledTiles.has(key)) return;
    state.scheduledTiles.add(key);

    if (state.activeRequestCount < MAX_CONCURRENT_TILE_REQUESTS) {
        void startTileFetch(x, y);
    } else {
        state.pendingTiles.push({ x, y });
    }
}

async function startTileFetch(x: number, y: number) {
    const key = `${x},${y}`;
    const controller = new AbortController();
    const requestId = nextRequestId++;
    state.activeRequestCount++;
    state.activeTileRequests.set(key, { requestId, controller });

    try {
        const now = Date.now();
        const cachedTile = await db.pathstiles.get([x, y]);

        if (cachedTile && now - cachedTile.time < PATHS_TILE_TTL) {
            if (state.activeTileRequests.get(key)?.requestId === requestId) {
                state.loadedTiles.add(key);
                pathsData.update((fc) => mergeFeatureCollections(fc, cachedTile.data));
            }
            return;
        }

        const response = await fetch(`${config.apiUrl}paths/${x}/${y}`, {
            signal: controller.signal,
        });

        if (!response.ok) {
            throw new Error(`Failed to fetch paths tile ${x},${y}: ${response.status}`);
        }

        const payload = (await response.json()) as GeoJSON.FeatureCollection;

        if (state.activeTileRequests.get(key)?.requestId === requestId) {
            state.loadedTiles.add(key);
            pathsData.update((fc) => mergeFeatureCollections(fc, payload));
        }

        void db.pathstiles
            .put({ x, y, time: now, data: payload })
            .catch((error) => console.error('Failed to cache paths tile', x, y, error));
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        state.loadedTiles.delete(key);
    } finally {
        state.scheduledTiles.delete(key);
        if (state.activeTileRequests.get(key)?.requestId === requestId) {
            state.activeTileRequests.delete(key);
            state.activeRequestCount--;
            drainPending();
        }
    }
}

function drainPending() {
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

function lngLatToTileIndices(lng: number, lat: number, zoom: number) {
    const normalizedLat = Math.max(Math.min(lat, 85.05112878), -85.05112878);
    const scale = 2 ** zoom;
    return {
        x: Math.floor(((lng + 180) / 360) * scale),
        y: Math.floor(
            ((1 -
                Math.log(
                    Math.tan((normalizedLat * Math.PI) / 180) +
                        1 / Math.cos((normalizedLat * Math.PI) / 180)
                ) /
                    Math.PI) /
                2) *
                scale
        ),
    };
}
