import { config } from '$lib/config';
import { writable } from 'svelte/store';
import { lngLatToTileIndices } from '$lib/components/map/geo';
import { RACES_TILE_ZOOM } from '$lib/components/map/zoom-constants';

const emptyFeatureCollection = (): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: [],
});

const queriedTiles = new Set<string>();
const queuedRaceTiles = new Set<string>();
const queuedRaceTileRequests: Array<{ x: number; y: number }> = [];
const activeTileRequests = new Map<
    string,
    {
        controller: AbortController | null;
        promise: Promise<void>;
    }
>();
const MAX_CONCURRENT_RACE_FETCHES = 15;

export const racesData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());

type DebugTileInfo = { x: number; y: number; status: 'loaded' | 'pending' };
export const debugRacesTiles = writable<DebugTileInfo[]>([]);

function refreshDebugRacesTiles() {
    const tiles: DebugTileInfo[] = [];
    for (const key of queriedTiles) {
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'loaded' });
    }
    for (const key of activeTileRequests.keys()) {
        if (queriedTiles.has(key)) continue;
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'pending' });
    }
    for (const key of queuedRaceTiles) {
        if (queriedTiles.has(key) || activeTileRequests.has(key)) continue;
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'pending' });
    }
    debugRacesTiles.set(tiles);
}

function mergeFeatureCollections(
    existing: GeoJSON.FeatureCollection,
    incoming: GeoJSON.FeatureCollection
): GeoJSON.FeatureCollection {
    const existingIds = new Set(existing.features.map((f) => f.id ?? f.properties?.name));
    const newFeatures = incoming.features.filter(
        (f) => !existingIds.has(f.id ?? f.properties?.name)
    );
    if (newFeatures.length === 0) return existing;
    return {
        type: 'FeatureCollection',
        features: [...existing.features, ...newFeatures],
    };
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
            queriedTiles.add(key);
            const fc: GeoJSON.FeatureCollection = await response.json();
            // Assign stable ids based on name + coordinates to avoid duplicates
            for (const feature of fc.features) {
                if (!feature.id && feature.properties?.name) {
                    feature.id = feature.properties.name;
                }
            }
            racesData.update((existing) => mergeFeatureCollections(existing, fc));
        } finally {
            activeTileRequests.delete(key);
            refreshDebugRacesTiles();
            processQueuedRaceTiles();
        }
    })();

    activeTileRequests.set(key, { controller, promise: request });
    refreshDebugRacesTiles();
    return request;
}

export function fetchRaceTile(x: number, y: number) {
    const key = `${x},${y}`;
    if (queriedTiles.has(key) || activeTileRequests.has(key) || queuedRaceTiles.has(key)) {
        return;
    }

    if (activeTileRequests.size < MAX_CONCURRENT_RACE_FETCHES) {
        return startRaceTileFetch(x, y);
    }

    queuedRaceTiles.add(key);
    queuedRaceTileRequests.push({ x, y });
    refreshDebugRacesTiles();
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
