import { config } from '$lib/config';
import { db } from '$lib/db';
import { activeSession } from '$lib/stores/session-store';
import { get, writable } from 'svelte/store';
import { normalizePeakFeature } from './peak-poi-details';
import { lngLatToTileIndices } from '$lib/components/map/geo';
import { PEAKS_TILE_ZOOM } from '$lib/components/map/zoom-constants';

const PEAKS_TILE_TTL = 30 * 24 * 60 * 60 * 1000; // 30 days in ms

export type PeakGroup = {
    id: string;
    parentId?: string;
    name: string;
    amountOfPeaks: number;
    peakIds: string[];
    boundrary?: GeoJSON.Feature;
};

export type VisitedPeak = {
    id: string;
    name: string;
    count: number;
    elevation: number;
};

export type SummitsStats = {
    totalPeaksClimbed: number;
    totalPeaksClimbedCategorized: number[];
    mostVisitedPeaks: VisitedPeak[];
};

const emptyFeatureCollection = (): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: [],
});

const queriedTiles = new Set<string>();
const activeTileRequests = new Map<
    string,
    {
        mode: 'viewport' | 'preload';
        controller: AbortController | null;
        promise: Promise<void>;
    }
>();

export const peaksData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());
export const summitedPeaksData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());
export const peakGroups = writable<PeakGroup[]>([]);
export const selectedPeakGroupIds = writable<string[]>([]);
export const summitStats = writable<SummitsStats | null>(null);
export const peakGroupsLoading = writable(false);
export const summitStatsLoading = writable(false);
export const peakFiltersOpen = writable(false);

export type DebugTileInfo = { x: number; y: number; status: 'loaded' | 'pending' };
export const debugPeaksTiles = writable<DebugTileInfo[]>([]);

function refreshDebugPeaksTiles() {
    const tiles: DebugTileInfo[] = [];
    for (const key of queriedTiles) {
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'loaded' });
    }
    for (const [key] of activeTileRequests) {
        if (queriedTiles.has(key)) continue;
        const [x, y] = key.split(',').map(Number);
        tiles.push({ x, y, status: 'pending' });
    }
    debugPeaksTiles.set(tiles);
}

activeSession.subscribe((active) => {
    if (active) {
        void loadSummitedPeaks();
        return;
    }

    summitedPeaksData.set(emptyFeatureCollection());
    summitStats.set(null);
});

export function addSummitedPeak(peak: GeoJSON.Feature) {
    const normalizedPeak = normalizePeakFeature(peak);
    summitedPeaksData.update((featureCollection) => {
        if (featureCollection.features.some((feature) => feature.id === normalizedPeak.id)) {
            return featureCollection;
        }

        return {
            ...featureCollection,
            features: [...featureCollection.features, normalizedPeak],
        };
    });
}

export async function fetchTile(x: number, y: number, mode: 'viewport' | 'preload' = 'viewport') {
    const key = `${x},${y}`;
    if (queriedTiles.has(key)) {
        return;
    }

    const existingRequest = activeTileRequests.get(key);
    if (existingRequest) {
        if (mode === 'preload' && existingRequest.mode === 'viewport') {
            existingRequest.mode = 'preload';
        }
        return existingRequest.promise;
    }

    queriedTiles.add(key);
    refreshDebugPeaksTiles();

    const controller = mode === 'viewport' ? new AbortController() : null;

    const request = (async () => {
        try {
            const now = Date.now();
            const cachedTile = await db.peakstiles.get([x, y]);

            if (cachedTile && now - cachedTile.time < PEAKS_TILE_TTL) {
                const cachedFeatures = await db.peaksdata.where('[x+y]').equals([x, y]).toArray();
                peaksData.update((fc) =>
                    mergeFeatureCollections(fc, {
                        type: 'FeatureCollection',
                        features: cachedFeatures.map((entry) =>
                            normalizePeakFeature(entry.feature)
                        ),
                    })
                );
                refreshDebugPeaksTiles();
                return;
            }

            const response = await fetch(
                `${config.apiUrl}peaks/${x}/${y}?zoom=${PEAKS_TILE_ZOOM}`,
                {
                    signal: controller?.signal,
                }
            );
            if (!response.ok) {
                throw new Error('Failed to fetch peaks');
            }

            const responseJson: GeoJSON.FeatureCollection = await response.json();
            const newPeaks: GeoJSON.FeatureCollection = {
                ...responseJson,
                features: responseJson.features.map((feature) => normalizePeakFeature(feature)),
            };
            peaksData.update((featureCollection) =>
                mergeFeatureCollections(featureCollection, newPeaks)
            );
            refreshDebugPeaksTiles();

            db.transaction('rw', db.peakstiles, db.peaksdata, async () => {
                await db.peakstiles.put({ x, y, time: now });
                const peakEntries = newPeaks.features
                    .filter((f) => f.id != null)
                    .map((f) => ({ id: String(f.id), x, y, feature: f }));
                await db.peaksdata.bulkPut(peakEntries);
            }).catch((err) => console.error('Failed to cache peaks tile', x, y, err));
        } catch (error) {
            queriedTiles.delete(key);
            refreshDebugPeaksTiles();
            if (!(error instanceof DOMException && error.name === 'AbortError')) {
                throw error;
            }
        } finally {
            activeTileRequests.delete(key);
        }
    })();

    activeTileRequests.set(key, { mode, controller, promise: request });
    return request;
}

