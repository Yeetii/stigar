import { config } from '$lib/config';
import { writable } from 'svelte/store';

const PROTECTED_AREAS_TILE_ZOOM = 8;
const MIN_FETCH_ZOOM = 5;

const queriedTiles = new Set<string>();
const activeTileRequests = new Map<
    string,
    {
        requestId: number;
        controller: AbortController;
        promise: Promise<void>;
    }
>();
let nextRequestId = 1;

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
    return {
        type: 'FeatureCollection',
        features: [],
    };
}

export const protectedAreasData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());

export function resetProtectedAreas() {
    for (const [key, request] of activeTileRequests) {
        queriedTiles.delete(key);
        request.controller.abort();
    }

    activeTileRequests.clear();
    queriedTiles.clear();
    protectedAreasData.set(emptyFeatureCollection());
}

export function canLoadProtectedAreas(zoom: number) {
    return zoom >= MIN_FETCH_ZOOM;
}

export function loadProtectedAreasForBounds(bounds: [[number, number], [number, number]]) {
    const [[west, south], [east, north]] = bounds;
    const minimum = lngLatToTileIndices(west, south, PROTECTED_AREAS_TILE_ZOOM);
    const maximum = lngLatToTileIndices(east, north, PROTECTED_AREAS_TILE_ZOOM);

    for (const [key, request] of activeTileRequests) {
        queriedTiles.delete(key);
        activeTileRequests.delete(key);
        request.controller.abort();
    }

    for (let x = Math.min(minimum.x, maximum.x) - 1; x <= Math.max(minimum.x, maximum.x) + 1; x++) {
        for (
            let y = Math.min(minimum.y, maximum.y) - 1;
            y <= Math.max(minimum.y, maximum.y) + 1;
            y++
        ) {
            void fetchProtectedAreaTile(x, y);
        }
    }
}

async function fetchProtectedAreaTile(x: number, y: number) {
    const key = `${x},${y}`;
    if (queriedTiles.has(key)) {
        return;
    }

    const existingRequest = activeTileRequests.get(key);
    if (existingRequest) {
        return existingRequest.promise;
    }

    queriedTiles.add(key);
    const controller = new AbortController();
    const requestId = nextRequestId++;
    const request = fetch(
        `${config.apiUrl}protectedAreas/${x}/${y}?zoom=${PROTECTED_AREAS_TILE_ZOOM}`,
        {
            signal: controller.signal,
        }
    )
        .then(async (response) => {
            if (!response.ok) {
                throw new Error(`Failed to fetch protected areas tile ${x},${y}`);
            }

            const payload = (await response.json()) as GeoJSON.FeatureCollection;
            protectedAreasData.update((featureCollection) =>
                mergeFeatureCollections(featureCollection, payload)
            );
        })
        .catch((error) => {
            const activeRequest = activeTileRequests.get(key);
            if (!activeRequest || activeRequest.requestId === requestId) {
                queriedTiles.delete(key);
            }

            if (error instanceof DOMException && error.name === 'AbortError') {
                return;
            }

            throw error;
        })
        .finally(() => {
            const activeRequest = activeTileRequests.get(key);
            if (activeRequest?.requestId === requestId) {
                activeTileRequests.delete(key);
            }
        });

    activeTileRequests.set(key, { requestId, controller, promise: request });
    return request;
}

function mergeFeatureCollections(
    existing: GeoJSON.FeatureCollection,
    incoming: GeoJSON.FeatureCollection
) {
    const mergedFeatures = [...existing.features];
    const existingIds = new Set(existing.features.map((feature) => String(feature.id)));

    for (const feature of incoming.features) {
        const featureId = String(feature.id);
        if (existingIds.has(featureId)) {
            continue;
        }

        existingIds.add(featureId);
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
