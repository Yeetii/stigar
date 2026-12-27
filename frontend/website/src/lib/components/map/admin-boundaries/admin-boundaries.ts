import { config } from '#lib/config.js';
import { db } from '#lib/db.js';
import { get, writable } from 'svelte/store';
import {
    ADMIN_BOUNDARIES_CACHE_VERSION,
    isAdminBoundariesCacheStale,
} from '#lib/components/map/admin-boundaries/admin-boundaries-cache.js';
import {
    pointInFeature,
    findContainingFeature,
    lngLatToTileIndices,
} from '#lib/components/map/geo.js';
import { ADMIN_BOUNDARIES_TILE_ZOOM } from '#lib/components/map/zoom-constants.js';
import { selectAdminBoundaryTiles } from './admin-boundary-tiles.js';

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

type LevelState = {
    loadedTiles: Set<string>;
    failedTiles: Set<string>;
    scheduledTiles: Set<string>;
    activeTileRequests: Map<string, { requestId: number; controller: AbortController }>;
    pendingTiles: Array<{ x: number; y: number }>;
    desiredTiles: Set<string>;
    /** Tiles scheduled via followPointers — never cancelled by loadAdminBoundariesForBounds. */
    pointerFollowedTiles: Set<string>;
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
        failedTiles: new Set(),
        scheduledTiles: new Set(),
        activeTileRequests: new Map(),
        pendingTiles: [],
        desiredTiles: new Set(),
        pointerFollowedTiles: new Set(),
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
    status: 'loaded' | 'pending' | 'failed';
};
export const debugCountryTiles = writable<DebugTileInfo[]>([]);
export const debugRegionTiles = writable<DebugTileInfo[]>([]);

function refreshDebugTiles(level?: AdminLevel) {
    const levels: AdminLevel[] = level ? [level] : [2, 4];
    for (const l of levels) {
        const s = states[l];
        const store = l === 2 ? debugCountryTiles : debugRegionTiles;
        const tiles: DebugTileInfo[] = [];
        for (const key of s.loadedTiles) {
            const [x, y] = key.split(',').map(Number);
            const infoKey = `${l}:${key}`;
            tiles.push({ x, y, features: tileFeatureInfo.get(infoKey) ?? [], status: 'loaded' });
        }
        for (const key of s.failedTiles) {
            if (s.loadedTiles.has(key) || s.scheduledTiles.has(key)) continue;
            const [x, y] = key.split(',').map(Number);
            const infoKey = `${l}:${key}`;
            tiles.push({ x, y, features: tileFeatureInfo.get(infoKey) ?? [], status: 'failed' });
        }
        for (const key of s.scheduledTiles) {
            if (s.loadedTiles.has(key)) continue;
            const [x, y] = key.split(',').map(Number);
            tiles.push({ x, y, features: [], status: 'pending' });
        }
        store.set(tiles);
    }
}

// Coalesces debug-store refreshes: scheduleTile() is called in a tight loop for
// every viewport tile and rebuilding the full tile list per call is O(n²).
const pendingDebugRefreshLevels = new Set<AdminLevel>();
let debugRefreshScheduled = false;

function scheduleDebugRefresh(level?: AdminLevel) {
    if (level) {
        pendingDebugRefreshLevels.add(level);
    } else {
        pendingDebugRefreshLevels.add(2);
        pendingDebugRefreshLevels.add(4);
    }
    if (debugRefreshScheduled) return;
    debugRefreshScheduled = true;
    queueMicrotask(() => {
        debugRefreshScheduled = false;
        const levels = [...pendingDebugRefreshLevels];
        pendingDebugRefreshLevels.clear();
        for (const pendingLevel of levels) {
            refreshDebugTiles(pendingLevel);
        }
    });
}

const tileFeatureInfo = new Map<string, DebugFeatureInfo[]>();

function recordTileNames(level: AdminLevel, key: string, fc: GeoJSON.FeatureCollection) {
    const infoKey = `${level}:${key}`;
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
    tileFeatureInfo.set(infoKey, features);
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
        s.pointerFollowedTiles.clear();
        s.data.set(emptyFeatureCollection());
    }
}

export function loadAdminBoundariesForBounds(
    level: AdminLevel,
    bounds: [[number, number], [number, number]]
) {
    const s = states[level];

    s.desiredTiles.clear();

    const tiles = selectAdminBoundaryTiles(bounds, ADMIN_BOUNDARIES_TILE_ZOOM);
    for (const { x, y } of tiles) {
        s.desiredTiles.add(`${x},${y}`);
        scheduleTile(level, x, y);
    }

    for (const [key, request] of s.activeTileRequests) {
        if (s.desiredTiles.has(key) || s.pointerFollowedTiles.has(key)) continue;
        s.scheduledTiles.delete(key);
        request.controller.abort();
    }

    for (let index = s.pendingTiles.length - 1; index >= 0; index--) {
        const key = `${s.pendingTiles[index].x},${s.pendingTiles[index].y}`;
        if (s.desiredTiles.has(key) || s.pointerFollowedTiles.has(key)) continue;
        s.scheduledTiles.delete(key);
        s.pendingTiles.splice(index, 1);
    }
}

export function loadAdminBoundariesForPoint(level: AdminLevel, lng: number, lat: number) {
    const tile = lngLatToTileIndices(lng, lat, ADMIN_BOUNDARIES_TILE_ZOOM);
    scheduleTile(level, tile.x, tile.y);
}

