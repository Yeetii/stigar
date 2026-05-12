import type maplibregl from 'maplibre-gl';
import { buildHighwayTileTemplateUrl } from '$lib/components/map/highways-overlay/highway-tiles';
import { HIGHWAYS_RENDER_MIN_ZOOM, HIGHWAYS_TILE_ZOOM } from '$lib/components/map/zoom-constants';

export const HIGHWAYS_VECTOR_SOURCE_ID = 'trails-highways-vector';
export const HIGHWAYS_VECTOR_SOURCE_LAYER = 'highways';

export const HIGHWAYS_VECTOR_LAYER_IDS = {
    baseCasing: 'trails-highways-unvisited-casing',
    baseLine: 'trails-highways-unvisited-line',
    visitedCasing: 'trails-highways-visited-casing',
    visitedLine: 'trails-highways-visited-line',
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
    const surfaceColor = [
        'match',
        surfaceTypeExpression(),
        'gravel',
        'hsl(0, 0%, 48%)',
        'fine_gravel',
        'hsl(0, 0%, 60%)',
        'compacted',
        'hsl(0, 0%, 74%)',
        'pebblestone',
        'hsl(0, 0%, 54%)',
        'rock',
        'hsl(0, 0%, 42%)',
        'stone',
        'hsl(0, 0%, 36%)',
        'asphalt',
        'hsl(0, 0%, 100%)',
        'concrete',
        'hsl(0, 0%, 82%)',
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
        pathDefault,
    ] as maplibregl.ExpressionSpecification;

    return [
        'match',
        highwayTypeExpression(),
        'track',
        [
            'match',
            surfaceTypeExpression(),
            'dirt',
            'hsl(30, 28%, 41%)',
            'earth',
            'hsl(29, 26%, 37%)',
            'ground',
            'hsl(31, 24%, 44%)',
            'mud',
            'hsl(24, 27%, 31%)',
            'sand',
            'hsl(34, 31%, 54%)',
            'clay',
            'hsl(24, 30%, 38%)',
            'gravel',
            'hsl(0, 0%, 48%)',
            'fine_gravel',
            'hsl(0, 0%, 60%)',
            'compacted',
            'hsl(0, 0%, 74%)',
            'pebblestone',
            'hsl(0, 0%, 54%)',
            'rock',
            'hsl(0, 0%, 42%)',
            'stone',
            'hsl(0, 0%, 36%)',
            'asphalt',
            'hsl(0, 0%, 100%)',
            'concrete',
            'hsl(0, 0%, 82%)',
            trackDefault,
        ],
        'path',
        surfaceColor,
        'footway',
        surfaceColor,
        'pedestrian',
        surfaceColor,
        'bridleway',
        surfaceColor,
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
                    2.8 * scale,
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

function highwayWidthExpression(scale = 1): maplibregl.ExpressionSpecification {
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
    return [
        'all',
        lineStringFilter(),
        visibleHighwayFilter(),
    ] as maplibregl.FilterSpecification;
}

export function buildHiddenHighwaysFilter(): maplibregl.FilterSpecification {
    return [
        'all',
        lineStringFilter(),
        ['==', ['geometry-type'], '__never__'],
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

export function createHighwaysStyleDocument(
    apiUrl: string,
    minzoom = 9
): maplibregl.StyleSpecification {
    return {
        version: 8,
        sources: {
            [HIGHWAYS_VECTOR_SOURCE_ID]: {
                type: 'vector',
                tiles: [buildHighwayTileTemplateUrl(apiUrl)],
                minzoom: HIGHWAYS_RENDER_MIN_ZOOM,
                maxzoom: HIGHWAYS_TILE_ZOOM,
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
                    'line-opacity': ['case', isDashedHighwayExpression(), 0, 0.95],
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
                    'line-opacity': 0.92,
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
                    'line-opacity': 1,
                },
            },
        ],
    };
}