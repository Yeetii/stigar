import { describe, expect, it, vi } from 'vitest';
import { TrackPoint, TrackSegment } from 'gpx';
import { updateAnchorPoints } from './simplify';

vi.mock('gpx', async (importOriginal) => {
    const actual = await importOriginal<typeof import('gpx')>();
    return {
        ...actual,
        ramerDouglasPeucker: () => [
            { point: actual.TrackPoint.prototype ? undefined : undefined },
            {
                point: new actual.TrackPoint({ attributes: { lat: 1, lon: 1 } }),
                distance: 10,
            },
        ],
    };
});

describe('updateAnchorPoints', () => {
    it('ignores malformed simplified anchor entries', async () => {
        const { GPXFile, Track } = await import('gpx');
        const file = new GPXFile();
        const track = new Track();
        const segment = new TrackSegment();
        segment.replaceTrackPoints(0, 0, [
            new TrackPoint({ attributes: { lat: 0, lon: 0 } }),
            new TrackPoint({ attributes: { lat: 1, lon: 1 } }),
        ]);
        track.replaceTrackSegments(0, 0, [segment]);
        file.replaceTracks(0, 0, [track]);

        expect(() => updateAnchorPoints(file)).not.toThrow();
    });
});
