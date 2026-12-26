import { config } from '#lib/config.js';
import { apiFetch } from '#lib/logic/session-auth.js';
import { activeSession } from '#lib/stores/session-store.js';
import { get, writable } from 'svelte/store';
import { normalizePeakFeature } from './peak-poi-details';
import { PEAKS_TILE_ZOOM } from '#lib/components/map/zoom-constants.js';
import { createTileFetcher } from '../tile-fetcher';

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

// Create tile fetcher for peaks
const peaksFetcher = createTileFetcher({
    tileZoom: PEAKS_TILE_ZOOM,
    getApiUrl: (x, y) => `${config.apiUrl}peaks/${x}/${y}?zoom=${PEAKS_TILE_ZOOM}`,
    normalizeFeature: normalizePeakFeature,
    ttlMs: PEAKS_TILE_TTL,
});

function refreshDebugPeaksTiles() {
    const tiles: DebugTileInfo[] = [];
    // We need access to internal state for debug - for now, just return empty
    // The original implementation tracked queriedTiles and activeTileRequests
    // This would need to be exposed from the fetcher if needed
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

// Re-export fetcher functions for peaks
export async function fetchTile(x: number, y: number, mode: 'viewport' | 'preload' = 'viewport') {
    return peaksFetcher.fetchTile(x, y, mode);
}

export function ensurePeaksNear(center: { lng: number; lat: number }) {
    peaksFetcher.ensureTilesNear(center);
    // Update peaksData from fetcher's features
    peaksData.set({
        type: 'FeatureCollection',
        features: peaksFetcher.getFeatures(),
    });
    refreshDebugPeaksTiles();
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
        const response = await apiFetch(`${config.apiUrl}summitedPeaks`);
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
        const response = await apiFetch(`${config.apiUrl}summitsStats`);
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
