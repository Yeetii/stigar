// Centralised zoom-level constants used across map layers.

// Admin boundaries
export const ADMIN_BOUNDARIES_TILE_ZOOM = 6;
// Country boundaries feed country-level stats/fills and country-based basemap
// auto-switching. They are consumed from WORLD_MAX_ZOOM = 4 up (the visited
// country fill and the country-derived world stats totals start there, and
// auto-switching reads them from COMPOSITE_BASEMAP_MIN_ZOOM up). Below this
// zoom the map is in its world view and a viewport spans thousands of z6
// tiles; the per-viewport tile cap keeps the fetch bounded from here on.
export const COUNTRY_MIN_FETCH_ZOOM = 4;
export const REGION_MIN_FETCH_ZOOM = 6;
export const REGION_SWITCH_ZOOM = 6;
export const WORLD_MAX_ZOOM = 4;
// Upper bound on z6 boundary tiles scheduled per viewport refresh. Covers wide
// viewports at the lowest fetching zoom with headroom.
export const MAX_ADMIN_BOUNDARY_TILES_PER_VIEWPORT = 128;

// Basemap
export const COMPOSITE_BASEMAP_MIN_ZOOM = 5;

// Peaks
export const PEAKS_TILE_ZOOM = 11;
export const PEAKS_MIN_FETCH_ZOOM = 6.5;

// Highways / trails
export const HIGHWAYS_TILE_ZOOM = 12;
export const HIGHWAYS_MAX_ZOOM = 16;
export const HIGHWAYS_RENDER_MIN_ZOOM = 7;
// Public force refresh accepts zooms 14+ so each request tile maps to one z12 shard.
export const HIGHWAYS_REFRESH_MIN_ZOOM = 14;

// Protected areas
export const PROTECTED_AREAS_TILE_ZOOM = 8;
export const PROTECTED_AREAS_MIN_FETCH_ZOOM = 7;
export const PROTECTED_AREAS_UNVISITED_MIN_ZOOM = 7;

// Statshunters
export const STATSHUNTERS_TILE_ZOOM = 14;
