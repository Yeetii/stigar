import { config } from '$lib/config';
import { writable } from 'svelte/store';
import { lngLatToTileIndices } from '$lib/components/map/geo';
import { RACES_TILE_ZOOM } from '$lib/components/map/zoom-constants';

const emptyFeatureCollection = (): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: [],
});

const loadedRaceTiles = new Map<string, GeoJSON.FeatureCollection>();
const queuedRaceTiles = new Set<string>();
const queuedRaceTileRequests: Array<{ x: number; y: number }> = [];
const activeTileRequests = new Map<
    string,
    {
        controller: AbortController | null;
        promise: Promise<void>;
    }
>();
const MAX_CONCURRENT_RACE_FETCHES = 7;
let debugRefreshScheduled = false;
let debugStoreEnabled = false;
let racesDataRefreshScheduled = false;

export const racesData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());

type DebugTileInfo = { x: number; y: number; status: 'loaded' | 'pending' };
export const debugRacesTiles = writable<DebugTileInfo[]>([]);

function getMergedRacesData(): GeoJSON.FeatureCollection {
    const features = Array.from(loadedRaceTiles.values()).flatMap((tile) => tile.features);
    return { type: 'FeatureCollection', features };
}

function refreshDebugRacesTiles() {
    const tiles: DebugTileInfo[] = [];
    for (const key of loadedRaceTiles.keys()) {
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'loaded' });
    }
    for (const key of activeTileRequests.keys()) {
        if (loadedRaceTiles.has(key)) continue;
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'pending' });
    }
    for (const key of queuedRaceTiles) {
        if (loadedRaceTiles.has(key) || activeTileRequests.has(key)) continue;
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'pending' });
    }
    debugRacesTiles.set(tiles);
}

export function setDebugRacesUpdatesEnabled(enabled: boolean) {
    debugStoreEnabled = enabled;
    if (enabled) {
        refreshDebugRacesTiles();
    }
}

function scheduleDebugRefresh() {
    if (!debugStoreEnabled || debugRefreshScheduled) return;
    debugRefreshScheduled = true;
    queueMicrotask(() => {
        debugRefreshScheduled = false;
        refreshDebugRacesTiles();
    });
}

function scheduleRacesDataRefresh() {
    if (racesDataRefreshScheduled) return;
    racesDataRefreshScheduled = true;
    queueMicrotask(() => {
        racesDataRefreshScheduled = false;
        racesData.set(getMergedRacesData());
    });
}

function processQueuedRaceTiles() {
    while (
        activeTileRequests.size < MAX_CONCURRENT_RACE_FETCHES &&
        queuedRaceTileRequests.length > 0
    ) {
        const { x, y } = queuedRaceTileRequests.shift()!;
        queuedRaceTiles.delete(`${x},${y}`);
        startRaceTileFetch(x, y);
    }
}

function startRaceTileFetch(x: number, y: number) {
    const key = `${x},${y}`;
    const controller = new AbortController();
    const request = (async () => {
        try {
            const response = await fetch(
                `${config.apiUrl}races/${x}/${y}?zoom=${RACES_TILE_ZOOM}`,
                { signal: controller.signal }
            );
            if (!response.ok) {
                return;
            }
            const fc: GeoJSON.FeatureCollection = await response.json();
            // Assign stable ids based on name + coordinates to avoid duplicates
            for (const feature of fc.features) {
                if (!feature.id && feature.properties?.name) {
                    feature.id = feature.properties.name;
                }
            }
            loadedRaceTiles.set(key, fc);
            scheduleRacesDataRefresh();
        } finally {
            activeTileRequests.delete(key);
            scheduleDebugRefresh();
            processQueuedRaceTiles();
        }
    })();

    activeTileRequests.set(key, { controller, promise: request });
    scheduleDebugRefresh();
    return request;
}

export function fetchRaceTile(x: number, y: number) {
    const key = `${x},${y}`;
    if (loadedRaceTiles.has(key) || activeTileRequests.has(key) || queuedRaceTiles.has(key)) {
        return;
    }

    if (activeTileRequests.size < MAX_CONCURRENT_RACE_FETCHES) {
        return startRaceTileFetch(x, y);
    }

    queuedRaceTiles.add(key);
    queuedRaceTileRequests.push({ x, y });
    scheduleDebugRefresh();
}

export function ensureRacesForBounds(bounds: maplibregl.LngLatBounds) {
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    const tileMin = lngLatToTileIndices(sw.lng, ne.lat, RACES_TILE_ZOOM);
    const tileMax = lngLatToTileIndices(ne.lng, sw.lat, RACES_TILE_ZOOM);

    const centerX = (tileMin.x + tileMax.x) / 2;
    const centerY = (tileMin.y + tileMax.y) / 2;
    const tiles: Array<{ x: number; y: number }> = [];
    for (let x = tileMin.x; x <= tileMax.x; x++) {
        for (let y = tileMin.y; y <= tileMax.y; y++) {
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
        fetchRaceTile(x, y);
    }
}