export function ensurePeaksNear(center: { lng: number; lat: number }, tileZoom: number) {
    const tile = lngLatToTileIndices(center.lng, center.lat, tileZoom);
    const nextViewportTileKeys = new Set<string>();

    const tiles: Array<{ x: number; y: number }> = [];
    for (let x = tile.x - 1; x <= tile.x + 1; x++) {
        for (let y = tile.y - 1; y <= tile.y + 1; y++) {
            tiles.push({ x, y });
        }
    }
    tiles.sort(
        (a, b) =>
            (a.x - tile.x) ** 2 + (a.y - tile.y) ** 2 - ((b.x - tile.x) ** 2 + (b.y - tile.y) ** 2)
    );
    for (const { x, y } of tiles) {
        const key = `${x},${y}`;
        nextViewportTileKeys.add(key);
        void fetchTile(x, y, 'viewport');
    }

    for (const [key, request] of activeTileRequests) {
        if (request.mode === 'viewport' && !nextViewportTileKeys.has(key)) {
            request.controller?.abort();
        }
    }
}

export async function ensurePeaksForIds(peakIds: string[]) {
    if (peakIds.length === 0) {
        return;
    }

    const uniquePeakIds = [...new Set(peakIds)];
    const response = await fetch(
        `${config.apiUrl}gridIndices?peakIds=${encodeURIComponent(uniquePeakIds.join(','))}&zoom=${PEAKS_TILE_ZOOM}`
    );

    if (!response.ok) {
        throw new Error('Failed to fetch grid indices');
    }

    const gridIndices: string[] = await response.json();
    await Promise.all(
        gridIndices.map((tileKey) => {
            const [x, y] = tileKey.split(',').map(Number);
            return fetchTile(x, y, 'preload');
        })
    );
}

export async function loadSummitedPeaks() {
    if (!get(activeSession)) {
        summitedPeaksData.set(emptyFeatureCollection());
        return;
    }

    try {
        const response = await fetch(`${config.apiUrl}summitedPeaks`, { credentials: 'include' });
        if (response.status === 401) {
            activeSession.set(false);
            summitedPeaksData.set(emptyFeatureCollection());
            return;
        }

        if (!response.ok) {
            throw new Error('Failed to fetch summited peaks');
        }

        const responseJson: GeoJSON.FeatureCollection = await response.json();
        summitedPeaksData.set({
            ...responseJson,
            features: responseJson.features.map((feature) => normalizePeakFeature(feature)),
        });
    } catch {
        // Session may not be ready yet
    }
}

export async function loadPeakGroups() {
    if (get(peakGroupsLoading) || get(peakGroups).length > 0) {
        return;
    }

    peakGroupsLoading.set(true);
    try {
        const response = await fetch(`${config.apiUrl}peaksGroups`);
        if (!response.ok) {
            throw new Error('Failed to fetch peak groups');
        }

        const groups: PeakGroup[] = await response.json();
        peakGroups.set(
            [...groups].sort(
                (left, right) =>
                    right.amountOfPeaks - left.amountOfPeaks || left.name.localeCompare(right.name)
            )
        );
    } finally {
        peakGroupsLoading.set(false);
    }
}

export async function loadSummitStats() {
    if (!get(activeSession) || get(summitStatsLoading)) {
        return;
    }

    summitStatsLoading.set(true);
    try {
        const response = await fetch(`${config.apiUrl}summitsStats`, { credentials: 'include' });
        if (response.status === 401) {
            activeSession.set(false);
            summitStats.set(null);
            return;
        }

        if (!response.ok) {
            throw new Error('Failed to fetch summit stats');
        }

        summitStats.set(await response.json());
    } finally {
        summitStatsLoading.set(false);
    }
}

export function getSelectedPeakIds() {
    const groupsById = new Map(get(peakGroups).map((group) => [group.id, group]));
    const peakIds = new Set<string>();

    for (const groupId of get(selectedPeakGroupIds)) {
        const group = groupsById.get(groupId);
        group?.peakIds.forEach((peakId) => peakIds.add(peakId));
    }

    return [...peakIds];
}

function mergeFeatureCollections(
    existing: GeoJSON.FeatureCollection,
    incoming: GeoJSON.FeatureCollection
) {
    const seenIds = new Set(existing.features.map((feature) => String(feature.id)));
    const mergedFeatures = [...existing.features];

    for (const feature of incoming.features) {
        const featureId = feature.id == null ? null : String(feature.id);
        if (featureId && seenIds.has(featureId)) {
            continue;
        }

        if (featureId) {
            seenIds.add(featureId);
        }

        mergedFeatures.push(feature);
    }

    return {
        ...existing,
        features: mergedFeatures,
    };
}
