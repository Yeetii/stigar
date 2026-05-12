import { describe, expect, it } from 'vitest';

import {
    buildRaceProfileSourceFromFeature,
    getPreferredRacePopupItemIndex,
    resolveRaceProfileSource,
} from './race-profile-resolution';
import type { RaceProfileSource } from './races-store';

describe('race-profile-resolution', () => {
    it('skips popup items that cannot resolve to a profile source', () => {
        const popupItems: Array<{ item: RaceProfileSource }> = [
            {
                item: {
                    featureId: 'race-missing',
                    name: 'Other Race',
                    date: '2026-07-01',
                    distance: '20 km',
                    geometryType: 'Point',
                },
            },
            {
                item: {
                    featureId: 'race-1',
                    name: 'Race',
                    date: '2026-06-01',
                    distance: '42 km',
                    geometryType: 'LineString',
                    linestring: [
                        [18.1, 59.1, 120],
                        [18.2, 59.2, 180],
                    ],
                },
            },
        ];

        expect(getPreferredRacePopupItemIndex(popupItems, [])).toBe(1);
    });

    it('resolves a point popup item from cached route data', () => {
        const activeRace: RaceProfileSource = {
            featureId: 'race-1',
            name: 'Race',
            date: '2026-06-01',
            distance: '42 km',
            geometryType: 'Point',
        };
        const cachedFeatures: GeoJSON.Feature[] = [
            {
                type: 'Feature',
                id: 'race-1',
                properties: {
                    featureId: 'race-1',
                    name: 'Race',
                    date: '2026-06-01',
                    distance: '42 km',
                },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [18.1, 59.1, 120],
                        [18.2, 59.2, 180],
                    ],
                },
            },
        ];

        const resolvedRace = resolveRaceProfileSource(activeRace, [activeRace], cachedFeatures);

        expect(resolvedRace).toMatchObject({
            featureId: 'race-1',
            geometryType: 'LineString',
        });
        expect(resolvedRace?.linestring).toHaveLength(2);
    });

    it('normalizes nullable feature strings while building cached profile sources', () => {
        const feature: GeoJSON.Feature = {
            type: 'Feature',
            id: 'race-1',
            properties: {
                featureId: 'race-1',
                name: '  ',
                gpx: null,
                distance: ' 42 km ',
                date: null,
            },
            geometry: {
                type: 'Point',
                coordinates: [18.1, 59.1],
            },
        };

        expect(buildRaceProfileSourceFromFeature(feature)).toEqual({
            featureId: 'race-1',
            name: undefined,
            gpx: undefined,
            distance: '42 km',
            date: undefined,
            geometryType: 'Point',
            linestring: undefined,
        });
    });
});
