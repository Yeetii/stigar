import { TrackPoint } from 'gpx';
import { describe, expect, it } from 'vitest';
import {
    createAutoRouteCandidate,
    createAutoRouteCandidateFromHighways,
    destinationPoint,
    getAutoRouteHighwayWeight,
    getRouteDistanceKilometers,
    getRouteShapeMetrics,
    scoreAutoRouteCandidate,
} from './auto-route';

describe('auto route helpers', () => {
    function makeHighwayFeature(
        id: string,
        highway: string,
        coordinates: GeoJSON.Position[],
        surface?: string,
        snowmobile?: string
    ): GeoJSON.Feature<GeoJSON.LineString> {
        return {
            type: 'Feature',
            id,
            geometry: {
                type: 'LineString',
                coordinates,
            },
            properties: {
                pathId: id,
                highway,
                surface,
                snowmobile,
            },
        };
    }

    it('creates loop candidates with separated waypoints', () => {
        const start = { lat: 47.6, lon: -122.3 };
        const values = [0, 0.9, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
        const candidate = createAutoRouteCandidate(start, 20, 1, () => values.shift() ?? 0.5);

        expect(candidate.waypoints).toHaveLength(5);
        expect(candidate.waypoints[0]).toEqual(start);
        expect(candidate.waypoints[4]).toEqual(start);
        expect(candidate.bearingSpread).toBeGreaterThanOrEqual(55);
        expect(candidate.areaMetersSquared).toBeGreaterThan(0);
    });

    it('moves destination points roughly the requested distance', () => {
        const start = { lat: 47.6, lon: -122.3 };
        const destination = destinationPoint(start, 90, 5000);
        const points = [start, destination].map(
            (point) => new TrackPoint({ attributes: { lat: point.lat, lon: point.lon } })
        );

        expect(getRouteDistanceKilometers(points)).toBeGreaterThan(4.9);
        expect(getRouteDistanceKilometers(points)).toBeLessThan(5.1);
    });

    it('rejects routes far outside the target distance band', () => {
        const start = { lat: 47.6, lon: -122.3 };
        const candidate = createAutoRouteCandidate(start, 20, 1, () => 0.5);

        expect(scoreAutoRouteCandidate(5, 20, candidate)).toBe(Infinity);
        expect(scoreAutoRouteCandidate(60, 20, candidate)).toBe(Infinity);
    });

    it('scores broad loops better than out-and-back routes', () => {
        const start = { lat: 47.6, lon: -122.3 };
        const candidate = createAutoRouteCandidate(start, 10, 1, () => 0.5);
        const loopPoints = [
            start,
            destinationPoint(start, 0, 1000),
            destinationPoint(start, 90, 1000),
            destinationPoint(start, 180, 1000),
            start,
        ].map((point) => new TrackPoint({ attributes: point }));
        const outAndBackPoints = [
            start,
            destinationPoint(start, 0, 1000),
            destinationPoint(start, 0, 2000),
            destinationPoint(start, 0, 1000),
            start,
        ].map((point) => new TrackPoint({ attributes: point }));

        const loopScore = scoreAutoRouteCandidate(
            10,
            10,
            candidate,
            getRouteShapeMetrics(loopPoints, start)
        );
        const outAndBackScore = scoreAutoRouteCandidate(
            10,
            10,
            candidate,
            getRouteShapeMetrics(outAndBackPoints, start)
        );

        expect(loopScore).toBeLessThan(outAndBackScore);
    });

    it('builds candidates from highway points', () => {
        const start = { lat: 47.6, lon: -122.3 };
        const north = destinationPoint(start, 0, 1000);
        const east = destinationPoint(start, 90, 1000);
        const south = destinationPoint(start, 180, 1000);
        const features = [
            makeHighwayFeature('trail-1', 'path', [
                [north.lon - 0.001, north.lat],
                [north.lon, north.lat],
                [north.lon + 0.001, north.lat],
            ]),
            makeHighwayFeature('trail-3', 'path', [
                [east.lon - 0.001, east.lat],
                [east.lon, east.lat],
                [east.lon + 0.001, east.lat],
            ]),
            makeHighwayFeature('trail-5', 'path', [
                [south.lon - 0.001, south.lat],
                [south.lon, south.lat],
                [south.lon + 0.001, south.lat],
            ]),
        ];

        const candidate = createAutoRouteCandidateFromHighways(
            start,
            10,
            features,
            'hike',
            1,
            () => 0.2
        );

        expect(candidate?.source).toBe('intersections');
        expect(candidate?.waypoints).toHaveLength(5);
        expect(candidate?.waypoints[0]).toEqual(start);
        expect(candidate?.waypoints[4]).toEqual(start);
    });

    it('prefers smaller roads over paths for foot routing', () => {
        expect(getAutoRouteHighwayWeight('foot', 'residential')).toBeGreaterThan(
            getAutoRouteHighwayWeight('foot', 'path')
        );
        expect(getAutoRouteHighwayWeight('foot', 'service')).toBeGreaterThan(
            getAutoRouteHighwayWeight('foot', 'track')
        );
        expect(getAutoRouteHighwayWeight('hike', 'path')).toBeGreaterThan(
            getAutoRouteHighwayWeight('hike', 'residential')
        );
        expect(getAutoRouteHighwayWeight('winter_running', 'residential')).toBeGreaterThan(
            getAutoRouteHighwayWeight('winter_running', 'path')
        );
    });
});
