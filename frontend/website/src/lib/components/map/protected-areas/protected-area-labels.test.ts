import { describe, expect, it } from 'vitest';

import { buildProtectedAreaLabelData } from './protected-area-labels';

describe('protected-area-labels', () => {
    it('places rectangle labels near the polygon center with a horizontal angle', () => {
        const labels = buildProtectedAreaLabelData(
            featureCollection([
                polygonFeature('Big Basin', [
                    [-122.08, 37.0],
                    [-121.98, 37.0],
                    [-121.98, 37.03],
                    [-122.08, 37.03],
                    [-122.08, 37.0],
                ]),
            ]),
            10
        );

        expect(labels.features).toHaveLength(1);

        const label = labels.features[0];
        const [lng, lat] = label.geometry.coordinates;
        const properties = label.properties as Record<string, number>;

        expect(lng).toBeGreaterThan(-122.06);
        expect(lng).toBeLessThan(-122.0);
        expect(lat).toBeGreaterThan(37.005);
        expect(lat).toBeLessThan(37.025);
        expect(Math.abs(properties.labelAngle)).toBeLessThan(10);
        expect(properties.labelSize).toBeGreaterThan(10);
    });

    it('rotates labels to follow a diagonal polygon major axis', () => {
        const labels = buildProtectedAreaLabelData(
            featureCollection([
                polygonFeature('Diag', [
                    [0, 0],
                    [0.08, 0.04],
                    [0.12, 0.12],
                    [0.04, 0.16],
                    [0, 0],
                ]),
            ]),
            10
        );

        expect(labels.features).toHaveLength(1);

        const properties = labels.features[0].properties as Record<string, number>;
        expect(Math.abs(properties.labelAngle)).toBeGreaterThan(15);
        expect(Math.abs(properties.labelAngle)).toBeLessThan(75);
    });

    it('omits labels when the polygon is too small for the name', () => {
        const labels = buildProtectedAreaLabelData(
            featureCollection([
                polygonFeature('Long Protected Area Name', [
                    [10, 10],
                    [10.002, 10],
                    [10.002, 10.001],
                    [10, 10.001],
                    [10, 10],
                ]),
            ]),
            9
        );

        expect(labels.features).toHaveLength(0);
    });
});

function featureCollection(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
    return {
        type: 'FeatureCollection',
        features,
    };
}

function polygonFeature(name: string, ring: [number, number][]) {
    return {
        type: 'Feature',
        id: name,
        properties: { name },
        geometry: {
            type: 'Polygon',
            coordinates: [ring],
        },
    } satisfies GeoJSON.Feature;
}
