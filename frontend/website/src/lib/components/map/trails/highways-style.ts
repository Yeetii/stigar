import type maplibregl from 'maplibre-gl';
import { HIGHWAY_TILE_PROTOCOL } from '$lib/components/map/highways-overlay/highway-tiles';
import { HIGHWAYS_MAX_ZOOM, HIGHWAYS_RENDER_MIN_ZOOM } from '$lib/components/map/zoom-constants';

export const HIGHWAYS_VECTOR_SOURCE_ID = 'trails-highways-vector';
export const HIGHWAYS_VECTOR_SOURCE_LAYER = 'highways';

export const HIGHWAYS_VECTOR_LAYER_IDS = {
    baseCasing: 'trails-highways-unvisited-casing',
    baseLine: 'trails-highways-unvisited-line',
    visitedCasing: 'trails-highways-visited-casing',
    visitedLine: 'trails-highways-visited-line',
    onewayArrow: 'trails-highways-oneway-arrow',
    nameLabel: 'trails-highways-name-label',
} as const;

const SIDEWALK_MIN_ZOOM = 16;
const OUTDOOR_ROAD_FILL = 'hsl(0, 0%, 99%)';
const OUTDOOR_ROAD_OUTLINE = 'hsl(0, 0%, 18%)';
const OUTDOOR_PATH = 'hsl(31, 28%, 42%)';
const OUTDOOR_TRACK = 'hsl(0, 0%, 88%)';
const OUTDOOR_TRACK_OUTLINE = 'hsl(0, 0%, 28%)';
const OUTDOOR_TRACK_DEFAULT_GRAVEL = 'hsl(0, 0%, 48%)';
const OUTDOOR_VISITED_OUTLINE = 'hsla(136, 42%, 38%, 0.92)';
const VISITED_TRANSITION = {
    duration: 250,
    delay: 0,
} as const;

function highwayTypeExpression(): maplibregl.ExpressionSpecification {
    return ['coalesce', ['get', 'highway'], 'missing'] as maplibregl.ExpressionSpecification;
}

function surfaceTypeExpression(): maplibregl.ExpressionSpecification {
    return ['coalesce', ['get', 'surface'], 'missing'] as maplibregl.ExpressionSpecification;
}

function surfaceColorExpression(fallback: string): maplibregl.ExpressionSpecification {
    return [
        'match',
        surfaceTypeExpression(),
        'dirt',
        'hsl(29, 34%, 39%)',
        'earth',
        'hsl(28, 32%, 35%)',
        'ground',
        'hsl(31, 26%, 43%)',
        'mud',
        'hsl(24, 31%, 28%)',
        'sand',
        'hsl(33, 38%, 49%)',
        'clay',
        'hsl(23, 35%, 36%)',
        'gravel',
        OUTDOOR_TRACK_DEFAULT_GRAVEL,
        'fine_gravel',
        'hsl(29, 11%, 43%)',
        'compacted',
        'hsl(38, 8%, 46%)',
        'pebblestone',
        'hsl(0, 0%, 26%)',
        'rock',
        'hsl(0, 0%, 26%)',
        'stone',
        'hsl(0, 0%, 26%)',
        'asphalt',
        'hsl(0, 0%, 100%)',
        'concrete',
        'hsl(0, 0%, 82%)',
        fallback,
    ] as maplibregl.ExpressionSpecification;
}

function isOnewayExpression(): maplibregl.ExpressionSpecification {
    return ['==', ['coalesce', ['get', 'oneway'], ''], 'yes'] as maplibregl.ExpressionSpecification;
}

function isSidewalkExpression(): maplibregl.ExpressionSpecification {
    return [
        'any',
        ['==', ['get', 'highway'], 'sidewalk'],
        ['all', ['==', ['get', 'highway'], 'footway'], ['==', ['get', 'footway'], 'sidewalk']],
    ] as maplibregl.ExpressionSpecification;
}

