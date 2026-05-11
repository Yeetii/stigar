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
        expect(nearestPathMatch(18.2, 59.2, grid)).toEqual({ id: null, feature: null });
    });

    it('normalizes numeric feature IDs to strings', () => {
        const feature: GeoJSON.Feature<GeoJSON.LineString> = {
            type: 'Feature',
            id: 789,
            properties: {},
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
});
