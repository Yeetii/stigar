/**
 * Compatibility re-exports. Visited path data is now loaded tile-by-tile
 * instead of from a single bulk endpoint. See visited-tiles.ts.
 */
export {
    visitedTileCounts as visitedPathVisitCounts,
    visitedTileIds as visitedPathIds,
} from '#lib/components/map/highways-overlay/visited-tiles.js';