function visibleHighwayFilter(): maplibregl.FilterSpecification {
    return [
        'any',
        ['!', isSidewalkExpression()],
        ['>=', ['zoom'], SIDEWALK_MIN_ZOOM],
    ] as maplibregl.FilterSpecification;
}

function highwayColorExpression(
    overrides: Record<string, string>
): maplibregl.ExpressionSpecification {
    return [
        'match',
        highwayTypeExpression(),
        'motorway',
        overrides.motorway,
        'motorway_link',
        overrides.motorway_link ?? overrides.motorway,
        'trunk',
        overrides.trunk,
        'trunk_link',
        overrides.trunk_link ?? overrides.trunk,
        'primary',
        overrides.primary,
        'primary_link',
        overrides.primary_link ?? overrides.primary,
        'secondary',
        overrides.secondary,
        'secondary_link',
        overrides.secondary_link ?? overrides.secondary,
        'unclassified',
        overrides.unclassified ?? overrides.tertiary,
        'tertiary',
        overrides.tertiary,
        'tertiary_link',
        overrides.tertiary_link ?? overrides.tertiary,
        'residential',
        overrides.residential,
        'living_street',
        overrides.living_street ?? overrides.residential,
        'service',
        overrides.service,
        'track',
        overrides.track,
        'path',
        overrides.path,
        'footway',
        overrides.footway ?? overrides.path,
        'pedestrian',
        overrides.pedestrian ?? overrides.path,
        'cycleway',
        overrides.cycleway,
        'bridleway',
        overrides.bridleway ?? overrides.path,
        'steps',
        overrides.steps,
        overrides.missing,
    ] as maplibregl.ExpressionSpecification;
}

function trailSurfaceColorExpression(
    trackDefault: string,
    pathDefault: string,
    fallback: maplibregl.ExpressionSpecification
): maplibregl.ExpressionSpecification {
    const trailSurfaceColor = surfaceColorExpression(pathDefault);
    const trackSurfaceColor = surfaceColorExpression(trackDefault);

    return [
        'match',
        highwayTypeExpression(),
        'track',
        trackSurfaceColor,
        'path',
        trailSurfaceColor,
        'footway',
        trailSurfaceColor,
        'pedestrian',
        trailSurfaceColor,
        'bridleway',
        trailSurfaceColor,
        fallback,
    ] as maplibregl.ExpressionSpecification;
}

function baseHighwayLineColorExpression(): maplibregl.ExpressionSpecification {
    return trailSurfaceColorExpression(
        OUTDOOR_TRACK_DEFAULT_GRAVEL,
        OUTDOOR_PATH,
        highwayColorExpression({
            motorway: OUTDOOR_ROAD_FILL,
            trunk: OUTDOOR_ROAD_FILL,
            primary: OUTDOOR_ROAD_FILL,
            secondary: OUTDOOR_ROAD_FILL,
            tertiary: OUTDOOR_ROAD_FILL,
            residential: OUTDOOR_ROAD_FILL,
            service: OUTDOOR_ROAD_FILL,
            track: OUTDOOR_TRACK,
            path: OUTDOOR_PATH,
            footway: OUTDOOR_PATH,
            pedestrian: OUTDOOR_PATH,
            cycleway: OUTDOOR_PATH,
            bridleway: OUTDOOR_PATH,
            steps: OUTDOOR_PATH,
            missing: OUTDOOR_PATH,
        })
    );
}

function isDashedHighwayExpression(): maplibregl.ExpressionSpecification {
    return [
        'case',
        [
            'all',
            [
                'match',
                highwayTypeExpression(),
                'path',
                true,
                'track',
                true,
                'footway',
                true,
                'pedestrian',
                true,
                'bridleway',
                true,
                false,
            ],
            ['in', surfaceTypeExpression(), ['literal', ['asphalt']]],
        ],
        false,
        [
            'match',
            highwayTypeExpression(),
            'path',
            true,
            'track',
            true,
            'footway',
            true,
            'pedestrian',
            true,
            'bridleway',
            true,
            'cycleway',
            true,
            'steps',
            true,
            'missing',
            true,
            false,
        ],
    ] as maplibregl.ExpressionSpecification;
}

