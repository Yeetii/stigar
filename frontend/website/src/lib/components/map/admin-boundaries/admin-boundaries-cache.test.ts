import { describe, expect, it } from 'vitest';
import {
    ADMIN_BOUNDARIES_CACHE_VERSION,
    EXPECTED_ADMIN_BOUNDARY_METRICS_VERSION,
    isAdminBoundariesCacheStale,
} from './admin-boundaries-cache';

function feature(properties: Record<string, unknown>): GeoJSON.Feature {
    return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [0, 0] },
        properties,
    };
}

function collection(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
    return { type: 'FeatureCollection', features };
}

function tile(
    features: GeoJSON.Feature[],
    cacheVersion: number | 'missing' = ADMIN_BOUNDARIES_CACHE_VERSION
) {
    const base = { time: Date.now(), data: collection(features) };
    return cacheVersion === 'missing' ? base : { ...base, cacheVersion };
}

describe('isAdminBoundariesCacheStale', () => {
    it('treats a legacy cache entry without a cache version as stale', () => {
        // Cached before the cacheVersion stamp existed: could be an empty tile from
        // when the backend returned no countries.
        expect(
            isAdminBoundariesCacheStale(
                tile(
                    [feature({ adminBoundaryMetricsVersion: EXPECTED_ADMIN_BOUNDARY_METRICS_VERSION })],
                    'missing'
                )
            )
        ).toBe(true);
        expect(isAdminBoundariesCacheStale(tile([], 'missing'))).toBe(true);
    });

    it('keeps a tile cached with the current version and metrics version', () => {
        const cached = tile([
            feature({ adminBoundaryMetricsVersion: EXPECTED_ADMIN_BOUNDARY_METRICS_VERSION }),
        ]);

        expect(isAdminBoundariesCacheStale(cached)).toBe(false);
    });

    it('keeps a genuinely empty tile cached once it carries the current version', () => {
        expect(isAdminBoundariesCacheStale(tile([]))).toBe(false);
    });

    it('treats a tile with an outdated metrics version as stale', () => {
        expect(isAdminBoundariesCacheStale(tile([feature({ adminBoundaryMetricsVersion: 2 })]))).toBe(
            true
        );
    });

    it('skips pointer features when reading the metrics version', () => {
        const cached = tile([
            feature({ isPointer: true }),
            feature({ adminBoundaryMetricsVersion: EXPECTED_ADMIN_BOUNDARY_METRICS_VERSION }),
        ]);

        expect(isAdminBoundariesCacheStale(cached)).toBe(false);
    });

    it('keeps pointer-only tiles fresh', () => {
        expect(isAdminBoundariesCacheStale(tile([feature({ isPointer: true })]))).toBe(false);
    });

    it('treats malformed data as stale', () => {
        expect(
            isAdminBoundariesCacheStale({
                time: Date.now(),
                cacheVersion: ADMIN_BOUNDARIES_CACHE_VERSION,
                data: {} as GeoJSON.FeatureCollection,
            })
        ).toBe(true);
    });
});
