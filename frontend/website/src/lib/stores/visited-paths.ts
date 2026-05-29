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

let loaded = false;
let loading = false;

const INT64_MIN = -(1n << 63n);
const INT64_MAX = (1n << 63n) - 1n;
const UINT64_MAX = (1n << 64n) - 1n;
const UINT64_MOD = 1n << 64n;

function normalizeVisitedPathId(pathId: unknown): string | null {
    if (typeof pathId === 'bigint') {
        return pathId.toString();
    }

    if (typeof pathId !== 'string') {
        return null;
    }

    const trimmed = pathId.trim();
    if (trimmed.length === 0) {
        return null;
    }

    return trimmed.startsWith('way:') ? trimmed.slice('way:'.length) : trimmed;
}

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
        const data: Array<{ pathId: unknown; osmId?: unknown }> = await response.json();
        const normalized = new Set<string>();
        for (const item of data) {
            const id = normalizeVisitedPathId(item.pathId);
            if (id) {
                addVisitedPathIdVariants(normalized, id);
            }

            const osmId = normalizeVisitedOsmId(item.osmId);
            if (osmId) {
                normalized.add(osmId);
            }
        }

        visitedPathIds.set(normalized);
        loaded = true;
    } catch {
        // ignore — trails still render as unvisited
    } finally {
        loading = false;
    }
}

function resetVisitedPaths(): void {
    visitedPathIds.set(new Set());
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
