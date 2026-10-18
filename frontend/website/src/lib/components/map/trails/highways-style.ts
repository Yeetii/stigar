import type maplibregl from 'maplibre-gl';
import { HIGHWAY_TILE_PROTOCOL } from '#lib/components/map/highways-overlay/highway-tiles.js';
import { HIGHWAYS_MAX_ZOOM, HIGHWAYS_RENDER_MIN_ZOOM } from '#lib/components/map/zoom-constants.js';

export const HIGHWAYS_VECTOR_SOURCE_ID = 'trails-highways-vector';
export const HIGHWAYS_VECTOR_SOURCE_LAYER = 'highways';
export const HIGHWAYS_VISITED_GEOJSON_SOURCE_ID = 'trails-highways-visited';

export const HIGHWAYS_VECTOR_LAYER_IDS = {
    baseLineHalo: 'trails-highways-unvisited-line-halo',
    baseCasing: 'trails-highways-unvisited-casing',
    baseLine: 'trails-highways-unvisited-line',
    baseLineDashedHalo: 'trails-highways-unvisited-line-dashed-halo',
    baseLineDashedBridgeCasing: 'trails-highways-unvisited-line-dashed-bridge-casing',
    baseLineDashed: 'trails-highways-unvisited-line-dashed',
    onewayArrow: 'trails-highways-oneway-arrow',
    nameLabel: 'trails-highways-name-label',
    visitedLine: 'trails-highways-visited-line',
} as const;

const SIDEWALK_MIN_ZOOM = 16;
const OUTDOOR_ROAD_FILL = 'hsl(0, 0%, 99%)';
const OUTDOOR_ROAD_OUTLINE = 'hsl(0, 0%, 18%)';
const RESTRICTED_ACCESS_COLOR = 'hsl(352, 40%, 62%)';
const SNOWMOBILE_COLOR = '#22d3ee';

const OUTDOOR_TRACK_OUTLINE = 'hsl(0, 0%, 28%)';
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
        'hsl(22, 38%, 20%)',
        'sand',
        'hsl(33, 38%, 49%)',
        'clay',
        'hsl(23, 35%, 36%)',
        'gravel',
        'hsl(0, 0%, 60%)',
        'unpaved',
        'hsl(0, 0%, 60%)',
        'fine_gravel',
        'hsl(0, 0%, 62%)',
        'compacted',
        'hsl(0, 0%, 68%)',
        'pebblestone',
        'hsl(0, 0%, 26%)',
        'rock',
        'hsl(0, 0%, 26%)',
        'stone',
        'hsl(0, 0%, 26%)',
        'wood',
        'hsl(36, 40%, 86%)',
        'paved',
        'hsl(0, 0%, 100%)',
        'asphalt',
        'hsl(0, 0%, 100%)',
        'concrete',
        'hsl(0, 0%, 82%)',
        fallback,
    ] as maplibregl.ExpressionSpecification;
}

function highwayLineColorExpression(): maplibregl.ExpressionSpecification {
    const dirtFallback = 'hsl(29, 34%, 39%)';
    const gravelFallback = 'hsl(0, 0%, 55%)';
    const cyclewayColor = '#2f6fe4';
    const pathColor = surfaceColorExpression(dirtFallback);
    const trackColor = surfaceColorExpression(gravelFallback);
    const roadColor = surfaceColorExpression(OUTDOOR_ROAD_FILL);

    return [
        'match',
        highwayTypeExpression(),
        'track',
        trackColor,
        'path',
        pathColor,
        'footway',
        trackColor,
        'pedestrian',
        trackColor,
        'bridleway',
        pathColor,
        'cycleway',
        cyclewayColor,
        'steps',
        pathColor,
        roadColor,
    ] as maplibregl.ExpressionSpecification;
}

function isOnewayExpression(): maplibregl.ExpressionSpecification {
    return ['==', ['coalesce', ['get', 'oneway'], ''], 'yes'] as maplibregl.ExpressionSpecification;
}

