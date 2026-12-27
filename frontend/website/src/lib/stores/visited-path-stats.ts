import { config } from '#lib/config.js';
import { apiFetch } from '#lib/logic/session-auth.js';
import { activeSession } from '#lib/stores/session-store.js';
import { get, writable } from 'svelte/store';

export type VisitedPath = {
    osmId: string;
    name: string | null;
    type: string | null;
    timesVisited: number;
    first: string | null;
    last: string | null;
};

type RawVisitedPath = {
    osmId?: unknown;
    name?: unknown;
    type?: unknown;
    timesVisited?: unknown;
    first?: unknown;
    last?: unknown;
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
    const osmId = normalizeOptionalString(candidate.osmId);
    if (!osmId) {
        return null;
    }

    const first = normalizeOptionalString(candidate.first);
    const last = normalizeOptionalString(candidate.last);
    const timesVisited =
        typeof candidate.timesVisited === 'number' && Number.isFinite(candidate.timesVisited)
            ? candidate.timesVisited
            : 0;

    return {
        osmId,
        name: normalizeOptionalString(candidate.name),
        type: normalizeOptionalString(candidate.type),
        timesVisited,
        first,
        last,
    };
}

export const visitedPaths = writable<VisitedPath[]>([]);
export const visitedPathsLoading = writable(false);

activeSession.subscribe((active) => {
    if (!active) {
        visitedPaths.set([]);
    }
});

export async function loadVisitedPaths(force = false) {
    if (!get(activeSession) || (get(visitedPathsLoading) && !force)) {
        return;
    }

    if (!force && get(visitedPaths).length > 0) {
        return;
    }

    visitedPathsLoading.set(true);
    try {
        const response = await apiFetch(`${config.apiUrl}visitedPaths`);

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
                    (left.name ?? left.osmId).localeCompare(right.name ?? right.osmId)
            );
        visitedPaths.set(paths);
    } finally {
        visitedPathsLoading.set(false);
    }
}

export function getVisitedPathName(path: VisitedPath): string {
    return path.name ?? path.osmId;
}

export function getVisitedPathSummary(path: VisitedPath): string {
    return path.type ?? '';
}
