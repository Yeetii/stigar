import { describe, expect, it } from 'vitest';
import { computeVisitedHighwaySelectionStats } from './visited-highways-selection';

describe('computeVisitedHighwaySelectionStats', () => {
    const bounds = {
        west: 0,
        south: 0,
        east: 10,
        north: 10,
    };

    it('clips line lengths to the selection bounds and computes visited percentages', () => {
        const stats = computeVisitedHighwaySelectionStats(
            [
                {
                    id: 'way:1',
                    properties: { highway: 'path' },
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [-5, 5],
                            [5, 5],
                            [15, 5],
                        ],
                    },
                },
                {
                    id: 'way:2',
                    properties: { highway: 'track' },
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [2, 2],
                            [8, 2],
                        ],
                    },
                },
            ],
            new Set(['1']),
            bounds
        );

        expect(stats.totalLengthMeters).toBeGreaterThan(1700000);
        expect(stats.visitedLengthMeters).toBeGreaterThan(1100000);
        expect(stats.visitedLengthMeters).toBeLessThan(stats.totalLengthMeters);
        expect(stats.totalTrailLengthMeters).toBeGreaterThan(1100000);
        expect(stats.visitedTrailLengthMeters).toBe(stats.totalTrailLengthMeters);
        expect(stats.visitedTrailPercent).toBe(100);
        expect(stats.totalTrackLengthMeters).toBeGreaterThan(650000);
        expect(stats.visitedTrackLengthMeters).toBe(0);
        expect(stats.visitedTrackPercent).toBe(0);
        expect(stats.visitedPercent).toBeGreaterThan(60);
        expect(stats.visitedPercent).toBeLessThan(70);
    });

    it('deduplicates repeated feature ids while summing clipped fragments', () => {
        const stats = computeVisitedHighwaySelectionStats(
            [
                {
                    id: 'way:3',
                    properties: { highway: 'path' },
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [1, 1],
                            [4, 1],
                        ],
                    },
                },
                {
                    id: 'way:3',
                    properties: { highway: 'path' },
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [4, 1],
                            [9, 1],
                        ],
                    },
                },
                {
                    id: 'way:4',
                    properties: { highway: 'track' },
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [20, 20],
                            [30, 30],
                        ],
                    },
                },
            ],
            new Set(['3']),
            bounds
        );

        expect(stats.totalTrailLengthMeters).toBeGreaterThan(800000);
        expect(stats.visitedTrailLengthMeters).toBe(stats.totalTrailLengthMeters);
        expect(stats.totalTrackLengthMeters).toBe(0);
        expect(stats.totalLengthMeters).toBeGreaterThan(800000);
        expect(stats.visitedLengthMeters).toBe(stats.totalLengthMeters);
        expect(stats.visitedPercent).toBe(100);
        expect(stats.visitedTrailPercent).toBe(100);
    });
});