function shouldHideHighZoomOnewayLineExpression(): maplibregl.ExpressionSpecification {
    return [
        'all',
        isOnewayExpression(),
        isOnewayPathLikeExpression(),
    ] as maplibregl.ExpressionSpecification;
}

function isBridgeExpression(): maplibregl.ExpressionSpecification {
    return [
        'any',
        [
            'all',
            ['!=', ['coalesce', ['get', 'bridge'], ''], ''],
            ['!=', ['coalesce', ['get', 'bridge'], ''], 'no'],
        ],
        ['==', ['coalesce', ['get', 'brunnel'], ''], 'bridge'],
    ] as maplibregl.ExpressionSpecification;
}

function isOnewayPathLikeExpression(): maplibregl.ExpressionSpecification {
    return [
        'match',
        highwayTypeExpression(),
        'path',
        true,
        'footway',
        true,
        'pedestrian',
        true,
        false,
    ] as maplibregl.ExpressionSpecification;
}

function isInformalExpression(): maplibregl.ExpressionSpecification {
    return [
        'any',
        [
            'in',
            ['to-string', ['coalesce', ['get', 'informal'], '']],
            ['literal', ['yes', 'true', '1']],
        ],
        ['==', ['to-string', ['coalesce', ['get', 'footway'], '']], 'informal'],
    ] as maplibregl.ExpressionSpecification;
}

function isSidewalkExpression(): maplibregl.ExpressionSpecification {
    return [
        'any',
        ['==', ['get', 'highway'], 'sidewalk'],
        ['all', ['==', ['get', 'highway'], 'footway'], ['==', ['get', 'footway'], 'sidewalk']],
        ['all', ['==', ['get', 'highway'], 'footway'], ['==', ['get', 'footway'], 'crossing']],
    ] as maplibregl.ExpressionSpecification;
}

function visibleHighwayFilter(): maplibregl.FilterSpecification {
    return [
        'any',
        ['!', isSidewalkExpression()],
        ['>=', ['zoom'], SIDEWALK_MIN_ZOOM],
    ] as maplibregl.FilterSpecification;
}

function isMissingHighwayExpression(): maplibregl.ExpressionSpecification {
    return ['==', highwayTypeExpression(), 'missing'] as maplibregl.ExpressionSpecification;
}

function hasSnowmobileTagExpression(): maplibregl.ExpressionSpecification {
    return hasNonFalseyTagExpression('snowmobile');
}

function tagValueExpression(key: string): maplibregl.ExpressionSpecification {
    return ['to-string', ['coalesce', ['get', key], '']] as maplibregl.ExpressionSpecification;
}

function hasNonFalseyTagExpression(key: string): maplibregl.ExpressionSpecification {
    const value = tagValueExpression(key);

    return [
        'all',
        ['!=', value, ''],
        ['!=', value, 'no'],
        ['!=', value, 'false'],
        ['!=', value, '0'],
    ] as maplibregl.ExpressionSpecification;
}

function isTunnelExpression(): maplibregl.ExpressionSpecification {
    return [
        'any',
        hasNonFalseyTagExpression('tunnel'),
        ['==', tagValueExpression('brunnel'), 'tunnel'],
    ] as maplibregl.ExpressionSpecification;
}

function accessBlockedExpression(key: string): maplibregl.ExpressionSpecification {
    return [
        'match',
        tagValueExpression(key),
        ['no', 'private'],
        true,
        false,
    ] as maplibregl.ExpressionSpecification;
}

function accessExplicitlyAllowedExpression(key: string): maplibregl.ExpressionSpecification {
    return [
        'match',
        tagValueExpression(key),
        ['yes', 'designated', 'permissive', 'official'],
        true,
        false,
    ] as maplibregl.ExpressionSpecification;
}

type AccessHighlightMode = 'bicycle' | 'foot';

function accessRestrictedExpression(key: AccessHighlightMode): maplibregl.ExpressionSpecification {
    return [
        'any',
        accessBlockedExpression(key),
        ['all', ['!', accessExplicitlyAllowedExpression(key)], accessBlockedExpression('access')],
    ] as maplibregl.ExpressionSpecification;
}

