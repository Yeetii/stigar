import { describe, expect, it } from 'vitest';
import type { SavedPathEntry } from '#lib/logic/library.js';
import {
    buildGraphHopperCustomModel,
    buildWinterOverlayRouteGeometry,
    snapWinterOverlayPoint,
    routingProfiles,
} from './routing';

function createSavedPath(overrides: Partial<SavedPathEntry> = {}): SavedPathEntry {
    return {
        id: overrides.id ?? 'path-1',
        name: overrides.name ?? 'Saved path',
        mode: overrides.mode ?? 'favorite',
        hidden: overrides.hidden ?? false,
        geometry: overrides.geometry ?? {
            type: 'LineString',
            coordinates: [
                [11.5, 48.1],
                [11.5008, 48.1008],
                [11.5016, 48.1016],
            ],
        },
        osmId: overrides.osmId,
        highway: overrides.highway,
        surface: overrides.surface,
    };
}

describe('buildGraphHopperCustomModel', () => {
    it('aliases the hike activity to the supported foot profile', () => {
        expect(routingProfiles.hike).toEqual({ engine: 'graphhopper', profile: 'foot' });
    });

    it('aliases the winter running activity to the supported foot profile', () => {
        expect(routingProfiles.winter_running).toEqual({ engine: 'graphhopper', profile: 'foot' });
    });

    it('keeps the private-road rule and appends favorite and avoid area preferences', () => {
        const customModel = buildGraphHopperCustomModel(
            'bike',
            false,
            false,
            [
                createSavedPath({ id: 'favorite-1', mode: 'favorite' }),
                createSavedPath({ id: 'avoid-1', mode: 'avoid' }),
            ],
            [
                { lon: 11.5, lat: 48.1 },
                { lon: 11.502, lat: 48.102 },
            ]
        );

        expect(customModel.priority).toHaveLength(3);
        expect(customModel.priority?.[0]).toEqual({
            if: 'bike_road_access == PRIVATE',
            multiply_by: '0.0',
        });
        expect(customModel.priority?.[1]).toMatchObject({
            if: expect.stringContaining('in_avoid_'),
            multiply_by: '0.1',
        });
        expect(customModel.priority?.[2]).toMatchObject({
            else_if: expect.stringContaining('in_favorite_'),
            multiply_by: '6.0',
        });
        expect(customModel.distance_influence).toBe(1);
        expect(customModel.areas?.features.length).toBeGreaterThan(0);
    });

    it('omits hidden saved paths from routing preferences', () => {
        const customModel = buildGraphHopperCustomModel(
            'bike',
            true,
            false,
            [createSavedPath({ hidden: true, mode: 'favorite' })],
            [{ lon: 11.5, lat: 48.1 }]
        );

        expect(customModel).toEqual({});
    });

    it('omits far saved-path preference areas from the active foot route request', () => {
        const customModel = buildGraphHopperCustomModel(
            'foot',
            true,
            false,
            [
                createSavedPath({
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [12.9, 48.9],
                            [12.91, 48.91],
                        ],
                    },
                }),
            ],
            [
                { lon: 11.5, lat: 48.1 },
                { lon: 11.51, lat: 48.11 },
            ]
        );

        expect(customModel.areas).toBeUndefined();
        expect(customModel.distance_influence).toBe(80);
        expect(customModel.priority).toEqual([
            { if: 'road_class == PATH || road_class == TRACK', multiply_by: '0.92' },
            { if: 'road_class == STEPS || road_class == BRIDLEWAY', multiply_by: '0.9' },
        ]);
    });

    it('supports the GraphHopper hike profile private-road rule', () => {
        const customModel = buildGraphHopperCustomModel(
            'hike',
            false,
            false,
            [],
            [
                { lon: 11.5, lat: 48.1 },
                { lon: 11.51, lat: 48.11 },
            ]
        );

        expect(customModel.priority).toEqual([
            {
                if: 'foot_road_access == PRIVATE',
                multiply_by: '0.0',
            },
        ]);
    });

    it('nudges the plain foot profile toward paved routes when prefer-trails is off', () => {
        const customModel = buildGraphHopperCustomModel(
            'foot',
            true,
            false,
            [],
            [
                { lon: 11.5, lat: 48.1 },
                { lon: 11.51, lat: 48.11 },
            ]
        );

        expect(customModel.areas).toBeUndefined();
        expect(customModel.distance_influence).toBe(80);
        expect(customModel.priority).toEqual([
            { if: 'road_class == PATH || road_class == TRACK', multiply_by: '0.92' },
            { if: 'road_class == STEPS || road_class == BRIDLEWAY', multiply_by: '0.9' },
        ]);
    });

    it('penalizes likely unplowed trails for winter running while relying on corridor preferences', () => {
        const customModel = buildGraphHopperCustomModel(
            'foot',
            true,
            false,
            [],
            [
                { lon: 11.5, lat: 48.1 },
                { lon: 11.51, lat: 48.11 },
            ],
            'winter_running'
        );

        expect(customModel.distance_influence).toBeUndefined();
        expect(customModel.priority).toEqual([
            {
                if: 'road_class == PATH || road_class == TRACK',
                multiply_by: '0.82',
            },
            {
                if: 'road_class == FOOTWAY || road_class == BRIDLEWAY || road_class == STEPS',
                multiply_by: '0.88',
            },
            {
                if: 'surface == DIRT || surface == GROUND || surface == UNPAVED || surface == GRASS || surface == SAND',
                multiply_by: '0.9',
            },
        ]);
    });

    it('falls back to corridor preferences for winter running when snowmobile encoded values are unavailable', () => {
        const snowmobileCorridor: SavedPathEntry = createSavedPath({
            id: 'winter-corridor',
            mode: 'favorite',
        });

        const customModel = buildGraphHopperCustomModel(
            'foot',
            true,
            false,
            [],
            [
                { lon: 11.5, lat: 48.1 },
                { lon: 11.51, lat: 48.11 },
            ],
            'winter_running',
            false,
            [snowmobileCorridor]
        );

        expect(customModel.priority).toEqual([
            {
                if: 'road_class == PATH || road_class == TRACK',
                multiply_by: '0.82',
            },
            {
                if: 'road_class == FOOTWAY || road_class == BRIDLEWAY || road_class == STEPS',
                multiply_by: '0.88',
            },
            {
                if: 'surface == DIRT || surface == GROUND || surface == UNPAVED || surface == GRASS || surface == SAND',
                multiply_by: '0.9',
            },
            {
                if: expect.stringContaining('in_favorite_'),
                multiply_by: '6.0',
            },
        ]);
        expect(customModel.areas?.features.length).toBeGreaterThan(0);
        expect(customModel.distance_influence).toBe(1);
    });

    it('builds a local winter route over snowmobile-only overlay lines', () => {
        const features: GeoJSON.Feature[] = [
            {
                type: 'Feature',
                id: 'snow-1',
                properties: {
                    snowmobile: 'yes',
                },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [11.5, 48.1],
                        [11.505, 48.105],
                        [11.51, 48.11],
                    ],
                },
            },
        ];

        const geometry = buildWinterOverlayRouteGeometry(
            [
                { lon: 11.5001, lat: 48.1001 },
                { lon: 11.5099, lat: 48.1099 },
            ],
            features
        );

        expect(geometry).not.toBeNull();
        expect(geometry?.length).toBeGreaterThanOrEqual(3);
        expect(geometry?.[0].lon).toBeCloseTo(11.5001, 3);
        expect(geometry?.[0].lat).toBeCloseTo(48.1001, 3);
        expect(geometry?.[geometry.length - 1].lon).toBeCloseTo(11.5099, 3);
        expect(geometry?.[geometry.length - 1].lat).toBeCloseTo(48.1099, 3);
    });

    it('prefers snowmobile-only routing over regular highways when both are nearby', () => {
        const features: GeoJSON.Feature[] = [
            {
                type: 'Feature',
                id: 'road-1',
                properties: {
                    highway: 'residential',
                },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [11.5, 48.101],
                        [11.51, 48.101],
                    ],
                },
            },
            {
                type: 'Feature',
                id: 'snow-1',
                properties: {
                    snowmobile: 'yes',
                },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [11.5, 48.1],
                        [11.51, 48.1],
                    ],
                },
            },
        ];

        const geometry = buildWinterOverlayRouteGeometry(
            [
                { lon: 11.5004, lat: 48.10045 },
                { lon: 11.5096, lat: 48.10045 },
            ],
            features
        );

        expect(geometry).not.toBeNull();
        expect(geometry?.some((point) => point.lat < 48.1002)).toBe(true);
        expect(geometry?.some((point) => point.lat > 48.1008)).toBe(false);
    });

    it('snaps off-network winter clicks to the nearest overlay segment', () => {
        const features: GeoJSON.Feature[] = [
            {
                type: 'Feature',
                id: 'snow-1',
                properties: {
                    snowmobile: 'yes',
                },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [11.5, 48.1],
                        [11.51, 48.1],
                    ],
                },
            },
        ];

        const snapped = snapWinterOverlayPoint({ lon: 11.505, lat: 48.1008 }, features);

        expect(snapped).not.toBeNull();
        expect(snapped?.lon).toBeCloseTo(11.505, 4);
        expect(snapped?.lat).toBeCloseTo(48.1, 4);
    });

    it('can transition from a snowmobile trail to a nearby road network', () => {
        const features: GeoJSON.Feature[] = [
            {
                type: 'Feature',
                id: 'snow-1',
                properties: {
                    snowmobile: 'yes',
                },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [11.5, 48.1],
                        [11.505, 48.1],
                    ],
                },
            },
            {
                type: 'Feature',
                id: 'road-1',
                properties: {
                    highway: 'residential',
                },
                geometry: {
                    type: 'LineString',
                    coordinates: [
                        [11.50505, 48.1],
                        [11.51, 48.1],
                    ],
                },
            },
        ];

        const geometry = buildWinterOverlayRouteGeometry(
            [
                { lon: 11.5001, lat: 48.1 },
                { lon: 11.5099, lat: 48.1 },
            ],
            features
        );

        expect(geometry).not.toBeNull();
        expect(geometry?.[0].lon).toBeCloseTo(11.5001, 3);
        expect(geometry?.[geometry.length - 1].lon).toBeCloseTo(11.5099, 3);
        expect(geometry?.some((point) => point.lon > 11.505)).toBe(true);
    });

    it('adds prefer-trails priority rules without saved path areas', () => {
        const customModel = buildGraphHopperCustomModel(
            'foot',
            true,
            true,
            [],
            [
                { lon: 11.5, lat: 48.1 },
                { lon: 11.51, lat: 48.11 },
            ]
        );

        expect(customModel.areas).toBeUndefined();
        expect(customModel.distance_influence).toBeUndefined();
        expect(customModel.priority).toEqual([
            {
                if: 'surface == COMPACTED || surface == GROUND || surface == DIRT',
                multiply_by: '2.0',
            },
            { if: 'surface == GRASS || surface == SAND', multiply_by: '1.7' },
            {
                if: 'surface == GRAVEL || surface == FINE_GRAVEL || surface == UNPAVED',
                multiply_by: '1.5',
            },
            {
                if: 'surface == ASPHALT || surface == PAVED || surface == CONCRETE',
                multiply_by: '0.7',
            },
            { if: 'road_class == PATH', multiply_by: '2.0' },
            { if: 'road_class == FOOTWAY || road_class == STEPS', multiply_by: '1.7' },
            { if: 'road_class == BRIDLEWAY', multiply_by: '1.3' },
            { if: 'road_class == TRACK', multiply_by: '1.2' },
            {
                if: 'road_class == PRIMARY || road_class == SECONDARY || road_class == TERTIARY',
                multiply_by: '0.65',
            },
            { if: 'road_class == RESIDENTIAL || road_class == SERVICE', multiply_by: '0.8' },
        ]);
    });
});