function highwayDashArrayExpression(): maplibregl.ExpressionSpecification {
    return [
        'case',
        [
            'all',
            [
                'match',
                highwayTypeExpression(),
                'path',
                true,
                'track',
                true,
                'footway',
                true,
                'pedestrian',
                true,
                'bridleway',
                true,
                false,
            ],
            ['in', surfaceTypeExpression(), ['literal', ['asphalt']]],
        ],
        ['literal', [1, 0]],
        [
            'match',
            highwayTypeExpression(),
            'path',
            ['literal', [0.8, 2.4]],
            'track',
            ['literal', [9, 3]],
            'footway',
            ['literal', [2, 1.4]],
            'pedestrian',
            ['literal', [2, 1.4]],
            'bridleway',
            ['literal', [6, 2.5]],
            'cycleway',
            ['literal', [1.5, 2]],
            'steps',
            ['literal', [0.5, 1]],
            'missing',
            ['literal', [5, 2]],
            ['literal', [1, 0]],
        ],
    ] as maplibregl.ExpressionSpecification;
}

function adjustedTrailWidthExpression(scale = 1): maplibregl.ExpressionSpecification {
    const numericWidth = ['to-number', ['get', 'width'], -1] as maplibregl.ExpressionSpecification;
    const trailVisibility = [
        'to-string',
        ['coalesce', ['get', 'trail_visibility'], ''],
    ] as maplibregl.ExpressionSpecification;
    const hasName = [
        '!=',
        ['coalesce', ['get', 'name'], ''],
        '',
    ] as maplibregl.ExpressionSpecification;
    const isInformal = [
        'in',
        ['to-string', ['coalesce', ['get', 'informal'], '']],
        ['literal', ['yes', 'true', '1']],
    ] as maplibregl.ExpressionSpecification;
    const poorTrailVisibility = [
        'in',
        trailVisibility,
        ['literal', ['bad', 'horrible', 'no']],
    ] as maplibregl.ExpressionSpecification;
    const goodTrailVisibility = [
        'in',
        trailVisibility,
        ['literal', ['good', 'excellent']],
    ] as maplibregl.ExpressionSpecification;

    return [
        'max',
        1.1 * scale,
        [
            'min',
            3.5 * scale,
            [
                '+',
                [
                    'match',
                    highwayTypeExpression(),
                    'track',
                    2.4 * scale,
                    'path',
                    2.65 * scale,
                    'footway',
                    2.2 * scale,
                    'cycleway',
                    2.15 * scale,
                    'steps',
                    1.6 * scale,
                    2 * scale,
                ],
                ['case', ['<', numericWidth, 0.2], -0.4 * scale, 0],
                ['case', poorTrailVisibility, -0.35 * scale, 0],
                ['case', isInformal, -0.3 * scale, 0],
                ['case', ['>', numericWidth, 0.3], 0.35 * scale, 0],
                ['case', goodTrailVisibility, 0.25 * scale, 0],
                ['case', hasName, 0.2 * scale, 0],
            ],
        ],
    ] as maplibregl.ExpressionSpecification;
}

function highwayWidthMatchExpression(scale: number): maplibregl.ExpressionSpecification {
    return [
        'match',
        highwayTypeExpression(),
        'motorway',
        4.5 * scale,
        'motorway_link',
        4 * scale,
        'trunk',
        4.25 * scale,
        'trunk_link',
        3.75 * scale,
        'primary',
        4 * scale,
        'primary_link',
        3.5 * scale,
        'secondary',
        3.5 * scale,
        'secondary_link',
        3.25 * scale,
        'tertiary',
        3 * scale,
        'tertiary_link',
        2.75 * scale,
        'residential',
        2.6 * scale,
        'living_street',
        2.5 * scale,
        'service',
        2.35 * scale,
        'track',
        adjustedTrailWidthExpression(scale),
        'path',
        adjustedTrailWidthExpression(scale),
        'footway',
        adjustedTrailWidthExpression(scale),
        'pedestrian',
        2.3 * scale,
        'cycleway',
        adjustedTrailWidthExpression(scale),
        'bridleway',
        2.4 * scale,
        'steps',
        adjustedTrailWidthExpression(scale),
        2 * scale,
    ] as maplibregl.ExpressionSpecification;
}

