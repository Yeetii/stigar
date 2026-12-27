import { describe, expect, it } from 'vitest';

import { buildPathGrid, nearestPathId, nearestPathMatch } from './path-grid';

describe('path-grid', () => {
    it('matches nearby points against MultiLineString highway features', () => {
        const feature: GeoJSON.Feature<GeoJSON.MultiLineString> = {
            type: 'Feature',
            id: 'tile-feature-id',
            properties: {
                rawFeatureId: 'way:123',
                osmId: 'way:123',
            },
            geometry: {
                type: 'MultiLineString',
                coordinates: [
                    [
                        [18, 59],
                        [18.001, 59.001],
                    ],
                    [
                        [18.01, 59.01],
                        [18.011, 59.011],
                    ],
                ],
            },
        };

        const grid = buildPathGrid([feature]);

        expect(nearestPathId(18.0005, 59.0005, grid)).toBe('123');
        expect(nearestPathId(18.0105, 59.0105, grid)).toBe('123');
    });

    it('returns null when no nearby highway segment exists', () => {
        const feature: GeoJSON.Feature<GeoJSON.LineString> = {
            type: 'Feature',
            properties: {
                osmId: 'way:456',
            },
            geometry: {
                type: 'LineString',
                coordinates: [
                    [18, 59],
                    [18.001, 59.001],
                ],
            },
        };

        const grid = buildPathGrid([feature]);

        expect(nearestPathId(18.2, 59.2, grid)).toBeNull();
        expect(nearestPathMatch(18.2, 59.2, grid)).toEqual({
            id: null,
            feature: null,
            distanceMeters: null,
            nearestId: null,
            nearestFeature: null,
            nearestDistanceMeters: null,
        });
    });

    it('supports a looser distance threshold when explicitly requested', () => {
        const feature: GeoJSON.Feature<GeoJSON.LineString> = {
            type: 'Feature',
            properties: {
                osmId: 'way:654',
            },
            geometry: {
                type: 'LineString',
                coordinates: [
                    [18, 59],
                    [18.001, 59],
                ],
            },
        };

        const grid = buildPathGrid([feature]);
        const pointLon = 18.0005;
        const pointLat = 59.00055;

        expect(nearestPathId(pointLon, pointLat, grid)).toBeNull();
        expect(
            nearestPathId(pointLon, pointLat, grid, {
                maxDistanceMeters: 80,
            })
        ).toBe('654');
    });

    it('matches long highway segments even when only their endpoints fall in distant grid cells', () => {
        const feature: GeoJSON.Feature<GeoJSON.LineString> = {
            type: 'Feature',
            properties: {
                osmId: 'way:987',
            },
            geometry: {
                type: 'LineString',
                coordinates: [
                    [18, 59],
                    [18.04, 59],
                ],
            },
        };

        const grid = buildPathGrid([feature]);

        expect(nearestPathId(18.02, 59.0001, grid)).toBe('987');
    });

    it('uses explicit pathId properties for matching', () => {
        const feature: GeoJSON.Feature<GeoJSON.LineString> = {
            type: 'Feature',
            id: 789,
            properties: {
                pathId: '789',
            },
            geometry: {
                type: 'LineString',
                coordinates: [
                    [18, 59],
                    [18.001, 59.001],
                ],
            },
        };

        const grid = buildPathGrid([feature]);
        expect(nearestPathId(18.0005, 59.0005, grid)).toBe('789');
    });

    it('returns the closest sampled match distance for sparse segments', () => {
        const feature: GeoJSON.Feature<GeoJSON.LineString> = {
            type: 'Feature',
            properties: {
                osmId: 'way:321',
            },
            geometry: {
                type: 'LineString',
                coordinates: [
                    [18, 59],
                    [18.001, 59],
                ],
            },
        };

        const grid = buildPathGrid([feature]);
        const match = nearestPathMatch(18.0005, 59.00018, grid, {
            maxDistanceMeters: 80,
        });

        expect(match.id).toBe('321');
        expect(match.feature).toBe(feature);
        expect(match.distanceMeters).not.toBeNull();
        expect(match.distanceMeters).toBeLessThan(25);
    });
});
