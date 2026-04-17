import { browser } from '$app/environment';
import { config } from '$lib/config';
import { db } from '$lib/db';
import { writable } from 'svelte/store';
import {
    pointInFeature,
    findContainingFeature,
    lngLatToTileIndices,
} from '$lib/components/map/geo';
import { ADMIN_BOUNDARIES_TILE_ZOOM } from '$lib/components/map/zoom-constants';

export { pointInFeature, findContainingFeature };

/**
 * Admin Boundaries tile API contract
 * ===================================
 * GET /api/boundaries/{x}/{y}?adminLevel={2|4}
 *
 * Tile zoom is fixed at 6. adminLevel=2 returns country boundaries,
 * adminLevel=4 returns state/region boundaries.
 */

export type AdminLevel = 2 | 4;

const MAX_CONCURRENT_TILE_REQUESTS = 3;
const ADMIN_BOUNDARIES_TILE_TTL = 30 * 24 * 60 * 60 * 1000;

/** Must match the current API adminBoundaryMetricsVersion. Bump when the API does. */
const EXPECTED_METRICS_VERSION = 0;

function isCacheStale(fc: GeoJSON.FeatureCollection): boolean {
    // Check the first non-pointer feature for the metrics version stamp
    for (const f of fc.features) {
        const props = f.properties as Record<string, unknown> | null;
        if (props?.isPointer) continue;
        return props?.adminBoundaryMetricsVersion !== EXPECTED_METRICS_VERSION;
    }
    return false; // tile has only pointers — not stale
}

type LevelState = {
    loadedTiles: Set<string>;
    scheduledTiles: Set<string>;
    activeTileRequests: Map<string, { requestId: number; controller: AbortController }>;
    pendingTiles: Array<{ x: number; y: number }>;
    desiredTiles: Set<string>;
    activeRequestCount: number;
    data: ReturnType<typeof writable<GeoJSON.FeatureCollection>>;
    pendingMerge: GeoJSON.FeatureCollection[];
    mergeScheduled: boolean;
};

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
    return { type: 'FeatureCollection', features: [] };
}

function createLevelState(): LevelState {
    return {
        loadedTiles: new Set(),
        scheduledTiles: new Set(),
        activeTileRequests: new Map(),
        pendingTiles: [],
        desiredTiles: new Set(),
        activeRequestCount: 0,
        data: writable<GeoJSON.FeatureCollection>(emptyFeatureCollection()),
        pendingMerge: [],
        mergeScheduled: false,
    };
}

const states: Record<AdminLevel, LevelState> = {
    2: createLevelState(),
    4: createLevelState(),
};

let nextRequestId = 1;

export const countryBoundariesData = states[2].data;
export const regionBoundariesData = states[4].data;

// Debug: per-tile info for the country level (adminLevel=2)
export type DebugFeatureInfo = { id: string; name?: string; geomType: string };
export type DebugTileInfo = {
    x: number;
    y: number;
    features: DebugFeatureInfo[];
    status: 'loaded' | 'pending';
};
export const debugCountryTiles = writable<DebugTileInfo[]>([]);

function refreshDebugTiles() {
    const s = states[2];
    const tiles: DebugTileInfo[] = [];
    for (const key of s.loadedTiles) {
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, features: tileFeatureInfo.get(key) ?? [], status: 'loaded' });
    }
    for (const key of s.scheduledTiles) {
        if (s.loadedTiles.has(key)) continue;
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, features: [], status: 'pending' });
    }
    debugCountryTiles.set(tiles);
}

const tileFeatureInfo = new Map<string, DebugFeatureInfo[]>();

function recordTileNames(key: string, fc: GeoJSON.FeatureCollection) {
    const seen = new Set<string>();
    const features: DebugFeatureInfo[] = [];
    for (const f of fc.features) {
        const id = f.id != null ? String(f.id) : '';
        if (id && seen.has(id)) continue;
        if (id) seen.add(id);
        const props = f.properties as Record<string, unknown> | null;
        const name = typeof props?.name === 'string' ? (props.name as string) : undefined;
        const geomType = f.geometry?.type ?? '?';
        features.push({ id, name, geomType });
    }
    tileFeatureInfo.set(key, features);
}

if (browser) {
    void hydrateAdminBoundariesFromCache(2);
}

export function resetAdminBoundaries(level?: AdminLevel) {
    const levels: AdminLevel[] = level ? [level] : [2, 4];
    for (const l of levels) {
        const s = states[l];
        for (const [, request] of s.activeTileRequests) request.controller.abort();
        s.activeTileRequests.clear();
        s.pendingTiles.length = 0;
        s.activeRequestCount = 0;
        s.loadedTiles.clear();
        s.scheduledTiles.clear();
        s.desiredTiles.clear();
        s.data.set(emptyFeatureCollection());
    }
}