function hasDefaultFootAccessExpression(): maplibregl.ExpressionSpecification {
    return [
        'match',
        highwayTypeExpression(),
        'path',
        true,
        'footway',
        true,
        'pedestrian',
        true,
        'track',
        true,
        'bridleway',
        true,
        'steps',
        true,
        false,
    ] as maplibregl.ExpressionSpecification;
}

function hasDefaultBicycleAccessExpression(): maplibregl.ExpressionSpecification {
    return [
        'match',
        highwayTypeExpression(),
        'path',
        true,
        'cycleway',
        true,
        'track',
        true,
        'bridleway',
        true,
        false,
    ] as maplibregl.ExpressionSpecification;
}

function allowsFootOrBicycleExpression(): maplibregl.ExpressionSpecification {
    return [
        'any',
        accessExplicitlyAllowedExpression('foot'),
        accessExplicitlyAllowedExpression('bicycle'),
        [
            'all',
            ['!', accessBlockedExpression('access')],
            ['!', accessBlockedExpression('foot')],
            hasDefaultFootAccessExpression(),
        ],
        [
            'all',
            ['!', accessBlockedExpression('access')],
            ['!', accessBlockedExpression('bicycle')],
            hasDefaultBicycleAccessExpression(),
        ],
    ] as maplibregl.ExpressionSpecification;
}

function shouldHideHighwayTunnelExpression(): maplibregl.ExpressionSpecification {
    return [
        'all',
        isTunnelExpression(),
        ['!', allowsFootOrBicycleExpression()],
    ] as maplibregl.ExpressionSpecification;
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
            ['case', isInformalExpression(), ['literal', [0.4, 4.2]], ['literal', [2.6, 2.8]]],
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
                    2.35 * scale,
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
                ['case', isInformalExpression(), 1.4 * scale, 0],
                ['case', ['>', numericWidth, 0.3], 0.35 * scale, 0],
                ['case', goodTrailVisibility, 0.25 * scale, 0],
                ['case', hasName, 0.2 * scale, 0],
            ],
        ],
    ] as maplibregl.ExpressionSpecification;
}

// Dedicated width expression for the dashed layer. All features in that layer
// are trail types, so we bypass the full 20-arm road-type match and call
// adjustedTrailWidthExpression directly — matching the visual output of
// highwayWidthExpression for trail types without evaluating the road-type arms.
function trailLineWidthExpression(scale = 2): maplibregl.ExpressionSpecification {
    const snowmobileWidthExpression = (width: number) =>
        [
            'case',
            hasSnowmobileTagExpression(),
            width,
            adjustedDashedTrailWidthExpression(width / 2.1),
        ] as maplibregl.ExpressionSpecification;

    return [
        'step',
        ['zoom'],
        snowmobileWidthExpression(1.15 * scale),
        9,
        snowmobileWidthExpression(1.45 * scale),
        11,
        snowmobileWidthExpression(1.8 * scale),
        12,
        snowmobileWidthExpression(2.1 * scale),
    ] as maplibregl.ExpressionSpecification;
}

