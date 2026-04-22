import { writable } from 'svelte/store';
import type maplibregl from 'maplibre-gl';

// Holds the current visible map bounds as a [sw, ne] array: [[lng, lat], [lng, lat]]
export const visibleMapBounds = writable<[[number, number], [number, number]] | null>(null);

export function updateVisibleMapBounds(bounds: maplibregl.LngLatBounds) {
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    visibleMapBounds.set([
        [sw.lng, sw.lat],
        [ne.lng, ne.lat],
    ]);
}
