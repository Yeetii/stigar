import { browser } from '$app/environment';
import { config } from '$lib/config';
import { db } from '$lib/db';
import { writable } from 'svelte/store';

/**
 * Admin Boundaries tile API contract
 * ===================================
 * GET /api/boundaries/{x}/{y}?adminLevel={2|4}
 *
 * Tile zoom is fixed at 6. adminLevel=2 returns country boundaries,
 * adminLevel=4 returns state/region boundaries.
 */

export type AdminLevel = 2 | 4;

const ADMIN_BOUNDARIES_TILE_ZOOM = 6;
const MAX_CONCURRENT_TILE_REQUESTS = 3;
const ADMIN_BOUNDARIES_TILE_TTL = 30 * 24 * 60 * 60 * 1000;

type LevelState = {
    loadedTiles: Set<string>;
    scheduledTiles: Set<string>;
    activeTileRequests: Map<string, { requestId: number; controller: AbortController }>;
    pendingTiles: Array<{ x: number; y: number }>;
    desiredTiles: Set<string>;
    activeRequestCount: number;
    data: ReturnType<typeof writable<GeoJSON.FeatureCollection>>;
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
    };
}

const states: Record<AdminLevel, LevelState> = {
    2: createLevelState(),
    4: createLevelState(),
};

let nextRequestId = 1;

export const countryBoundariesData = states[2].data;
export const regionBoundariesData = states[4].data;

if (browser) {
    void hydrateAdminBoundariesFromCache(2);
}

export function findContainingFeature(
    data: GeoJSON.FeatureCollection,
    lng: number,
    lat: number
): GeoJSON.Feature | null {
    for (const feature of data.features) {
        if (pointInFeature(lng, lat, feature)) return feature;
    }
    return null;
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

    for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
            s.desiredTiles.add(`${x},${y}`);
            scheduleTile(level, x, y);
        }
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

async function hydrateAdminBoundariesFromCache(level: AdminLevel) {
    const s = states[level];
    const now = Date.now();
    const cachedTiles = (await db.adminboundariestiles.toArray()).filter(
        (tile) => tile.level === level && now - tile.time < ADMIN_BOUNDARIES_TILE_TTL
    );

    if (cachedTiles.length === 0) {
        return;
    }

    let hydratedData = emptyFeatureCollection();
    for (const tile of cachedTiles) {
        s.loadedTiles.add(`${tile.x},${tile.y}`);
        hydratedData = mergeFeatureCollections(hydratedData, tile.data);
    }

    s.data.update((fc) => mergeFeatureCollections(fc, hydratedData));
}

function scheduleTile(level: AdminLevel, x: number, y: number) {
    const s = states[level];
    const key = `${x},${y}`;
    if (s.loadedTiles.has(key) || s.scheduledTiles.has(key)) return;
    s.scheduledTiles.add(key);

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

        if (cachedTile && now - cachedTile.time < ADMIN_BOUNDARIES_TILE_TTL) {
            if (s.activeTileRequests.get(key)?.requestId === requestId) {
                s.loadedTiles.add(key);
                s.data.update((fc) => mergeFeatureCollections(fc, cachedTile.data));
            }
            return;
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

        if (s.activeTileRequests.get(key)?.requestId === requestId) {
            s.data.update((fc) => mergeFeatureCollections(fc, payload));
        }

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
    }
}

function drainPending(level: AdminLevel) {
    const s = states[level];
    while (s.activeRequestCount < MAX_CONCURRENT_TILE_REQUESTS && s.pendingTiles.length > 0) {
        const next = s.pendingTiles.shift()!;
        void startTileFetch(level, next.x, next.y);
    }
}

function mergeFeatureCollections(
    existing: GeoJSON.FeatureCollection,
    incoming: GeoJSON.FeatureCollection
) {
    const mergedFeatures = [...existing.features];
    const existingIds = new Set(existing.features.map((feature) => String(feature.id)));

    for (const feature of incoming.features) {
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

export function pointInFeature(lng: number, lat: number, feature: GeoJSON.Feature) {
    const geom = feature.geometry;
    if (!geom) return false;
    if (geom.type === 'Polygon') {
        return pointInPolygon(lng, lat, geom.coordinates);
    }
    if (geom.type === 'MultiPolygon') {
        for (const polygon of geom.coordinates) {
            if (pointInPolygon(lng, lat, polygon)) return true;
        }
    }
    return false;
}

function pointInPolygon(lng: number, lat: number, rings: number[][][]): boolean {
    if (rings.length === 0) return false;
    if (!pointInRing(lng, lat, rings[0])) return false;
    for (let index = 1; index < rings.length; index++) {
        if (pointInRing(lng, lat, rings[index])) return false;
    }
    return true;
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
    let inside = false;
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
        const [x1, y1] = ring[index];
        const [x2, y2] = ring[previous];
        const intersects =
            y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1 + 1e-12) + x1;
        if (intersects) inside = !inside;
    }
    return inside;
}
