/**
 * Shared store for visited path IDs fetched from /visitedPaths.
 * Used by both the TrailsLayer (map coloring) and unexplored % computation.
 * Auto-loads when the user has an active session.
 */

import { writable, get } from 'svelte/store';
import { browser } from '$app/environment';
import { config } from '$lib/config';
import { activeSession } from '$lib/stores/session-store';

export const visitedPathIds = writable<Set<string>>(new Set());
export const visitedPathVisitCounts = writable<Map<string, number>>(new Map());

let loaded = false;
let loading = false;

const INT64_MIN = -(1n << 63n);
const INT64_MAX = (1n << 63n) - 1n;
const UINT64_MAX = (1n << 64n) - 1n;
const UINT64_MOD = 1n << 64n;

type VisitedPathDto = {
    osmId: string;
    timesVisited: number;
};

function normalizeVisitedOsmId(osmId: unknown): string | null {
    if (typeof osmId !== 'string') {
        return null;
    }

    const trimmed = osmId.trim();
    if (trimmed.length === 0) {
        return null;
    }

    return trimmed.startsWith('way:') ? trimmed.slice('way:'.length) : trimmed;
}

function addVisitedPathIdVariants(target: Set<string>, id: string): void {
    target.add(id);

    if (!/^-?\d+$/.test(id)) {
        return;
    }

    const numericId = BigInt(id);

    // Some vector-tile stacks expose uint64 hashes as signed int64 values.
    // Add both representations so frontend matching works regardless of encoding.
    if (numericId >= 0n && numericId <= UINT64_MAX) {
        if (numericId > INT64_MAX) {
            target.add((numericId - UINT64_MOD).toString());
        }
        return;
    }

    if (numericId >= INT64_MIN && numericId < 0n) {
        target.add((numericId + UINT64_MOD).toString());
    }
}

function normalizeTimesVisited(value: number): number {
    if (!Number.isFinite(value)) {
        return 1;
    }

    return Math.max(1, Math.floor(value));
}

function setVisitCountVariants(target: Map<string, number>, id: string, count: number): void {
    const addCount = (key: string) => {
        target.set(key, Math.max(target.get(key) ?? 0, count));
    };

    addCount(id);

    if (!/^-?\d+$/.test(id)) {
        return;
    }

    const numericId = BigInt(id);

    // Mirror signed/unsigned representations so style lookups match tile encoding.
    if (numericId >= 0n && numericId <= UINT64_MAX) {
        if (numericId > INT64_MAX) {
            addCount((numericId - UINT64_MOD).toString());
        }
        return;
    }

    if (numericId >= INT64_MIN && numericId < 0n) {
        addCount((numericId + UINT64_MOD).toString());
    }
}

async function loadVisitedPaths(): Promise<void> {
    if (loaded || loading || !get(activeSession)) return;
    loading = true;
    try {
        const response = await fetch(`${config.apiUrl}visitedPaths`, {
            credentials: 'include',
        });
        if (response.status === 401) {
            activeSession.set(false);
            visitedPathIds.set(new Set());
            return;
        }
        if (!response.ok) return;
        const data = (await response.json()) as VisitedPathDto[];
        const normalized = new Set<string>();
        const visitCounts = new Map<string, number>();
        for (const item of data) {
            const osmId = normalizeVisitedOsmId(item.osmId);
            if (osmId) {
                addVisitedPathIdVariants(normalized, osmId);
                setVisitCountVariants(visitCounts, osmId, normalizeTimesVisited(item.timesVisited));
            }
        }

        visitedPathIds.set(normalized);
        visitedPathVisitCounts.set(visitCounts);
        loaded = true;
    } catch {
        // ignore — trails still render as unvisited
    } finally {
        loading = false;
    }
}

function resetVisitedPaths(): void {
    visitedPathIds.set(new Set());
    visitedPathVisitCounts.set(new Map());
    loaded = false;
    loading = false;
}

// Auto-load when session becomes active
if (browser) {
    activeSession.subscribe((active) => {
        if (active) {
            void loadVisitedPaths();
        } else {
            resetVisitedPaths();
        }
    });
}
