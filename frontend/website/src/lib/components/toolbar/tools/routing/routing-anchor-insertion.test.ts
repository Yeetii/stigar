import { describe, expect, it } from 'vitest';
import { TrackPoint } from 'gpx';
import {
    getClosestSegmentBounds,
    getEnclosingAnchorPointIndices,
} from './routing-anchor-insertion';

describe('routing anchor insertion helpers', () => {
    it('finds the source segment bounds for a point on the route', () => {
        const points = [
            new TrackPoint({ attributes: { lat: 0, lon: 0 } }),
            new TrackPoint({ attributes: { lat: 0, lon: 1 } }),
            new TrackPoint({ attributes: { lat: 0, lon: 2 } }),
            new TrackPoint({ attributes: { lat: 0, lon: 3 } }),
        ];

        expect(getClosestSegmentBounds(points, { lat: 0.01, lon: 1.6 })).toEqual([1, 2]);
    });

    it('keeps a new routing point between the anchors it was created between', () => {
        expect(getEnclosingAnchorPointIndices([0, 4, 9, 15], 5, 6)).toEqual([4, 9]);
    });
});
