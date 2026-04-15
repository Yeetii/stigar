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
        const data: Array<{ pathId: string }> = await response.json();
        visitedPathIds.set(new Set(data.map((d) => d.pathId)));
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