function highwayWidthExpression(scale = 1): maplibregl.ExpressionSpecification {
    // zoom must be the input to the outermost interpolate — camera expressions
    // cannot be nested inside data expressions like `match`.
    return [
        'interpolate',
        ['linear'],
        ['zoom'],
        7,
        highwayWidthMatchExpression(scale * 0.35),
        12,
        highwayWidthMatchExpression(scale),
    ] as maplibregl.ExpressionSpecification;
}

function lineStringFilter(): maplibregl.FilterSpecification {
    return ['==', ['geometry-type'], 'LineString'] as maplibregl.FilterSpecification;
}

function normalizedFeatureIdExpression(): maplibregl.ExpressionSpecification {
    const rawId = [
        'to-string',
        ['coalesce', ['get', 'rawFeatureId'], ['get', 'osmId'], ['id']],
    ] as maplibregl.ExpressionSpecification;

    return [
        'case',
        ['==', ['slice', rawId, 0, 4], 'way:'],
        ['slice', rawId, 4, ['length', rawId]],
        rawId,
    ] as maplibregl.ExpressionSpecification;
}

function visitedMembershipExpression(visitedIds: string[]): maplibregl.ExpressionSpecification {
    if (visitedIds.length === 0) {
        return ['==', ['geometry-type'], '__never__'] as maplibregl.ExpressionSpecification;
    }

    return [
        'in',
        normalizedFeatureIdExpression(),
        ['literal', visitedIds],
    ] as maplibregl.ExpressionSpecification;
}

export function buildVisibleHighwaysFilter(): maplibregl.FilterSpecification {
    return ['all', lineStringFilter(), visibleHighwayFilter()] as maplibregl.FilterSpecification;
}

export function buildHiddenHighwaysFilter(): maplibregl.FilterSpecification {
    return [
        'all',
        lineStringFilter(),
        ['==', ['geometry-type'], '__never__'],
    ] as maplibregl.FilterSpecification;
}

export function buildHighwaysNameLabelFilter(): maplibregl.FilterSpecification {
    return [
        'all',
        lineStringFilter(),
        ['!=', ['coalesce', ['get', 'name'], ''], ''],
    ] as maplibregl.FilterSpecification;
}

export function buildHighwaysLineColorExpression(
    visitedIds: string[],
    showVisited: boolean
): maplibregl.ExpressionSpecification {
    const baseExpression = baseHighwayLineColorExpression();
    if (!showVisited || visitedIds.length === 0) {
        return baseExpression;
    }

    return [
        'case',
        visitedMembershipExpression(visitedIds),
        OUTDOOR_VISITED_OUTLINE,
        baseExpression,
    ] as maplibregl.ExpressionSpecification;
}

