import { describe, expect, it } from 'vitest';

import { findClosestHoveredElevationPoint } from './hover-highlight';

describe('findClosestHoveredElevationPoint', () => {
    it('returns null when there is no hovered point or no profile points', () => {
        expect(findClosestHoveredElevationPoint([], null)).toBeNull();
        expect(
            findClosestHoveredElevationPoint(
                [
                    {
                        x: 0,
                        y: 100,
                        coordinates: { lat: 45, lon: 7 },
                    },
                ],
                null
            )
        ).toBeNull();
    });

    it('returns the nearest profile point for a hovered map position', () => {
        const points = [
            {
                x: 0,
                y: 100,
                coordinates: { lat: 45.0001, lon: 7.0001 },
            },
            {
                x: 2,
                y: 150,
                coordinates: { lat: 45.002, lon: 7.002 },
            },
            {
                x: 4,
                y: 120,
                coordinates: { lat: 45.01, lon: 7.01 },
            },
        ];

        expect(
            findClosestHoveredElevationPoint(points, {
                lat: 45.0021,
                lon: 7.0021,
            })
        ).toEqual(points[1]);
    });
});
