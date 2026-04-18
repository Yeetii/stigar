import { config } from '$lib/config';
import { writable } from 'svelte/store';
import { lngLatToTileIndices } from '$lib/components/map/geo';
import { RACES_TILE_ZOOM } from '$lib/components/map/zoom-constants';

const emptyFeatureCollection = (): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: [],
});

const queriedTiles = new Set<string>();

export const racesData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());

type DebugTileInfo = { x: number; y: number; status: 'loaded' | 'pending' };
export const debugRacesTiles = writable<DebugTileInfo[]>([]);

function refreshDebugRacesTiles() {
    const tiles: DebugTileInfo[] = [];
    for (const key of queriedTiles) {
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'loaded' });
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

export async function fetchRaceTile(x: number, y: number) {
    const key = `${x},${y}`;
    if (queriedTiles.has(key)) return;
    queriedTiles.add(key);

    try {
        const response = await fetch(`${config.apiUrl}races/${x}/${y}?zoom=${RACES_TILE_ZOOM}`);
        if (!response.ok) {
            queriedTiles.delete(key);
            return;
        }
        const fc: GeoJSON.FeatureCollection = await response.json();
        // Assign stable ids based on name + coordinates to avoid duplicates
        for (const feature of fc.features) {
            if (!feature.id && feature.properties?.name) {
                feature.id = feature.properties.name;
            }
        }
        racesData.update((existing) => mergeFeatureCollections(existing, fc));
        refreshDebugRacesTiles();
    } catch {
        queriedTiles.delete(key);
        refreshDebugRacesTiles();
    }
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
