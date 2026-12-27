import { config } from '#lib/config.js';
import { writable } from 'svelte/store';
import { buildProtectedAreaLabelData } from './protected-area-labels';
import { lngLatToTileIndices } from '#lib/components/map/geo.js';

/**
 * Protected Areas tile API contract
 * ===================================
 * GET /api/protectedAreas/{x}/{y}?zoom={zoom}
 *
 * Returns a GeoJSON FeatureCollection of Polygon / MultiPolygon features for the
 * given tile. Each feature must have the following properties:
 *
 *   name            string   — display name of the area
 *   areaType        string   — one of: "protected_area" | "nature_reserve" | "national_park"
 *   wikidata        string?  — optional Wikidata QID (e.g. "Q12345")
 *   wikimedia_commons string? — optional Wikimedia Commons category name
 *   labelAngle      number?  — optional clockwise rotation in degrees for the name label,
 *                              aligned to the polygon's major axis. When omitted the label
 *                              is rendered horizontally (0°).
 */

import {
    PROTECTED_AREAS_TILE_ZOOM,
    PROTECTED_AREAS_MIN_FETCH_ZOOM,
} from '#lib/components/map/zoom-constants.js';

export type DebugTileInfo = { x: number; y: number; status: 'loaded' | 'pending' };
export const debugProtectedAreasTiles = writable<DebugTileInfo[]>([]);

function refreshDebugProtectedAreasTiles() {
    const tiles: DebugTileInfo[] = [];
    for (const key of loadedTiles) {
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'loaded' });
    }
    for (const key of scheduledTiles) {
        if (loadedTiles.has(key)) continue;
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'pending' });
    }
    debugProtectedAreasTiles.set(tiles);
}
const MAX_CONCURRENT_TILE_REQUESTS = 3;

const loadedTiles = new Set<string>();
const scheduledTiles = new Set<string>();
const activeTileRequests = new Map<string, { requestId: number; controller: AbortController }>();
const pendingTiles: Array<{ x: number; y: number }> = [];
const desiredTiles = new Set<string>();
let activeRequestCount = 0;
let nextRequestId = 1;
let labelCache:
    | {
          inputData: GeoJSON.FeatureCollection;
          outputData: GeoJSON.FeatureCollection<GeoJSON.Point>;
      }
    | undefined;

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
    return {
        type: 'FeatureCollection',
        features: [],
    };
}

export const protectedAreasData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());

export function buildProtectedAreaLabelSourceData(data: GeoJSON.FeatureCollection) {
    if (labelCache && labelCache.inputData === data) {
        return labelCache.outputData;
    }

    const outputData = buildProtectedAreaLabelData(data);
    labelCache = { inputData: data, outputData };
    return outputData;
}

export function resetProtectedAreas() {
    for (const [, request] of activeTileRequests) {
        request.controller.abort();
    }
    activeTileRequests.clear();
    pendingTiles.length = 0;
    activeRequestCount = 0;
    loadedTiles.clear();
    scheduledTiles.clear();
    desiredTiles.clear();
    labelCache = undefined;
    protectedAreasData.set(emptyFeatureCollection());
}

export function canLoadProtectedAreas(zoom: number) {
    return zoom >= PROTECTED_AREAS_MIN_FETCH_ZOOM;
}

export function loadProtectedAreasForBounds(bounds: [[number, number], [number, number]]) {
    const [[west, south], [east, north]] = bounds;
    const minimum = lngLatToTileIndices(west, south, PROTECTED_AREAS_TILE_ZOOM);
    const maximum = lngLatToTileIndices(east, north, PROTECTED_AREAS_TILE_ZOOM);

    desiredTiles.clear();

    const xMin = Math.min(minimum.x, maximum.x);
    const xMax = Math.max(minimum.x, maximum.x);
    const yMin = Math.min(minimum.y, maximum.y);
    const yMax = Math.max(minimum.y, maximum.y);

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
    for (const { x, y } of tiles) {
        desiredTiles.add(`${x},${y}`);
        scheduleTile(x, y);
    }

    for (const [key, request] of activeTileRequests) {
        if (desiredTiles.has(key)) {
            continue;
        }
        scheduledTiles.delete(key);
        request.controller.abort();
    }

    for (let index = pendingTiles.length - 1; index >= 0; index--) {
        const key = `${pendingTiles[index].x},${pendingTiles[index].y}`;
        if (desiredTiles.has(key)) {
            continue;
        }

        scheduledTiles.delete(key);
        pendingTiles.splice(index, 1);
    }
}

function scheduleTile(x: number, y: number) {
    const key = `${x},${y}`;
    if (loadedTiles.has(key) || scheduledTiles.has(key)) return;
    scheduledTiles.add(key);
    refreshDebugProtectedAreasTiles();

    if (activeRequestCount < MAX_CONCURRENT_TILE_REQUESTS) {
        void startTileFetch(x, y);
    } else {
        pendingTiles.push({ x, y });
    }
}

async function startTileFetch(x: number, y: number) {
    const key = `${x},${y}`;
    const controller = new AbortController();
    const requestId = nextRequestId++;
    activeRequestCount++;
    activeTileRequests.set(key, { requestId, controller });

    try {
        const response = await fetch(
            `${config.apiUrl}protectedAreas/${x}/${y}?zoom=${PROTECTED_AREAS_TILE_ZOOM}`,
            { signal: controller.signal }
        );

        if (!response.ok) {
            throw new Error(`Failed to fetch protected areas tile ${x},${y}`);
        }

        if (activeTileRequests.get(key)?.requestId === requestId) {
            loadedTiles.add(key);
        }

        const payload = (await response.json()) as GeoJSON.FeatureCollection;

        if (activeTileRequests.get(key)?.requestId === requestId) {
            protectedAreasData.update((fc) => mergeFeatureCollections(fc, payload));
            refreshDebugProtectedAreasTiles();
        }
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
            return;
        }
        loadedTiles.delete(key);
        refreshDebugProtectedAreasTiles();
    } finally {
        scheduledTiles.delete(key);

        if (activeTileRequests.get(key)?.requestId === requestId) {
            activeTileRequests.delete(key);
            activeRequestCount--;
            drainPending();
        }
    }
}

function drainPending() {
    while (activeRequestCount < MAX_CONCURRENT_TILE_REQUESTS && pendingTiles.length > 0) {
        const next = pendingTiles.shift()!;
        void startTileFetch(next.x, next.y);
    }
}

function mergeFeatureCollections(
    existing: GeoJSON.FeatureCollection,
    incoming: GeoJSON.FeatureCollection
) {
    const mergedFeatures = [...existing.features];
    const existingIds = new Set(
        existing.features.filter((f) => f.id != null).map((f) => String(f.id))
    );

    for (const feature of incoming.features) {
        if (feature.id != null) {
            const featureId = String(feature.id);
            if (existingIds.has(featureId)) {
                continue;
            }
            existingIds.add(featureId);
        }
        mergedFeatures.push(feature);
    }

    return {
        ...existing,
        features: mergedFeatures,
    };
}
