import { writable } from 'svelte/store';
import { lngLatToTileIndices } from '$lib/components/map/geo';
import { RACES_TILE_ZOOM } from '$lib/components/map/zoom-constants';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

const RACES_PM_TILES_URL =
    'https://cosmoslocalstorage.blob.core.windows.net/race-tiles/production/trails.pmtiles';
let racesPMTiles: PMTiles | null = null;
let racesPMTilesLoading: Promise<void> | null = null;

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
const MAX_CONCURRENT_RACE_FETCHES = 15;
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

async function getRacesPMTiles(): Promise<PMTiles> {
    if (racesPMTiles) return racesPMTiles;
    if (!racesPMTilesLoading) {
        racesPMTiles = new PMTiles(RACES_PM_TILES_URL);
        racesPMTilesLoading = racesPMTiles
            .getHeader()
            .then(() => undefined)
            .catch((error) => {
                racesPMTiles = null;
                racesPMTilesLoading = null;
                throw error;
            });
    }
    await racesPMTilesLoading;
    return racesPMTiles!;
}

function tileToGeoJSON(
    x: number,
    y: number,
    z: number,
    data: Uint8Array
): GeoJSON.FeatureCollection {
    const vt = new VectorTile(new Pbf(data));
    const layerNames = Object.keys(vt.layers);
    if (layerNames.length === 0) {
        return emptyFeatureCollection();
    }
    const layer = vt.layers[layerNames[0]];
    const features: GeoJSON.Feature[] = [];
    for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        const geo = feature.toGeoJSON(x, y, z) as GeoJSON.Feature;
        if (!geo.id && geo.properties?.name) {
            geo.id = String(geo.properties.name);
        }
        features.push(geo);
    }
    return { type: 'FeatureCollection', features };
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
            const pmtiles = await getRacesPMTiles();
            const tile = await pmtiles.getZxy(RACES_TILE_ZOOM, x, y, controller.signal);
            if (!tile?.data || tile.data.byteLength === 0) {
                return;
            }
            const tileData =
                tile.data instanceof Uint8Array
                    ? tile.data
                    : new Uint8Array(tile.data as ArrayBuffer);
            const fc = tileToGeoJSON(x, y, RACES_TILE_ZOOM, tileData);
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