export async function preloadAdminBoundariesForPoint(
    level: AdminLevel,
    lng: number,
    lat: number,
    timeoutMs = 1500
) {
    loadAdminBoundariesForPoint(level, lng, lat);

    if (findContainingFeature(get(states[level].data), lng, lat)) return;

    await new Promise<void>((resolve) => {
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            unsubscribe();
            resolve();
        };

        const unsubscribe = states[level].data.subscribe((fc) => {
            if (findContainingFeature(fc, lng, lat)) {
                finish();
            }
        });

        const timeout = window.setTimeout(finish, timeoutMs);
    });
}

function isValidFeatureCollection(data: unknown): data is GeoJSON.FeatureCollection {
    return (
        data != null &&
        typeof data === 'object' &&
        'features' in data &&
        Array.isArray((data as GeoJSON.FeatureCollection).features)
    );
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
    scheduleDebugRefresh(level);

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
            !isAdminBoundariesCacheStale(cachedTile)
        ) {
            if (!isValidFeatureCollection(cachedTile.data)) {
                void db.adminboundariestiles.delete([level, x, y]).catch(() => {});
            } else {
                if (s.activeTileRequests.get(key)?.requestId === requestId) {
                    s.loadedTiles.add(key);
                    followPointers(level, cachedTile.data);
                    recordTileNames(level, key, cachedTile.data);
                    scheduleMerge(level, cachedTile.data);
                }
                scheduleDebugRefresh(level);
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
            recordTileNames(level, key, payload);
            scheduleMerge(level, payload);
        }
        scheduleDebugRefresh(level);

        void db.adminboundariestiles
            .put({
                level,
                x,
                y,
                time: now,
                cacheVersion: ADMIN_BOUNDARIES_CACHE_VERSION,
                data: payload,
            })
            .catch((error) =>
                console.error('Failed to cache admin boundaries tile', level, x, y, error)
            );
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        s.loadedTiles.delete(key);
    } finally {
        s.scheduledTiles.delete(key);
        s.pointerFollowedTiles.delete(key);
        if (s.activeTileRequests.get(key)?.requestId === requestId) {
            s.activeTileRequests.delete(key);
            s.activeRequestCount--;
            drainPending(level);
        }
        scheduleDebugRefresh(level);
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

function getPointerTargetTile(f: GeoJSON.Feature): { x: number; y: number } | null {
    if (!isPointerFeature(f)) return null;

    const props = f.properties as Record<string, unknown> | null;
    const storedX = Number(props?.storedX);
    const storedY = Number(props?.storedY);
    const storedZoom = Number(props?.storedZoom);

    if (
        Number.isInteger(storedX) &&
        Number.isInteger(storedY) &&
        (!Number.isFinite(storedZoom) || storedZoom === ADMIN_BOUNDARIES_TILE_ZOOM)
    ) {
        return { x: storedX, y: storedY };
    }

    if (f.geometry?.type !== 'Point') return null;
    const [lng, lat] = f.geometry.coordinates;
    return lngLatToTileIndices(lng, lat, ADMIN_BOUNDARIES_TILE_ZOOM);
}

function followPointers(level: AdminLevel, fc: GeoJSON.FeatureCollection) {
    const s = states[level];
    for (const f of fc.features) {
        const tile = getPointerTargetTile(f);
        if (!tile) continue;
        const key = `${tile.x},${tile.y}`;
        s.pointerFollowedTiles.add(key);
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

    return { ...existing, features: mergedFeatures };
}

/**
 * Force-refresh a single admin boundary tile by calling the API with
 * `?forceRefresh=true` and the `x-admin-key` header. This wipes the Cosmos
 * cache for that tile + admin level and re-fetches from Overpass.
 *
 * Also deletes the local Dexie cache entry and evicts the tile from the
 * in-memory loaded set so subsequent loads will re-fetch.
 */
export async function forceRefreshTile(
    level: AdminLevel,
    x: number,
    y: number,
    adminKey: string
): Promise<GeoJSON.FeatureCollection> {
    const key = `${x},${y}`;
    const s = states[level];

    // Remove from local Dexie cache
    void db.adminboundariestiles.delete([level, x, y]).catch(() => {});

    // Evict from in-memory loaded set so the tile will be refetched normally next time
    s.failedTiles.delete(key);
    s.loadedTiles.delete(key);
    tileFeatureInfo.delete(`${level}:${key}`);

    try {
        const response = await fetch(
            `${config.apiUrl}boundaries/${x}/${y}?adminLevel=${level}&forceRefresh=true`,
            {
                headers: { 'x-admin-key': adminKey },
            }
        );

        if (!response.ok) {
            throw new Error(
                `Force-refresh failed for tile ${x},${y} level ${level}: ${response.status} ${response.statusText}`
            );
        }

        const payload = (await response.json()) as GeoJSON.FeatureCollection;

        // Store fresh data in Dexie and update in-memory state
        s.loadedTiles.add(key);
        followPointers(level, payload);
        recordTileNames(level, key, payload);
        scheduleMerge(level, payload);
        scheduleDebugRefresh(level);

        void db.adminboundariestiles
            .put({
                level,
                x,
                y,
                time: Date.now(),
                cacheVersion: ADMIN_BOUNDARIES_CACHE_VERSION,
                data: payload,
            })
            .catch((error) =>
                console.error('Failed to cache force-refreshed tile', level, x, y, error)
            );

        return payload;
    } catch (error) {
        s.failedTiles.add(key);
        scheduleDebugRefresh(level);
        throw error;
    }
}
