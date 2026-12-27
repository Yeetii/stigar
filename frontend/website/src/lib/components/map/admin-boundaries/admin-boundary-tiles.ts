import { lngLatToTileIndices } from '#lib/components/map/geo.js';
import {
    ADMIN_BOUNDARIES_TILE_ZOOM,
    MAX_ADMIN_BOUNDARY_TILES_PER_VIEWPORT,
} from '#lib/components/map/zoom-constants.js';

export type AdminBoundaryTile = {
    x: number;
    y: number;
};

/**
 * Selects the admin-boundary tiles (at the fixed z6 tile grid) that cover the
 * viewport, nearest to the viewport centre first, capped at
 * `maxTiles`. At low zoom a viewport spans thousands of z6 tiles (4096 for the
 * whole world), so enumeration must stay bounded. When the viewport spans more
 * than `maxTiles` tiles, tiles beyond the cap are dropped, so the caller sees
 * partial coverage for the extreme edges of the viewport.
 */
export function selectAdminBoundaryTiles(
    bounds: [[number, number], [number, number]],
    zoom: number = ADMIN_BOUNDARIES_TILE_ZOOM,
    maxTiles: number = MAX_ADMIN_BOUNDARY_TILES_PER_VIEWPORT
): AdminBoundaryTile[] {
    const [[west, south], [east, north]] = bounds;
    const minimum = lngLatToTileIndices(west, south, zoom);
    const maximum = lngLatToTileIndices(east, north, zoom);

    const xMin = Math.min(minimum.x, maximum.x);
    const xMax = Math.max(minimum.x, maximum.x);
    const yMin = Math.min(minimum.y, maximum.y);
    const yMax = Math.max(minimum.y, maximum.y);
    const centerX = (xMin + xMax) / 2;
    const centerY = (yMin + yMax) / 2;

    const tiles: Array<AdminBoundaryTile & { distanceSq: number }> = [];
    for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
            tiles.push({ x, y, distanceSq: (x - centerX) ** 2 + (y - centerY) ** 2 });
        }
    }
    tiles.sort((a, b) => a.distanceSq - b.distanceSq || a.y - b.y || a.x - b.x);

    const limit = Math.max(0, Math.floor(maxTiles));
    return tiles.slice(0, limit).map(({ x, y }) => ({ x, y }));
}
