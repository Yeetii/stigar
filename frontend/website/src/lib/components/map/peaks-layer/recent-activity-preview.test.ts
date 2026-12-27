import { describe, expect, it } from 'vitest';

import {
    computeSharedBounds,
    projectGeometryToSvgPoints,
    type SharedBounds,
} from './recent-activities';

describe('computeSharedBounds', () => {
    it('covers the route and every highway geometry together', () => {
        const route: [number, number][] = [
            [60.0, 10.0],
            [60.1, 10.0],
        ];
        const highway: [number, number][] = [
            [61.0, 11.0],
            [61.1, 11.0],
        ];

        const bounds = computeSharedBounds([route, highway]);

        expect(bounds).toEqual({
            minLat: 60.0,
            maxLat: 61.1,
            minLng: 10.0,
            maxLng: 11.0,
        });
    });

    it('returns null when no geometry has any coordinates', () => {
        expect(computeSharedBounds([])).toBeNull();
        expect(computeSharedBounds([[]])).toBeNull();
        expect(computeSharedBounds([[], []])).toBeNull();
    });

    it('handles a single geometry like its own bounds', () => {
        const route: [number, number][] = [
            [60.0, 10.0],
            [60.5, 10.5],
        ];

        expect(computeSharedBounds([route])).toEqual({
            minLat: 60.0,
            maxLat: 60.5,
            minLng: 10.0,
            maxLng: 10.5,
        });
    });
});

describe('projectGeometryToSvgPoints', () => {
    const WIDTH = 140;
    const HEIGHT = 110;
    const PADDING = 6;

    it('projects route and highway geometries into ONE shared viewBox, nothing clipped', () => {
        // Route far west/south, highway far east/north: with per-geometry bounds
        // each would fill the canvas alone; with shared bounds both must fit.
        const route: [number, number][] = [
            [60.0, 10.0],
            [60.01, 10.0],
        ];
        const highway: [number, number][] = [
            [61.0, 11.0],
            [61.01, 11.0],
        ];

        const bounds = computeSharedBounds([route, highway]);
        expect(bounds).not.toBeNull();

        const routePoints = parsePoints(
            projectGeometryToSvgPoints(route, bounds as SharedBounds, WIDTH, HEIGHT, PADDING)
        );
        const highwayPoints = parsePoints(
            projectGeometryToSvgPoints(highway, bounds as SharedBounds, WIDTH, HEIGHT, PADDING)
        );

        for (const [x, y] of [...routePoints, ...highwayPoints]) {
            expect(x).toBeGreaterThanOrEqual(PADDING);
            expect(x).toBeLessThanOrEqual(WIDTH - PADDING);
            expect(y).toBeGreaterThanOrEqual(PADDING);
            expect(y).toBeLessThanOrEqual(HEIGHT - PADDING);
        }

        // The route sits at the bottom-left, the highway at the top-right.
        expect(routePoints[0]?.[0]).toBeLessThan(highwayPoints[0]?.[0] as number);
        expect(routePoints[0]?.[1]).toBeGreaterThan(highwayPoints[0]?.[1] as number);
    });

    it('returns an empty string for empty coordinates', () => {
        const bounds: SharedBounds = { minLat: 0, maxLat: 1, minLng: 0, maxLng: 1 };
        expect(projectGeometryToSvgPoints([], bounds, WIDTH, HEIGHT, PADDING)).toBe('');
    });

    it('keeps a point geometry inside the padding on a degenerate range', () => {
        const single: [number, number][] = [[60.0, 10.0]];
        const bounds = computeSharedBounds([single]) as SharedBounds;

        const [x, y] = parsePoints(
            projectGeometryToSvgPoints(single, bounds, WIDTH, HEIGHT, PADDING)
        )[0] as [number, number];

        expect(x).toBeGreaterThanOrEqual(PADDING);
        expect(x).toBeLessThanOrEqual(WIDTH - PADDING);
        expect(y).toBeGreaterThanOrEqual(PADDING);
        expect(y).toBeLessThanOrEqual(HEIGHT - PADDING);
    });
});

function parsePoints(points: string): [number, number][] {
    if (points.length === 0) {
        return [];
    }
    return points.split(' ').map((pair) => {
        const [x, y] = pair.split(',').map(Number);
        return [x, y];
    });
}