function adjustedDashedTrailWidthExpression(scale = 1): maplibregl.ExpressionSpecification {
    return [
        'case',
        ['all', ['==', highwayTypeExpression(), 'path'], isInformalExpression()],
        adjustedTrailWidthExpression(scale * 1.18),
        adjustedTrailWidthExpression(scale),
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
    return [
        'step',
        ['zoom'],
        highwayWidthMatchExpression(scale * 0.35),
        9,
        highwayWidthMatchExpression(scale * 0.5),
        11,
        highwayWidthMatchExpression(scale * 0.75),
        12,
        highwayWidthMatchExpression(scale),
    ] as maplibregl.ExpressionSpecification;
}

function highwayCasingWidthExpression(): maplibregl.ExpressionSpecification {
    // zoom must be the input to the outermost step — camera expressions
    // cannot be nested inside data expressions like `match`.
    // step is cheaper than interpolate during zoom animation because it avoids
    // continuous floating-point blending between stops at every rendered frame.
    return [
        'step',
        ['zoom'],
        highwayWidthMatchExpression(1.1 * 0.35),
        9,
        highwayWidthMatchExpression(1.1 * 0.5),
        11,
        highwayWidthMatchExpression(1.1 * 0.75),
        12,
        highwayWidthMatchExpression(1.1),
    ] as maplibregl.ExpressionSpecification;
}

function lineStringFilter(): maplibregl.FilterSpecification {
    return ['==', ['geometry-type'], 'LineString'] as maplibregl.FilterSpecification;
}

/**
 * Filter for the casing layer: only solid (non-dashed) highway features.
 * Dashed highways (paths, tracks, etc.) have casing opacity 0 and are excluded
 * here to avoid processing them in the casing draw pass entirely.
 */
export function buildSolidHighwaysFilter(
    includeSnowmobileTagged = false
): maplibregl.FilterSpecification {
    return [
        'all',
        lineStringFilter(),
        visibleHighwayFilter(),
        ['!', shouldHideHighwayTunnelExpression()],
        ...(includeSnowmobileTagged ? ([['!', hasSnowmobileTagExpression()]] as const) : []),
        ['!', isMissingHighwayExpression()],
        ['!', isDashedHighwayExpression()],
    ] as maplibregl.FilterSpecification;
}

/**
 * Filter for the dashed line layer: only dashed (path/track/etc.) highway
 * features. Keeping dashed and solid highways in separate layers lets the solid
 * layer render with MapLibre's fast solid-line program instead of the much more
 * expensive SDF (dashed) program, which is a major zoom-performance win.
 */
export function buildDashedHighwaysFilter(
    includeSnowmobileTagged = false
): maplibregl.FilterSpecification {
    const dashedOrWinterSnowmobile = includeSnowmobileTagged
        ? [
              'any',
              hasSnowmobileTagExpression(),
              ['all', ['!', isMissingHighwayExpression()], isDashedHighwayExpression()],
          ]
        : ['all', ['!', isMissingHighwayExpression()], isDashedHighwayExpression()];

    return [
        'all',
        lineStringFilter(),
        visibleHighwayFilter(),
        ['!', shouldHideHighwayTunnelExpression()],
        dashedOrWinterSnowmobile,
    ] as maplibregl.FilterSpecification;
}

export function buildHighwaysNameLabelFilter(): maplibregl.FilterSpecification {
    return [
        'all',
        lineStringFilter(),
        ['!', shouldHideHighwayTunnelExpression()],
        ['!=', ['coalesce', ['get', 'name'], ''], ''],
    ] as maplibregl.FilterSpecification;
}

// Paint expression key used to store visit count via setFeatureState.
export const VISIT_COUNT_STATE_KEY = 'visitCount';

/**
 * Color expression for the base highway layers.
 * When showExplored is true, unvisited highways render near-black so the
 * colorful visited overlay stands out clearly. When false, surface/type colors.
 */
export function buildHighwaysBaseColorExpression(
    showExplored: boolean,
    highlightAccessRestrictions: AccessHighlightMode | null = null,
    highlightSnowmobile = false
): maplibregl.ExpressionSpecification {
    const defaultColor = showExplored ? '#000004' : highwayLineColorExpression();

    const colorWithSnowmobileHighlight = highlightSnowmobile
        ? (['case', hasSnowmobileTagExpression(), SNOWMOBILE_COLOR, defaultColor] as const)
        : defaultColor;

    if (highlightAccessRestrictions) {
        return [
            'case',
            accessRestrictedExpression(highlightAccessRestrictions),
            RESTRICTED_ACCESS_COLOR,
            colorWithSnowmobileHighlight,
        ] as maplibregl.ExpressionSpecification;
    }

    return colorWithSnowmobileHighlight as unknown as maplibregl.ExpressionSpecification;
}

/**
 * Color expression for the visited-path GeoJSON overlay layer.
 * Uses ['get', VISIT_COUNT_STATE_KEY] to read the visitCount property baked
 * into the GeoJSON features — no setFeatureState overhead on the vector source.
 */
export function buildVisitedHighwaysColorExpression(
    maxVisitCount = 500,
    highlightAccessRestrictions: AccessHighlightMode | null = null
): maplibregl.ExpressionSpecification {
    const maxVisitForScale = Math.max(1, maxVisitCount);
    const stopByVisitCount = new Map<number, string>();
    const colorStops = [
        { t: 0, color: '#000004' },
        { t: 0.22, color: '#3b0f70' },
        { t: 0.44, color: '#8c2981' },
        { t: 0.66, color: '#de4968' },
        { t: 0.84, color: '#fe9f6d' },
        { t: 1, color: '#fcfdbf' },
    ] as const;

    const logScale = Math.log1p(maxVisitForScale);
    for (const stop of colorStops) {
        const visitCount =
            maxVisitForScale <= 1
                ? 1
                : Math.max(
                      1,
                      Math.min(maxVisitForScale, Math.round(Math.expm1(logScale * stop.t)))
                  );
        stopByVisitCount.set(visitCount, stop.color);
    }
    stopByVisitCount.set(1, colorStops[2].color);
    stopByVisitCount.set(maxVisitForScale, colorStops[colorStops.length - 1].color);

    const interpolatedStops = [...stopByVisitCount.entries()].sort((a, b) => a[0] - b[0]);
    // All features in the visited GeoJSON source are visited (setData only
    // includes them), so we can use ['get'] directly without a case guard.
    const visitCountGet = ['get', VISIT_COUNT_STATE_KEY] as maplibregl.ExpressionSpecification;

    const baseExpression =
        interpolatedStops.length === 1
            ? (interpolatedStops[0][1] as unknown as maplibregl.ExpressionSpecification)
            : ([
                  'interpolate',
                  ['linear'],
                  visitCountGet,
                  ...interpolatedStops.flatMap(([visitCount, color]) => [visitCount, color]),
              ] as unknown as maplibregl.ExpressionSpecification);

    if (!highlightAccessRestrictions) {
        return baseExpression;
    }

    return [
        'case',
        accessRestrictedExpression(highlightAccessRestrictions),
        RESTRICTED_ACCESS_COLOR,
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
                promoteId: { [HIGHWAYS_VECTOR_SOURCE_LAYER]: 'osmId' },
            },
            [HIGHWAYS_VISITED_GEOJSON_SOURCE_ID]: {
                type: 'geojson',
                // Empty initially; refreshHighwaysData populates it after tiles load.
                data: { type: 'FeatureCollection', features: [] },
            },
        },
        layers: [
            {
                // Blurred solid halo under solid highways for satellite basemap legibility.
                id: HIGHWAYS_VECTOR_LAYER_IDS.baseLineHalo,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                filter: buildSolidHighwaysFilter(),
                layout: {
                    'line-cap': 'butt',
                    'line-join': 'bevel',
                },
                paint: {
                    'line-color': '#000000',
                    'line-width': highwayWidthExpression(3),
                    'line-blur': 5,
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        0.28,
                        14,
                        ['case', shouldHideHighZoomOnewayLineExpression(), 0, 0.28],
                    ],
                },
            },
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.baseCasing,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                filter: buildSolidHighwaysFilter(),
                layout: {
                    'line-cap': 'butt',
                    'line-join': 'bevel',
                },
                paint: {
                    'line-color': [
                        'case',
                        isBridgeExpression(),
                        '#000000',
                        highwayColorExpression({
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
                    ],
                    // No line-dasharray: this layer is filtered to solid
                    // (non-dashed) highways only, so a dash expression would
                    // always evaluate to solid yet still force MapLibre onto its
                    // slow SDF line program. Omitting it keeps the casing on the
                    // fast solid-line program.
                    'line-width': highwayCasingWidthExpression(),
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        0.95,
                        14,
                        ['case', shouldHideHighZoomOnewayLineExpression(), 0, 0.95],
                    ],
                },
            },
            {
                // Solid highways (roads): no dasharray, so MapLibre uses its
                // fast solid-line program instead of the slow SDF program.
                id: HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                filter: buildSolidHighwaysFilter(),
                layout: {
                    'line-cap': 'butt',
                    'line-join': 'bevel',
                },
                paint: {
                    'line-color': highwayLineColorExpression(),
                    'line-color-transition': VISITED_TRANSITION,
                    'line-width': highwayWidthExpression(0.9),
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        0.92,
                        14,
                        ['case', shouldHideHighZoomOnewayLineExpression(), 0, 0.92],
                    ],
                },
            },
            {
                // Separate blurred solid layer below dashed trails, so the halo
                // extends beyond the line without changing the trail styling.
                id: HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashedHalo,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                filter: buildDashedHighwaysFilter(),
                layout: {
                    'line-cap': 'butt',
                    'line-join': 'bevel',
                },
                paint: {
                    'line-color': '#000000',
                    'line-width': trailLineWidthExpression(3),
                    'line-blur': 5,
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        0.28,
                        14,
                        ['case', shouldHideHighZoomOnewayLineExpression(), 0, 0.28],
                    ],
                },
            },
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashedBridgeCasing,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                filter: [
                    'all',
                    buildDashedHighwaysFilter(),
                    isBridgeExpression(),
                ] as maplibregl.FilterSpecification,
                layout: {
                    'line-cap': 'butt',
                    'line-join': 'bevel',
                },
                paint: {
                    'line-color': '#000000',
                    'line-width': trailLineWidthExpression(1.25),
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        0.95,
                        14,
                        ['case', shouldHideHighZoomOnewayLineExpression(), 0, 0.95],
                    ],
                },
            },
            {
                // Dashed highways (paths/tracks/etc.): only these features pay
                // the cost of the data-driven dasharray / SDF line program.
                id: HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashed,
                type: 'line',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom,
                filter: buildDashedHighwaysFilter(),
                layout: {
                    'line-cap': 'butt',
                    'line-join': 'bevel',
                },
                paint: {
                    'line-color': highwayLineColorExpression(),
                    'line-color-transition': VISITED_TRANSITION,
                    'line-dasharray': [
                        'case',
                        hasSnowmobileTagExpression(),
                        ['literal', [10, 2]],
                        highwayDashArrayExpression(),
                    ],
                    'line-width': trailLineWidthExpression(0.9),
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        0.92,
                        14,
                        ['case', shouldHideHighZoomOnewayLineExpression(), 0, 0.92],
                    ],
                },
            },
            {
                // Visited-path overlay: rendered from a GeoJSON source containing
                // only the currently-visible visited features (with visitCount as
                // a property). Uses ['get', 'visitCount'] instead of feature-state,
                // so vector tile buffer builds have no per-feature state lookups.
                id: HIGHWAYS_VECTOR_LAYER_IDS.visitedLine,
                type: 'line',
                source: HIGHWAYS_VISITED_GEOJSON_SOURCE_ID,
                minzoom,
                filter: [
                    '!',
                    shouldHideHighwayTunnelExpression(),
                ] as maplibregl.FilterSpecification,
                layout: {
                    'line-cap': 'butt',
                    'line-join': 'bevel',
                },
                paint: {
                    'line-color': buildVisitedHighwaysColorExpression(),
                    'line-color-transition': VISITED_TRANSITION,
                    'line-width': highwayWidthExpression(0.9),
                    'line-opacity': [
                        'step',
                        ['zoom'],
                        0.92,
                        14,
                        ['case', shouldHideHighZoomOnewayLineExpression(), 0, 0.92],
                    ],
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
                    ['!', shouldHideHighwayTunnelExpression()],
                    isOnewayExpression(),
                    isOnewayPathLikeExpression(),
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
                    'text-color': highwayLineColorExpression(),
                    'text-opacity': 0.92,
                },
            },
            {
                id: HIGHWAYS_VECTOR_LAYER_IDS.nameLabel,
                type: 'symbol',
                source: HIGHWAYS_VECTOR_SOURCE_ID,
                'source-layer': HIGHWAYS_VECTOR_SOURCE_LAYER,
                minzoom: 14,
                filter: buildHighwaysNameLabelFilter(),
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
