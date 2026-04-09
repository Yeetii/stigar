import { describe, expect, it } from 'vitest';
import { processTrailsResponse } from './explored-trails';

// ── helpers ──────────────────────────────────────────────────────────────────

function makeLine(
    coords: GeoJSON.Position[] = [
        [11.5, 48.1],
        [11.502, 48.102],
    ]
): GeoJSON.LineString {
    return { type: 'LineString', coordinates: coords };
}

function makeFeature(overrides: Partial<GeoJSON.Feature> = {}): GeoJSON.Feature {
    return {
        type: 'Feature',
        id: 'way:1',
        geometry: makeLine(),
        properties: {
            osmId: 'way:1',
            highway: 'path',
            name: 'Test trail',
            distanceMeters: 200,
        },
        ...overrides,
    };
}

// ── processTrailsResponse ─────────────────────────────────────────────────────

describe('processTrailsResponse', () => {
    it('returns an empty feature collection for null input', () => {
        const result = processTrailsResponse(null);
        expect(result).toEqual({ type: 'FeatureCollection', features: [] });
    });

    it('returns an empty feature collection for a plain string', () => {
        expect(processTrailsResponse('invalid').features).toHaveLength(0);
    });

    it('returns an empty feature collection for a number', () => {
        expect(processTrailsResponse(42).features).toHaveLength(0);
    });

    it('returns an empty feature collection when type is not FeatureCollection', () => {
        const result = processTrailsResponse({ type: 'Feature', features: [] });
        expect(result.features).toHaveLength(0);
    });

    it('returns an empty feature collection when features is missing', () => {
        const result = processTrailsResponse({ type: 'FeatureCollection' });
        expect(result.features).toHaveLength(0);
    });

    it('accepts a well-formed response with a single LineString feature', () => {
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [makeFeature()],
        });
        expect(result.features).toHaveLength(1);
    });

    it('accepts multiple valid features', () => {
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [
                makeFeature({
                    id: 'way:1',
                    properties: { osmId: 'way:1', highway: 'path', distanceMeters: 200 },
                }),
                makeFeature({
                    id: 'way:2',
                    properties: { osmId: 'way:2', highway: 'track', distanceMeters: 500 },
                }),
            ],
        });
        expect(result.features).toHaveLength(2);
    });

    it('filters out features with non-LineString geometry', () => {
        const pointFeature: GeoJSON.Feature = {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [11.5, 48.1] },
            properties: { osmId: 'way:1', highway: 'path', distanceMeters: 100 },
        };
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [pointFeature, makeFeature()],
        });
        expect(result.features).toHaveLength(1);
        expect(result.features[0].geometry.type).toBe('LineString');
    });

    it('filters out features with a Polygon geometry', () => {
        const polygonFeature: GeoJSON.Feature = {
            type: 'Feature',
            geometry: {
                type: 'Polygon',
                coordinates: [
                    [
                        [11.5, 48.1],
                        [11.502, 48.1],
                        [11.502, 48.102],
                        [11.5, 48.1],
                    ],
                ],
            },
            properties: { osmId: 'way:1', highway: 'path', distanceMeters: 100 },
        };
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [polygonFeature],
        });
        expect(result.features).toHaveLength(0);
    });

    it('filters out features missing osmId', () => {
        const noOsmId = makeFeature({ properties: { highway: 'path', distanceMeters: 100 } });
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [noOsmId, makeFeature()],
        });
        expect(result.features).toHaveLength(1);
    });

    it('filters out features where osmId is not a string', () => {
        const numericOsmId = makeFeature({
            properties: { osmId: 123456, highway: 'path', distanceMeters: 100 },
        });
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [numericOsmId, makeFeature()],
        });
        expect(result.features).toHaveLength(1);
    });

    it('filters out features missing highway', () => {
        const noHighway = makeFeature({ properties: { osmId: 'way:1', distanceMeters: 100 } });
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [noHighway, makeFeature()],
        });
        expect(result.features).toHaveLength(1);
    });

    it('filters out features where highway is not a string', () => {
        const numericHighway = makeFeature({
            properties: { osmId: 'way:1', highway: 42, distanceMeters: 100 },
        });
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [numericHighway, makeFeature()],
        });
        expect(result.features).toHaveLength(1);
    });

    it('filters out features with null properties', () => {
        const nullProps = makeFeature({ properties: null });
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [nullProps, makeFeature()],
        });
        expect(result.features).toHaveLength(1);
    });

    it('filters out null entries in the features array', () => {
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [null, makeFeature()],
        });
        expect(result.features).toHaveLength(1);
    });

    it('preserves the optional name property when present', () => {
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [makeFeature()],
        });
        expect(result.features[0].properties?.name).toBe('Test trail');
    });

    it('accepts features without a name (name is optional)', () => {
        const noName = makeFeature({
            properties: { osmId: 'way:1', highway: 'path', distanceMeters: 150 },
        });
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [noName],
        });
        expect(result.features).toHaveLength(1);
        expect(result.features[0].properties?.name).toBeUndefined();
    });

    it('handles an empty features array', () => {
        const result = processTrailsResponse({ type: 'FeatureCollection', features: [] });
        expect(result.features).toHaveLength(0);
    });

    it('always returns a FeatureCollection type', () => {
        expect(processTrailsResponse(null).type).toBe('FeatureCollection');
        expect(
            processTrailsResponse({ type: 'FeatureCollection', features: [makeFeature()] }).type
        ).toBe('FeatureCollection');
    });

    it('preserves distanceMeters on valid features', () => {
        const result = processTrailsResponse({
            type: 'FeatureCollection',
            features: [
                makeFeature({
                    properties: { osmId: 'way:1', highway: 'track', distanceMeters: 987 },
                }),
            ],
        });
        expect(result.features[0].properties?.distanceMeters).toBe(987);
    });
});
