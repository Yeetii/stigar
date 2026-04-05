import { config } from '$lib/config';
import { db } from '$lib/db';
import { activeSession } from '$lib/stores/session-store';
import { get, writable } from 'svelte/store';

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
const currentFetches = new Set<string>();

export const peaksData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());
export const summitedPeaksData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());
export const peakGroups = writable<PeakGroup[]>([]);
export const selectedPeakGroupIds = writable<string[]>([]);
export const summitStats = writable<SummitsStats | null>(null);
export const peakGroupsLoading = writable(false);
export const summitStatsLoading = writable(false);

activeSession.subscribe((active) => {
    if (active) {
        void loadSummitedPeaks();
        return;
    }

    summitedPeaksData.set(emptyFeatureCollection());
    summitStats.set(null);
});

export function addSummitedPeak(peak: GeoJSON.Feature) {
    summitedPeaksData.update((featureCollection) => {
        if (featureCollection.features.some((feature) => feature.id === peak.id)) {
            return featureCollection;
        }

        return {
            ...featureCollection,
            features: [...featureCollection.features, peak],
        };
    });
}

export async function fetchTile(x: number, y: number) {
    const key = `${x},${y}`;
    if (queriedTiles.has(key) || currentFetches.has(key)) {
        return;
    }

    queriedTiles.add(key);
    currentFetches.add(key);

    try {
        const now = Date.now();
        const cachedTile = await db.peakstiles.get([x, y]);

        if (cachedTile && now - cachedTile.time < PEAKS_TILE_TTL) {
            const cachedFeatures = await db.peaksdata.where('[x+y]').equals([x, y]).toArray();
            peaksData.update((fc) =>
                mergeFeatureCollections(fc, {
                    type: 'FeatureCollection',
                    features: cachedFeatures.map((entry) => entry.feature),
                })
            );
            return;
        }

        const response = await fetch(`${config.apiUrl}peaks/${x}/${y}`);
        if (!response.ok) {
            throw new Error('Failed to fetch peaks');
        }

        const newPeaks: GeoJSON.FeatureCollection = await response.json();
        peaksData.update((featureCollection) =>
            mergeFeatureCollections(featureCollection, newPeaks)
        );

        db.transaction('rw', db.peakstiles, db.peaksdata, async () => {
            await db.peakstiles.put({ x, y, time: now });
            const peakEntries = newPeaks.features
                .filter((f) => f.id != null)
                .map((f) => ({ id: String(f.id), x, y, feature: f }));
            await db.peaksdata.bulkPut(peakEntries);
        }).catch((err) => console.error('Failed to cache peaks tile', x, y, err));
    } catch {
        queriedTiles.delete(key);
    } finally {
        currentFetches.delete(key);
    }
}

export function ensurePeaksNear(center: { lng: number; lat: number }, tileZoom: number) {
    const tile = lngLatToTileIndices(center.lng, center.lat, tileZoom);

    for (let x = tile.x - 1; x <= tile.x + 1; x++) {
        for (let y = tile.y - 1; y <= tile.y + 1; y++) {
            void fetchTile(x, y);
        }
    }
}

export async function ensurePeaksForIds(peakIds: string[]) {
    if (peakIds.length === 0) {
        return;
    }

    const uniquePeakIds = [...new Set(peakIds)];
    const response = await fetch(
        `${config.apiUrl}gridIndices?peakIds=${encodeURIComponent(uniquePeakIds.join(','))}`
    );

    if (!response.ok) {
        throw new Error('Failed to fetch grid indices');
    }

    const gridIndices: string[] = await response.json();
    for (const tileKey of gridIndices) {
        const [x, y] = tileKey.split(',').map(Number);
        void fetchTile(x, y);
    }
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

        summitedPeaksData.set(await response.json());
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
