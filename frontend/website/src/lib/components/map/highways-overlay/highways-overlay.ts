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
    isUsableHighwayTileCacheEntry,
    HIGHWAY_TILE_PROTOCOL,
} from '$lib/components/map/highways-overlay/highway-tiles';
import {
    HIGHWAYS_VECTOR_SOURCE_ID,
    HIGHWAYS_VECTOR_SOURCE_LAYER,
} from '$lib/components/map/trails/highways-style';

// ── Protocol registration ────────────────────────────────────────────────────

let protocolRegistered = false;

export function registerHighwayTileProtocol() {
    if (protocolRegistered) return;
    protocolRegistered = true;

    maplibregl.addProtocol(HIGHWAY_TILE_PROTOCOL, async (params, abortController) => {
        const match = params.url.match(/idb-highways:\/\/(\d+)\/(\d+)\/(\d+)/);
        if (!match) throw new Error(`Invalid highway tile URL: ${params.url}`);

        const z = Number(match[1]);
        const x = Number(match[2]);
        const y = Number(match[3]);
        const now = Date.now();

        const cached = await db.highwaytiles.get([z, x, y]);
        if (isUsableHighwayTileCacheEntry(cached, z, now)) {
            return { data: cached.payload };
        }

        const response = await fetch(buildHighwayTileUrl(config.apiUrl, z, x, y), {
            signal: abortController.signal,
        });

        if (!response.ok) {
            throw new Error(`Highway tile ${z}/${x}/${y}: ${response.status}`);
        }

        const payload = await response.arrayBuffer();

        if (payload.byteLength > 0) {
            db.highwaytiles.put({ z, x, y, time: now, payload }).catch(() => {});
        }

        return { data: payload };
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
    const pendingTiles = new Set<string>();
    const failedTiles = new Set<string>();

    function refreshHighwaysData() {
        const features = mapInstance.querySourceFeatures(HIGHWAYS_VECTOR_SOURCE_ID, {
            sourceLayer: HIGHWAYS_VECTOR_SOURCE_LAYER,
        });
        highwaysData.set({ type: 'FeatureCollection', features });
        _currentZoom.set(Math.round(mapInstance.getZoom()));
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
            refreshHighwaysData();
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

    mapInstance.on('sourcedataloading', onSourceDataLoading);
    mapInstance.on('sourcedata', onSourceData);
    mapInstance.on('error', onError as (e: maplibregl.ErrorEvent) => void);

    return () => {
        mapInstance.off('sourcedataloading', onSourceDataLoading);
        mapInstance.off('sourcedata', onSourceData);
        mapInstance.off('error', onError as (e: maplibregl.ErrorEvent) => void);
    };
}

// ── Force refresh ────────────────────────────────────────────────────────────

/**
 * Delete a tile from the IndexedDB cache. MapLibre will re-fetch it from the API
 * the next time the tile is requested (e.g. after a pan/zoom).
 */
export async function forceRefreshHighwayTile(
    x: number,
    y: number
): Promise<GeoJSON.FeatureCollection> {
    const z = get(_currentZoom);
    await db.highwaytiles.delete([z, x, y]);
    return { type: 'FeatureCollection', features: [] };
}
