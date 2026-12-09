import type { Component } from 'svelte';

import type { OverlayPackageId } from './overlay-quick-switch-config.js';

export type OverlayComponents = Record<string, Component>;
export type OverlayLoader = () => Promise<OverlayComponents>;

/**
 * Caches the resolved module for each overlay package so toggling a package off
 * and on again does not reload or remount a fresh module object. A rejected load
 * is evicted so a later activation can retry (for example after a transient
 * network failure while fetching a lazy chunk).
 */
export function createOverlayLoader<T extends Record<string, OverlayLoader>>(loaders: T) {
    const cache = new Map<keyof T, Promise<OverlayComponents>>();

    return {
        load(key: keyof T): Promise<OverlayComponents> {
            let pending = cache.get(key);
            if (!pending) {
                pending = loaders[key]().catch((error: unknown) => {
                    cache.delete(key);
                    throw error;
                });
                cache.set(key, pending);
            }
            return pending;
        },
    };
}

/**
 * Optional map overlays are code-split: their components are only fetched when
 * the corresponding overlay package is activated in `app/+page.svelte`.
 */
export const overlayLoader = createOverlayLoader({
    statshunters: async () => ({
        StatsHuntersLayer: (await import('./statshunters/StatsHuntersLayer.svelte')).default,
    }),
    trails: async () => ({
        TrailsLayer: (await import('./trails/TrailsLayer.svelte')).default,
    }),
    poi: async () => ({
        OverpassLayerInit: (await import('./layer-control/OverpassLayerInit.svelte')).default,
    }),
    visited: async () => ({
        VisitedCountryRegionFillsLayer: (
            await import('./admin-boundaries/VisitedCountryRegionFillsLayer.svelte')
        ).default,
    }),
    'peaks-parks': async () => ({
        PeaksLayer: (await import('./peaks-layer/PeaksLayer.svelte')).default,
        ProtectedAreasLayer: (await import('./protected-areas/ProtectedAreasLayer.svelte')).default,
        PeaksPanel: (await import('./peaks-layer/PeaksPanel.svelte')).default,
    }),
    races: async () => ({
        RacesLayer: (await import('./races/RacesLayer.svelte')).default,
    }),
    weather: async () => ({
        WeatherStationsLayer: (await import('./weather/WeatherStationsLayer.svelte')).default,
        WebcamsLayer: (await import('./weather/WebcamsLayer.svelte')).default,
        WeatherRadarLayer: (await import('./weather/WeatherRadarLayer.svelte')).default,
    }),
    meshcore: async () => ({
        MeshcoreCoverageLayer: (await import('./meshcore/MeshcoreCoverageLayer.svelte')).default,
    }),
} satisfies Record<OverlayPackageId, OverlayLoader>);
