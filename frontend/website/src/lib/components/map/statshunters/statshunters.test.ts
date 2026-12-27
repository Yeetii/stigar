import { describe, expect, it } from 'vitest';

import { getStatsHuntersTileHighlightData, getStatsHuntersTileInsight } from './statshunters';

function toTileKeySet(tiles: Array<[number, number]>) {
    return new Set(tiles.map(([x, y]) => `${x},${y}`));
}

describe('getStatsHuntersTileInsight', () => {
    it('counts only fully enclosed tiles in a cluster', () => {
        const visitedTileKeys = toTileKeySet([
            [10, 10],
            [11, 10],
            [12, 10],
            [13, 10],
            [10, 11],
            [11, 11],
            [12, 11],
            [13, 11],
            [10, 12],
            [11, 12],
            [12, 12],
            [13, 12],
            [10, 13],
            [11, 13],
            [12, 13],
            [13, 13],
        ]);

        expect(getStatsHuntersTileInsight({ x: 11, y: 11 }, visitedTileKeys)).toEqual({
            clusterSize: 4,
            connectedTileCount: 16,
            maxSquareSize: 4,
            maxSquareTileCount: 16,
        });
    });

    it('falls back to cluster size 1 for non-enclosed visited tiles', () => {
        const visitedTileKeys = toTileKeySet([
            [10, 10],
            [11, 10],
            [12, 10],
            [10, 11],
            [11, 11],
            [12, 11],
            [10, 12],
            [11, 12],
            [12, 12],
        ]);

        expect(getStatsHuntersTileInsight({ x: 10, y: 10 }, visitedTileKeys)).toEqual({
            clusterSize: 1,
            connectedTileCount: 9,
            maxSquareSize: 3,
            maxSquareTileCount: 9,
        });
    });

    it('falls back to size 1 for isolated tiles', () => {
        const visitedTileKeys = toTileKeySet([
            [3, 4],
            [9, 9],
        ]);

        expect(getStatsHuntersTileInsight({ x: 3, y: 4 }, visitedTileKeys)).toEqual({
            clusterSize: 1,
            connectedTileCount: 1,
            maxSquareSize: 1,
            maxSquareTileCount: 1,
        });
    });

    it('counts diagonal connections separately from cluster size', () => {
        const visitedTileKeys = toTileKeySet([
            [5, 5],
            [6, 6],
            [7, 7],
        ]);

        expect(getStatsHuntersTileInsight({ x: 5, y: 5 }, visitedTileKeys)).toEqual({
            clusterSize: 1,
            connectedTileCount: 3,
            maxSquareSize: 1,
            maxSquareTileCount: 1,
        });
    });

    it('returns null for non-visited tiles', () => {
        const visitedTileKeys = toTileKeySet([
            [1, 1],
            [1, 2],
        ]);

        expect(getStatsHuntersTileInsight({ x: 2, y: 2 }, visitedTileKeys)).toBeNull();
    });

    it('builds highlight features for the clicked tile square and cluster', () => {
        const visitedTileKeys = toTileKeySet([
            [10, 10],
            [11, 10],
            [12, 10],
            [13, 10],
            [10, 11],
            [11, 11],
            [12, 11],
            [13, 11],
            [10, 12],
            [11, 12],
            [12, 12],
            [13, 12],
            [10, 13],
            [11, 13],
            [12, 13],
            [13, 13],
        ]);

        expect(getStatsHuntersTileHighlightData({ x: 11, y: 11 }, visitedTileKeys)).toEqual({
            type: 'FeatureCollection',
            features: [
                expect.objectContaining({
                    properties: expect.objectContaining({
                        kind: 'active-square',
                        tileCount: 16,
                    }),
                }),
                expect.objectContaining({
                    properties: expect.objectContaining({
                        kind: 'active-square-border',
                    }),
                }),
            ],
        });
    });
});
