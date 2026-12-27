/**
 * Cache freshness rules for cached admin-boundary tiles (IndexedDB).
 *
 * Tiles loaded while the API had no country data were cached as empty
 * FeatureCollections and then served from cache for the whole 30-day TTL.
 * A cache version stamp makes those legacy entries stale exactly once: they are
 * re-fetched and re-cached with the current version, so genuinely empty tiles
 * (e.g. open ocean) stay cached afterwards.
 */
export const ADMIN_BOUNDARIES_CACHE_VERSION = 2;

/** Must match the current API adminBoundaryMetricsVersion. Bump when the API does. */
export const EXPECTED_ADMIN_BOUNDARY_METRICS_VERSION = 0;

export type CachedAdminBoundaryTile = {
    time: number;
    cacheVersion?: number;
    data: GeoJSON.FeatureCollection;
};

/**
 * Returns true when a cached tile must be re-fetched instead of served from cache.
 * Entries without the current cache version are stale, as are tiles whose first
 * non-pointer feature has a different metrics version.
 */
export function isAdminBoundariesCacheStale(tile: CachedAdminBoundaryTile): boolean {
    if (tile.cacheVersion !== ADMIN_BOUNDARIES_CACHE_VERSION) {
        return true;
    }

    const fc = tile.data;
    if (!fc || !Array.isArray(fc.features)) {
        return true;
    }

    for (const f of fc.features) {
        const props = f.properties as Record<string, unknown> | null;
        if (props?.isPointer) continue;
        return props?.adminBoundaryMetricsVersion !== EXPECTED_ADMIN_BOUNDARY_METRICS_VERSION;
    }

    // Tile has only pointers — not stale on its own (pointers point at the real tile).
    return false;
}
