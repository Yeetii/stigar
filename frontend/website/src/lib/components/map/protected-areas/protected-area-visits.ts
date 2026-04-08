import { config } from '$lib/config';
import { activeSession } from '$lib/stores/session-store';
import { get, writable } from 'svelte/store';

export type VisitedProtectedArea = {
    areaId: string;
    name: string;
    areaType: string;
    timesVisited: number;
    activityIds: string[];
    dates: string[];
    wikidata?: string | null;
    wikimediaCommons?: string | null;
};

type VisitedPathProperties = {
    id?: string;
    name?: string;
    ref?: string;
    highway?: string;
    surface?: string;
    timesVisited?: number;
    activityIds?: string[];
    visitedDates?: string[];
    firstVisited?: string;
    lastVisited?: string;
};

export type VisitedPathFeature = GeoJSON.Feature<GeoJSON.Geometry, VisitedPathProperties>;

const emptyFeatureCollection = (): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: [],
});

export const visitedProtectedAreas = writable<VisitedProtectedArea[]>([]);
export const visitedProtectedAreasLoading = writable(false);
export const visitedPaths = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());
export const visitedPathsLoading = writable(false);

activeSession.subscribe((active) => {
    if (active) {
        return;
    }

    visitedProtectedAreas.set([]);
    visitedPaths.set(emptyFeatureCollection());
});

export async function loadVisitedProtectedAreas(force = false) {
    if (!get(activeSession) || (get(visitedProtectedAreasLoading) && !force)) {
        return;
    }

    if (!force && get(visitedProtectedAreas).length > 0) {
        return;
    }

    visitedProtectedAreasLoading.set(true);
    try {
        const response = await fetch(`${config.apiUrl}visitedProtectedAreas`, {
            credentials: 'include',
        });

        if (response.status === 401) {
            activeSession.set(false);
            visitedProtectedAreas.set([]);
            return;
        }

        if (!response.ok) {
            throw new Error('Failed to fetch visited protected areas');
        }

        const areas = ((await response.json()) as VisitedProtectedArea[]).sort(
            (left, right) =>
                right.timesVisited - left.timesVisited || left.name.localeCompare(right.name)
        );
        visitedProtectedAreas.set(areas);
    } finally {
        visitedProtectedAreasLoading.set(false);
    }
}

export async function loadVisitedPaths(force = false) {
    if (!get(activeSession) || (get(visitedPathsLoading) && !force)) {
        return;
    }

    if (!force && get(visitedPaths).features.length > 0) {
        return;
    }

    visitedPathsLoading.set(true);
    try {
        const response = await fetch(`${config.apiUrl}visitedPaths`, {
            credentials: 'include',
        });

        if (response.status === 401) {
            activeSession.set(false);
            visitedPaths.set(emptyFeatureCollection());
            return;
        }

        if (!response.ok) {
            throw new Error('Failed to fetch visited paths');
        }

        const featureCollection = (await response.json()) as GeoJSON.FeatureCollection;
        visitedPaths.set({
            ...featureCollection,
            features: [...featureCollection.features].sort((left, right) => {
                const leftTimes = Number(
                    (left.properties as VisitedPathProperties | undefined)?.timesVisited ?? 0
                );
                const rightTimes = Number(
                    (right.properties as VisitedPathProperties | undefined)?.timesVisited ?? 0
                );
                return (
                    rightTimes - leftTimes ||
                    getVisitedPathName(left).localeCompare(getVisitedPathName(right))
                );
            }),
        });
    } finally {
        visitedPathsLoading.set(false);
    }
}

export function getVisitedPathName(feature: GeoJSON.Feature) {
    const properties = (feature.properties ?? {}) as VisitedPathProperties;
    return (
        properties.name || properties.ref || properties.id || String(feature.id || 'Unnamed path')
    );
}

export function getVisitedPathSummary(feature: GeoJSON.Feature) {
    const properties = (feature.properties ?? {}) as VisitedPathProperties;
    const parts = [properties.highway, properties.surface].filter(
        (value): value is string => typeof value === 'string' && value.length > 0
    );
    return parts.join(' · ');
}
