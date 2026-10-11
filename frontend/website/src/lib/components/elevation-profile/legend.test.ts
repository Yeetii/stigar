import { describe, expect, it } from 'vitest';
import { getLegendCountsFromStatistics, getLegendItems } from './legend';

const translate = (key: string) => key;

describe('getLegendItems', () => {
    it('shows percentages for each surface and highway type without collapsing shared colors', () => {
        const items = getLegendItems(
            'surface',
            {
                surface: {
                    asphalt: 300,
                    paved: 100,
                },
                highway: {
                    track: 250,
                    footway: 250,
                },
            },
            500,
            translate
        );

        expect(items).toEqual([
            {
                key: 'surface-asphalt',
                label: 'toolbar.routing.surface.asphalt',
                style: 'background-color: #a8b0b8',
                percentage: '60.0%',
            },
            {
                key: 'surface-paved',
                label: 'toolbar.routing.surface.paved',
                style: 'background-color: #c8cdd2',
                percentage: '20.0%',
            },
            {
                key: 'surface-unknown',
                label: 'toolbar.routing.surface.unknown',
                style: 'background-color: #f5f5f5',
                percentage: '20.0%',
            },
            {
                key: 'highway-track',
                label: 'toolbar.routing.highway.track',
                style: 'background: repeating-linear-gradient(45deg, #ffffff 0 4px, #68c8e0 4px 7px)',
                percentage: '50.0%',
            },
            {
                key: 'highway-footway',
                label: 'toolbar.routing.highway.footway',
                style: 'background: repeating-linear-gradient(45deg, #ffffff 0 4px, #88d898 4px 7px)',
                percentage: '50.0%',
            },
        ]);
    });

    it('includes snow and snowmobile categories when present', () => {
        const items = getLegendItems(
            'surface',
            {
                surface: {
                    snow: 200,
                },
                highway: {
                    snowmobile: 200,
                },
            },
            200,
            translate
        );

        expect(items).toContainEqual({
            key: 'surface-snow',
            label: 'toolbar.routing.surface.snow',
            style: 'background-color: #d9f7ff',
            percentage: '100.0%',
        });
        expect(items).toContainEqual({
            key: 'highway-snowmobile',
            label: 'toolbar.routing.highway.snowmobile',
            style: 'background: repeating-linear-gradient(45deg, #ffffff 0 4px, #22d3ee 4px 7px)',
            percentage: '100.0%',
        });
    });

    it('keeps non-categorical legend entries unchanged', () => {
        expect(getLegendItems('slope', undefined, 0, translate)).toHaveLength(3);
        expect(getLegendItems('unexplored', undefined, 0, translate)).toHaveLength(3);
    });

    it('shows unknown as the only type when no classifications are available', () => {
        expect(getLegendItems('surface', undefined, 100, translate)).toEqual([
            {
                key: 'surface-unknown',
                label: 'toolbar.routing.surface.unknown',
                style: 'background-color: #f5f5f5',
                percentage: '100.0%',
            },
            {
                key: 'highway-unknown',
                label: 'toolbar.routing.highway.unknown',
                style: 'background: repeating-linear-gradient(45deg, #ffffff 0 4px, #f5f5f5 4px 7px)',
                percentage: '100.0%',
            },
        ]);
    });

    it('merges explicit unknown counts with any remaining unclassified distance', () => {
        const items = getLegendItems(
            'surface',
            {
                surface: {
                    unknown: 200,
                    asphalt: 50,
                },
                highway: {
                    unknown: 100,
                    track: 50,
                },
            },
            300,
            translate
        );

        expect(items.filter((item) => item.key === 'surface-unknown')).toEqual([
            {
                key: 'surface-unknown',
                label: 'toolbar.routing.surface.unknown',
                style: 'background-color: #f5f5f5',
                percentage: '83.3%',
            },
        ]);
        expect(items.filter((item) => item.key === 'highway-unknown')).toEqual([
            {
                key: 'highway-unknown',
                label: 'toolbar.routing.highway.unknown',
                style: 'background: repeating-linear-gradient(45deg, #ffffff 0 4px, #f5f5f5 4px 7px)',
                percentage: '83.3%',
            },
        ]);
    });

    it('derives snow and snowmobile counts from matched overlay properties', () => {
        const stats = {
            forEachTrackPoint(callback: (trkpt: any, distance: number) => void) {
                callback(
                    {
                        getCoordinates: () => ({ lon: 11.5, lat: 48.1 }),
                        getExtensions: () => ({}),
                    },
                    0
                );
                callback(
                    {
                        getCoordinates: () => ({ lon: 11.5005, lat: 48.1 }),
                        getExtensions: () => ({}),
                    },
                    100
                );
            },
        } as any;

        const counts = getLegendCountsFromStatistics(stats, {
            type: 'FeatureCollection',
            features: [
                {
                    type: 'Feature',
                    properties: {
                        snowmobile: 'yes',
                    },
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [11.5, 48.1],
                            [11.5005, 48.1],
                        ],
                    },
                },
            ],
        });

        expect(counts?.surface.snow).toBeGreaterThan(0);
        expect(counts?.highway.snowmobile).toBeGreaterThan(0);
    });
});
