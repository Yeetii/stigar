/**
 * Explored Trails — tracks which OSM highway ways the authenticated user has traversed.
 *
 * API contract
 * ============
 * GET /api/visitedPaths
 *   Authorization: session cookie (credentials: 'include')
 *
 *   200 OK — GeoJSON FeatureCollection of LineString features
 *   {
 *     "type": "FeatureCollection",
 *     "features": [
 *       {
 *         "type": "Feature",
 *         "id": "way:123456",
 *         "geometry": {
 *           "type": "LineString",
 *           "coordinates": [[lon, lat], ...]
 *         },
 *         "properties": {
 *           "osmId": "way:123456",       // OSM way reference, e.g. "way:123456"
 *           "highway": "path",           // OSM highway tag value
 *           "name": "Forest trail",      // optional — OSM name tag when present
 *           "distanceMeters": 350        // length of this way segment in metres
 *         }
 *       },
 *       ...
 *     ]
 *   }
 *
 *   401 Unauthorized — session expired or not logged in
 *   500 Internal Server Error — backend error
 */

import { config } from '#lib/config.js';
import { apiFetch } from '#lib/logic/session-auth.js';
import { activeSession } from '#lib/stores/session-store.js';
import { get, writable } from 'svelte/store';

export type ExploredTrailProperties = {
    osmId: string;
    highway: string;
    name?: string;
    distanceMeters: number;
};

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
    return { type: 'FeatureCollection', features: [] };
}

/**
 * Validates and normalises a raw API response into a GeoJSON FeatureCollection
 * of LineString features with the expected explored-trail properties.
 *
 * Invalid or incomplete features are silently dropped so a single bad feature
 * cannot break the whole layer.
 */
export function processTrailsResponse(data: unknown): GeoJSON.FeatureCollection {
    if (
        typeof data !== 'object' ||
        data === null ||
        (data as Record<string, unknown>).type !== 'FeatureCollection' ||
        !Array.isArray((data as Record<string, unknown>).features)
    ) {
        return emptyFeatureCollection();
    }

    const raw = data as GeoJSON.FeatureCollection;
    const valid: GeoJSON.Feature[] = raw.features.filter((f) => {
        if (!f || typeof f !== 'object') return false;
        if (f.type !== 'Feature') return false;
        if (!f.geometry || f.geometry.type !== 'LineString') return false;
        const p = f.properties;
        if (!p || typeof p.osmId !== 'string' || typeof p.highway !== 'string') return false;
        return true;
    });

    return { type: 'FeatureCollection', features: valid };
}

export const exploredTrailsData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());
export const exploredTrailsLoading = writable(false);
export const exploredTrailsError = writable<string | null>(null);

let loaded = false;

export function resetExploredTrails() {
    exploredTrailsData.set(emptyFeatureCollection());
    exploredTrailsLoading.set(false);
    exploredTrailsError.set(null);
    loaded = false;
}

export async function loadExploredTrails() {
    if (!get(activeSession)) {
        resetExploredTrails();
        return;
    }

    if (loaded) {
        return;
    }

    exploredTrailsLoading.set(true);
    exploredTrailsError.set(null);

    try {
        const response = await apiFetch(`${config.apiUrl}visitedPaths`);

        if (response.status === 401) {
            activeSession.set(false);
            resetExploredTrails();
            return;
        }

        if (!response.ok) {
            throw new Error(`Failed to fetch explored trails: ${response.status}`);
        }

        const rawData = await response.json();
        exploredTrailsData.set(processTrailsResponse(rawData));
        loaded = true;
    } catch (error) {
        exploredTrailsError.set(
            error instanceof Error ? error.message : 'Failed to load explored trails.'
        );
        exploredTrailsData.set(emptyFeatureCollection());
    } finally {
        exploredTrailsLoading.set(false);
    }
}

activeSession.subscribe((active) => {
    if (!active) {
        resetExploredTrails();
    }
});