export function loadAdminBoundariesForBounds(
    level: AdminLevel,
    bounds: [[number, number], [number, number]]
) {
    const s = states[level];
    const [[west, south], [east, north]] = bounds;
    const minimum = lngLatToTileIndices(west, south, ADMIN_BOUNDARIES_TILE_ZOOM);
    const maximum = lngLatToTileIndices(east, north, ADMIN_BOUNDARIES_TILE_ZOOM);

    s.desiredTiles.clear();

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
        s.desiredTiles.add(`${x},${y}`);
        scheduleTile(level, x, y);
    }

    for (const [key, request] of s.activeTileRequests) {
        if (s.desiredTiles.has(key)) continue;
        s.scheduledTiles.delete(key);
        request.controller.abort();
    }

    for (let index = s.pendingTiles.length - 1; index >= 0; index--) {
        const key = `${s.pendingTiles[index].x},${s.pendingTiles[index].y}`;
        if (s.desiredTiles.has(key)) continue;
        s.scheduledTiles.delete(key);
        s.pendingTiles.splice(index, 1);
    }
}

export function loadAdminBoundariesForPoint(level: AdminLevel, lng: number, lat: number) {
    const tile = lngLatToTileIndices(lng, lat, ADMIN_BOUNDARIES_TILE_ZOOM);
    scheduleTile(level, tile.x, tile.y);
}

function isValidFeatureCollection(data: unknown): data is GeoJSON.FeatureCollection {
    return (
        data != null &&
        typeof data === 'object' &&
        'features' in data &&
        Array.isArray((data as GeoJSON.FeatureCollection).features)
    );
}

async function hydrateAdminBoundariesFromCache(level: AdminLevel) {
    const s = states[level];
    const now = Date.now();
    const cachedTiles = (await db.adminboundariestiles.toArray()).filter(
        (tile) =>
            tile.level === level &&
            now - tile.time < ADMIN_BOUNDARIES_TILE_TTL &&
            !isCacheStale(tile.data)
    );

    if (cachedTiles.length === 0) {
        return;
    }

    let hydratedData = emptyFeatureCollection();
    for (const tile of cachedTiles) {
        if (!isValidFeatureCollection(tile.data)) {
            void db.adminboundariestiles.delete([level, tile.x, tile.y]).catch(() => {});
            continue;
        }
        const key = `${tile.x},${tile.y}`;
        s.loadedTiles.add(key);
        followPointers(level, tile.data);
        if (level === 2) recordTileNames(key, tile.data);
        hydratedData = mergeFeatureCollections(hydratedData, tile.data);
    }

    s.data.update((fc) => mergeFeatureCollections(fc, hydratedData));
    if (level === 2) refreshDebugTiles();
}

function scheduleMerge(level: AdminLevel, incoming: GeoJSON.FeatureCollection) {
    const s = states[level];
    s.pendingMerge.push(incoming);
    if (!s.mergeScheduled) {
        s.mergeScheduled = true;
        queueMicrotask(() => flushMerge(level));
    }
}

function flushMerge(level: AdminLevel) {
    const s = states[level];
    s.mergeScheduled = false;
    const batch = s.pendingMerge.splice(0);
    if (batch.length === 0) return;
    s.data.update((fc) => {
        let result = fc;
        for (const incoming of batch) {
            const next = mergeFeatureCollections(result, incoming);
            if (next === result) continue; // nothing new from this batch
            result = next;
        }
        return result;
    });
}

function scheduleTile(level: AdminLevel, x: number, y: number) {
    const s = states[level];
    const key = `${x},${y}`;
    if (s.loadedTiles.has(key) || s.scheduledTiles.has(key)) return;
    s.scheduledTiles.add(key);
    if (level === 2) refreshDebugTiles();

    if (s.activeRequestCount < MAX_CONCURRENT_TILE_REQUESTS) {
        void startTileFetch(level, x, y);
    } else {
        s.pendingTiles.push({ x, y });
    }
}

