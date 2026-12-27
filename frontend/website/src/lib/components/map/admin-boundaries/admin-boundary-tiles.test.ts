import { describe, expect, it } from 'vitest';
import { lngLatToTileIndices } from '#lib/components/map/geo.js';
import {
    COMPOSITE_BASEMAP_MIN_ZOOM,
    COUNTRY_MIN_FETCH_ZOOM,
    WORLD_MAX_ZOOM,
} from '#lib/components/map/zoom-constants.js';
import { selectAdminBoundaryTiles } from './admin-boundary-tiles';

describe('selectAdminBoundaryTiles', () => {
    it('fetches country boundaries at every zoom where they are consumed', () => {
        // Country boundaries are only fetched from COUNTRY_MIN_FETCH_ZOOM up (the
        // visited country fill renders there and the world stats derive their
        // totals from the loaded countries). The fetch floor must cover that
        // zoom and the country-based basemap auto-switching zoom, while staying
        // above 0 so the initial world view fetches no boundary tiles.
        expect(COUNTRY_MIN_FETCH_ZOOM).toBeGreaterThanOrEqual(WORLD_MAX_ZOOM);
        expect(COUNTRY_MIN_FETCH_ZOOM).toBeLessThanOrEqual(COMPOSITE_BASEMAP_MIN_ZOOM);
        expect(COUNTRY_MIN_FETCH_ZOOM).toBeGreaterThan(0);
    });

    it('returns only the bounded set of tiles for a world viewport', () => {
        const tiles = selectAdminBoundaryTiles(
            [
                [-180, -85],
                [180, 85],
            ],
            6
        );

        expect(tiles).toHaveLength(128);
        expect(new Set(tiles.map((tile) => `${tile.x},${tile.y}`)).size).toBe(128);
    });

    it('keeps the tiles closest to the viewport centre first', () => {
        const tiles = selectAdminBoundaryTiles(
            [
                [-180, -85],
                [180, 85],
            ],
            6,
            4
        );
        const centerTile = lngLatToTileIndices(0, 0, 6);

        expect(tiles).toHaveLength(4);
        expect(tiles).toContainEqual(centerTile);
    });

    it('returns every viewport tile when the viewport is smaller than the cap', () => {
        const tiles = selectAdminBoundaryTiles(
            [
                [0, 0],
                [5.6, -2.8],
            ],
            6,
            16
        );

        expect(tiles).toHaveLength(1);
        expect(tiles[0]).toEqual(lngLatToTileIndices(0, 0, 6));
    });

    it('caps a large low-zoom viewport around the centre instead of enumerating the world', () => {
        const tiles = selectAdminBoundaryTiles(
            [
                [-120, -60],
                [120, 80],
            ],
            6,
            16
        );

        expect(tiles).toHaveLength(16);
        const selected = new Set(tiles.map((tile) => `${tile.x},${tile.y}`));
        const { x: xMin, y: yMin } = lngLatToTileIndices(-120, 80, 6);
        const { x: xMax, y: yMax } = lngLatToTileIndices(120, -60, 6);
        const centerX = (xMin + xMax) / 2;
        const centerY = (yMin + yMax) / 2;
        const distance = (tile: { x: number; y: number }) =>
            (tile.x - centerX) ** 2 + (tile.y - centerY) ** 2;
        const selectedMax = Math.max(...tiles.map(distance));

        for (let x = xMin; x <= xMax; x++) {
            for (let y = yMin; y <= yMax; y++) {
                if (selected.has(`${x},${y}`)) continue;
                // Every excluded tile is at least as far as every selected tile.
                expect(distance({ x, y })).toBeGreaterThanOrEqual(selectedMax);
            }
        }
    });
});
