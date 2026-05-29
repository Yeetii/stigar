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

export type VisitedRegion = {
    areaId: string;
    name: string;
    areaType: 'region';
    timesVisited: number;
    activityIds: string[];
    dates: string[];
    'isO3166-1'?: boolean;
    countryId?: string;
};

export type VisitedCountry = {
    areaId: string;
    name: string;
    areaType: 'country';
    timesVisited: number;
    activityIds: string[];
    dates: string[];
};

export type VisitedPath = {
    pathId: string;
    name: string | null;
    type: string | null;
    timesVisited: number;
    first: string | null;
    last: string | null;
    osmId: string | null;
};

type RawVisitedPath = {
    pathId?: unknown;
    name?: unknown;
    type?: unknown;
    timesVisited?: unknown;
    first?: unknown;
    last?: unknown;
    osmId?: unknown;
};

function normalizeOptionalString(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function normalizeVisitedPath(raw: unknown): VisitedPath | null {
    if (!raw || typeof raw !== 'object') {
        return null;
    }

    const candidate = raw as RawVisitedPath;
    const pathId = normalizeOptionalString(candidate.pathId);
    if (!pathId) {
        return null;
    }

    const first = normalizeOptionalString(candidate.first);
    const last = normalizeOptionalString(candidate.last);
    const timesVisited =
        typeof candidate.timesVisited === 'number' && Number.isFinite(candidate.timesVisited)
            ? candidate.timesVisited
            : 0;

    return {
        pathId,
        name: normalizeOptionalString(candidate.name),
        type: normalizeOptionalString(candidate.type),
        timesVisited,
        first,
        last,
        osmId: normalizeOptionalString(candidate.osmId),
    };
}

export const visitedProtectedAreas = writable<VisitedProtectedArea[]>([]);
export const visitedProtectedAreasLoading = writable(false);
export const visitedRegions = writable<VisitedRegion[]>([]);
export const visitedRegionsLoading = writable(false);
export const visitedCountries = writable<VisitedCountry[]>([]);
export const visitedCountriesLoading = writable(false);
export const visitedPaths = writable<VisitedPath[]>([]);
export const visitedPathsLoading = writable(false);

activeSession.subscribe((active) => {
    if (active) {
        return;
    }

    visitedProtectedAreas.set([]);
    visitedRegions.set([]);
    visitedCountries.set([]);
    visitedPaths.set([]);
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
        const response = await fetch(
            `${config.apiUrl}visitedAreas?areaType=national_park,nature_reserve,protected_area`,
            {
                credentials: 'include',
            }
        );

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

export async function loadVisitedRegions(force = false) {
    if (!get(activeSession) || (get(visitedRegionsLoading) && !force)) {
        return;
    }

    if (!force && get(visitedRegions).length > 0) {
        return;
    }

    visitedRegionsLoading.set(true);
    try {
        const response = await fetch(`${config.apiUrl}visitedAreas?areaType=region`, {
            credentials: 'include',
        });

        if (response.status === 401) {
            activeSession.set(false);
            visitedRegions.set([]);
            return;
        }

        if (!response.ok) {
            throw new Error('Failed to fetch visited regions');
        }

        const regions = ((await response.json()) as VisitedRegion[]).sort(
            (left, right) =>
                right.timesVisited - left.timesVisited || left.name.localeCompare(right.name)
        );
        visitedRegions.set(regions);
    } finally {
        visitedRegionsLoading.set(false);
    }
}

export async function loadVisitedCountries(force = false) {
    if (!get(activeSession) || (get(visitedCountriesLoading) && !force)) {
        return;
    }

    if (!force && get(visitedCountries).length > 0) {
        return;
    }

    visitedCountriesLoading.set(true);
    try {
        const response = await fetch(`${config.apiUrl}visitedAreas?areaType=country`, {
            credentials: 'include',
        });

        if (response.status === 401) {
            activeSession.set(false);
            visitedCountries.set([]);
            return;
        }

        if (!response.ok) {
            throw new Error('Failed to fetch visited countries');
        }

        const countries = ((await response.json()) as VisitedCountry[]).sort(
            (left, right) =>
                right.timesVisited - left.timesVisited || left.name.localeCompare(right.name)
        );
        visitedCountries.set(countries);
    } finally {
        visitedCountriesLoading.set(false);
    }
}

export async function loadVisitedPaths(force = false) {
    if (!get(activeSession) || (get(visitedPathsLoading) && !force)) {
        return;
    }

    if (!force && get(visitedPaths).length > 0) {
        return;
    }

    visitedPathsLoading.set(true);
    try {
        const response = await fetch(`${config.apiUrl}visitedPaths`, {
            credentials: 'include',
        });

        if (response.status === 401) {
            activeSession.set(false);
            visitedPaths.set([]);
            return;
        }

        if (!response.ok) {
            throw new Error('Failed to fetch visited paths');
        }

        const rawPaths = await response.json();
        const paths = (Array.isArray(rawPaths) ? rawPaths : [])
            .map(normalizeVisitedPath)
            .filter((path): path is VisitedPath => path !== null)
            .sort(
                (left, right) =>
                    right.timesVisited - left.timesVisited ||
                    (left.name ?? left.pathId).localeCompare(right.name ?? right.pathId)
            );
        visitedPaths.set(paths);
    } finally {
        visitedPathsLoading.set(false);
    }
}

export function getVisitedPathName(path: VisitedPath): string {
    return path.name ?? path.pathId;
}

export function getVisitedPathSummary(path: VisitedPath): string {
    return path.type ?? '';
}
