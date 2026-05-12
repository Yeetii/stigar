import { describe, expect, it } from 'vitest';

import {
    getHighwayFeaturePathId,
    mergeHighwayFeatures,
    type HighwayFeature,
} from './surface-recalc';

function lineFeature(
    coordinates: GeoJSON.LineString['coordinates'],
    properties: Record<string, unknown>,
    id: string
): HighwayFeature {
    return {
        type: 'Feature',
        id,
        properties,
        geometry: {
            type: 'LineString',
            coordinates,
        },
    };
}

describe('surface-recalc', () => {
    it('keeps clipped chunks for the same way and propagates richer classifications', () => {
        const firstChunk = lineFeature(
            [
                [18, 59],
                [18.001, 59.001],
            ],
            {
                osmId: 'way:123',
                highway: 'path',
                surface: 'missing',
            },
            'way:123'
        );
        const secondChunk = lineFeature(
            [
                [18.001, 59.001],
                [18.002, 59.002],
            ],
            {
                osmId: 'way:123',
                highway: 'path',
                surface: 'gravel',
            },
            'way:123'
        );

        const merged = mergeHighwayFeatures([], {
            type: 'FeatureCollection',
            features: [firstChunk, secondChunk],
        });

        expect(merged).toHaveLength(2);
        expect(merged.map((feature) => getHighwayFeaturePathId(feature))).toEqual(['123', '123']);
        expect(merged.map((feature) => feature.properties?.surface)).toEqual(['gravel', 'gravel']);
        expect(merged.map((feature) => feature.properties?.highway)).toEqual(['path', 'path']);
    });

    it('merges exact duplicate geometry without letting placeholder values win', () => {
        const cachedChunk = lineFeature(
            [
                [18, 59],
                [18.001, 59.001],
            ],
            {
                rawFeatureId: 'way:456',
                highway: 'missing',
                surface: 'missing',
            },
            'way:456'
        );
        const freshChunk = lineFeature(
            [
                [18, 59],
                [18.001, 59.001],
            ],
            {
                rawFeatureId: 'way:456',
                highway: 'track',
                surface: 'compacted',
            },
            'way:456'
        );

        const merged = mergeHighwayFeatures([cachedChunk], {
            type: 'FeatureCollection',
            features: [freshChunk],
        });

        expect(merged).toHaveLength(1);
        expect(merged[0].properties?.highway).toBe('track');
        expect(merged[0].properties?.surface).toBe('compacted');
    });
});