async function startTileFetch(level: AdminLevel, x: number, y: number) {
    const s = states[level];
    const key = `${x},${y}`;
    const controller = new AbortController();
    const requestId = nextRequestId++;
    s.activeRequestCount++;
    s.activeTileRequests.set(key, { requestId, controller });

    try {
        const now = Date.now();
        const cachedTile = await db.adminboundariestiles.get([level, x, y]);

        if (
            cachedTile &&
            now - cachedTile.time < ADMIN_BOUNDARIES_TILE_TTL &&
            !isCacheStale(cachedTile.data)
        ) {
            if (!isValidFeatureCollection(cachedTile.data)) {
                void db.adminboundariestiles.delete([level, x, y]).catch(() => {});
            } else {
                if (s.activeTileRequests.get(key)?.requestId === requestId) {
                    s.loadedTiles.add(key);
                    followPointers(level, cachedTile.data);
                    if (level === 2) recordTileNames(key, cachedTile.data);
                    scheduleMerge(level, cachedTile.data);
                }
                if (level === 2) refreshDebugTiles();
                return;
            }
        }

        const response = await fetch(`${config.apiUrl}boundaries/${x}/${y}?adminLevel=${level}`, {
            signal: controller.signal,
        });

        if (!response.ok) {
            throw new Error(`Failed to fetch admin boundaries tile ${x},${y} level ${level}`);
        }

        if (s.activeTileRequests.get(key)?.requestId === requestId) {
            s.loadedTiles.add(key);
        }

        const payload = (await response.json()) as GeoJSON.FeatureCollection;

        followPointers(level, payload);

        if (s.activeTileRequests.get(key)?.requestId === requestId) {
            if (level === 2) recordTileNames(key, payload);
            scheduleMerge(level, payload);
        }
        if (level === 2) refreshDebugTiles();

        void db.adminboundariestiles
            .put({ level, x, y, time: now, data: payload })
            .catch((error) =>
                console.error('Failed to cache admin boundaries tile', level, x, y, error)
            );
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        s.loadedTiles.delete(key);
    } finally {
        s.scheduledTiles.delete(key);
        if (s.activeTileRequests.get(key)?.requestId === requestId) {
            s.activeTileRequests.delete(key);
            s.activeRequestCount--;
            drainPending(level);
        }
        if (level === 2) refreshDebugTiles();
    }
}

function drainPending(level: AdminLevel) {
    const s = states[level];
    while (s.activeRequestCount < MAX_CONCURRENT_TILE_REQUESTS && s.pendingTiles.length > 0) {
        const next = s.pendingTiles.shift()!;
        void startTileFetch(level, next.x, next.y);
    }
}

function isPointerFeature(f: GeoJSON.Feature): boolean {
    return (f.properties as Record<string, unknown> | null)?.isPointer === true;
}

function followPointers(level: AdminLevel, fc: GeoJSON.FeatureCollection) {
    for (const f of fc.features) {
        if (!isPointerFeature(f)) continue;
        if (f.geometry?.type !== 'Point') continue;
        const [lng, lat] = f.geometry.coordinates;
        const tile = lngLatToTileIndices(lng, lat, ADMIN_BOUNDARIES_TILE_ZOOM);
        scheduleTile(level, tile.x, tile.y);
    }
}

function filterNonPointerFeatures(fc: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection {
    const features = fc.features.filter((f) => !isPointerFeature(f));
    return features.length === fc.features.length ? fc : { ...fc, features };
}

function mergeFeatureCollections(
    existing: GeoJSON.FeatureCollection,
    incoming: GeoJSON.FeatureCollection
) {
    const filtered = filterNonPointerFeatures(incoming);
    // Each country exists as a real polygon in exactly one tile — other tiles
    // only contain pointers (filtered out above). Deduplicate by feature ID to
    // guard against the same tile being merged via both cache hydration and a
    // concurrent fetch.
    if (filtered.features.length === 0) return existing;

    const existingIds = new Set<string>();
    for (const f of existing.features) {
        if (f.id != null) existingIds.add(String(f.id));
    }

    const newFeatures: GeoJSON.Feature[] = [];
    for (const f of filtered.features) {
        if (f.id != null) {
            const fid = String(f.id);
            if (existingIds.has(fid)) continue;
            existingIds.add(fid);
        }
        newFeatures.push(f);
    }

    if (newFeatures.length === 0) return existing;
    const mergedFeatures = [...existing.features, ...newFeatures];

    const result = { ...existing, features: mergedFeatures };

    // Debug: log all non-empty, non-pointer level-2 features after merge
    const real = result.features.filter((f) => {
        const props = f.properties as Record<string, unknown> | null;
        if (props?.isPointer) return false;
        const geom = f.geometry;
        if (!geom) return false;
        if (geom.type === 'Point') return false;
        return true;
    });
    console.log(
        `[merge] ${real.length} country features after merge (${newFeatures.length} new):`,
        real.map((f) => ({
            id: f.id,
            geomType: f.geometry?.type,
            name: (f.properties as Record<string, unknown>)?.name,
        }))
    );

    return result;
}