export function createHighwaysStyleDocument(minzoom = 9): maplibregl.StyleSpecification {
    return {
        version: 8,
        sources: {
            [HIGHWAYS_VECTOR_SOURCE_ID]: {
                type: 'vector',
                tiles: [`${HIGHWAY_TILE_PROTOCOL}://{z}/{x}/{y}`],
                minzoom: HIGHWAYS_RENDER_MIN_ZOOM,
                maxzoom: HIGHWAYS_MAX_ZOOM,
                promoteId: {
                    [HIGHWAYS_VECTOR_SOURCE_LAYER]: 'osmId',
                },
            },
        },
        layers: [
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.baseCasing,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                layout: {
                    'line-cap': 'round',
                    'line-join': 'round',
                },
                paint: {
                    'line-color': highwayColorExpression({
                        motorway: OUTDOOR_ROAD_OUTLINE,
                        trunk: OUTDOOR_ROAD_OUTLINE,
                        primary: OUTDOOR_ROAD_OUTLINE,
                        secondary: OUTDOOR_ROAD_OUTLINE,
                        tertiary: OUTDOOR_ROAD_OUTLINE,
                        residential: OUTDOOR_ROAD_OUTLINE,
                        service: OUTDOOR_ROAD_OUTLINE,
                        track: OUTDOOR_TRACK_OUTLINE,
                        path: 'hsl(0, 0%, 100%)',
                        footway: 'hsl(0, 0%, 100%)',
                        pedestrian: 'hsl(0, 0%, 100%)',
                        cycleway: 'hsl(0, 0%, 100%)',
                        bridleway: 'hsl(0, 0%, 100%)',
                        steps: 'hsl(0, 0%, 100%)',
                        missing: 'hsl(0, 0%, 100%)',
                    }),
                    'line-dasharray': highwayDashArrayExpression(),
                    'line-width': highwayWidthExpression(1.4),
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        ['case', isDashedHighwayExpression(), 0, 0.95],
                        14,
                        [
                            'case',
                            isOnewayExpression(),
                            0,
                            ['case', isDashedHighwayExpression(), 0, 0.95],
                        ],
                    ],
                },
            },
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                layout: {
                    'line-cap': 'round',
                    'line-join': 'round',
                },
                paint: {
                    'line-color': baseHighwayLineColorExpression(),
                    'line-color-transition': VISITED_TRANSITION,
                    'line-dasharray': highwayDashArrayExpression(),
                    'line-width': highwayWidthExpression(0.9),
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        0.92,
                        14,
                        ['case', isOnewayExpression(), 0, 0.92],
                    ],
                },
            },
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.visitedCasing,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                layout: {
                    'line-cap': 'round',
                    'line-join': 'round',
                },
                paint: {
                    'line-color': OUTDOOR_VISITED_OUTLINE,
                    'line-color-transition': VISITED_TRANSITION,
                    'line-dasharray': ['literal', [1, 0]],
                    'line-width': highwayWidthExpression(1),
                    'line-opacity': 0,
                },
            },
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.visitedLine,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                layout: {
                    'line-cap': 'round',
                    'line-join': 'round',
                },
                paint: {
                    'line-color': OUTDOOR_VISITED_OUTLINE,
                    'line-color-transition': VISITED_TRANSITION,
                    'line-dasharray': highwayDashArrayExpression(),
                    'line-width': highwayWidthExpression(1),
                    'line-opacity': ['step', ['zoom'], 1, 14, ['case', isOnewayExpression(), 0, 1]],
                },
            },
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.onewayArrow,
                type: 'symbol',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom: 14,
                filter: [
                    'all',
                    lineStringFilter(),
                    visibleHighwayFilter(),
                    isOnewayExpression(),
                    ['==', ['get', 'highway'], 'path'],
                ] as maplibregl.FilterSpecification,
                layout: {
                    'symbol-placement': 'line',
                    'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 9, 4, 18, 20],
                    'text-field': '›',
                    'text-font': ['Noto Sans Regular'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10, 18, 20],
                    'text-rotation-alignment': 'map',
                    'text-pitch-alignment': 'viewport',
                    'text-anchor': 'center',
                    'text-keep-upright': false,
                    'text-allow-overlap': true,
                    'text-ignore-placement': true,
                },
                paint: {
                    'text-color': baseHighwayLineColorExpression(),
                    'text-opacity': 0.92,
                },
            },
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.nameLabel,
                type: 'symbol',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom: 14,
                filter: ['!=', ['coalesce', ['get', 'name'], ''], ''],
                layout: {
                    'symbol-placement': 'line',
                    'text-field': ['get', 'name'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 11,
                    'text-max-angle': 30,
                    'text-pitch-alignment': 'viewport',
                    'text-allow-overlap': true,
                    'text-ignore-placement': false,
                    'text-optional': true,
                },
                paint: {
                    'text-color': 'hsl(0, 0%, 15%)',
                    'text-halo-color': 'hsla(0, 0%, 100%, 0.85)',
                    'text-halo-width': 1.5,
                },
            },
        ],
    };
}
