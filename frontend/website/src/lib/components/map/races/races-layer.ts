import { get } from 'svelte/store';
import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
import type { MapLayerEventManager } from '$lib/components/map/map-layer-event-manager';
import maplibregl, { type VectorTileSource } from 'maplibre-gl';
import { MapPopup } from '$lib/components/map/map-popup';
import { raceDistanceMatchesFilters, raceFilters } from './races-filters';
import { updateVisibleMapBounds } from './visible-bounds-store';
import { settings } from '$lib/logic/settings';
import type { RaceFilters } from '$lib/logic/settings';
import { buildStartFeeConversionExpression } from '$lib/logic/currency';
import { raceRouteFillColorExpression } from './race-route-colors';

// =============================================================================
// Source & layer ids
// =============================================================================

const SOURCE_ID = 'races';
const LAYER_IDS = {
    /** Black casing drawn under `lines` for contrast on varied basemaps. */
    linesOutline: 'races-lines-outline',
    lines: 'races-lines',
    /** Invisible wide line for pointer / click targets (see `RACE_LINE_HIT_EXTRA_AT_MAX_ZOOM`). */
    linesHit: 'races-lines-hit',
    hover: 'races-hover',
    highlight: 'races-highlight',
    /** Names on LineString features (`line-center` + shared text style). */
    lineNameLabels: 'races-line-name-labels',
    points: 'races-points',
    /** Invisible larger circles for pointer / click targets (see `POINT_HIT_RADIUS_PAD_AT_MAX`). */
    pointsHit: 'races-points-hit',
    pointLabels: 'races-point-labels',
} as const;

/** Removed in favor of `lineNameLabels`; strip if still present from an older session. */
const LEGACY_RACE_LINE_LABEL_LAYER_ID = 'races-labels';

const RACE_SOURCE_LAYER = 'trails';
const RACES_PM_TILES_URL =
    'https://cosmoslocalstorage.blob.core.windows.net/race-tiles/production/trails.pmtiles';

// =============================================================================
// Line & point paint constants
// =============================================================================

/** Line width at zoom `RACE_GEOMETRY_ZOOM_HI` (matches point sizing at that zoom). */
const RACE_LINE_WIDTH = 5;
/** Extra width on the outline layer at high zoom (~1 px stroke per side vs `RACE_LINE_WIDTH`). */
const RACE_LINE_OUTLINE_EXTRA = 2;
/** Hover hit line is this many px wider than `RACE_LINE_WIDTH` at high zoom. */
const RACE_LINE_HOVER_WIDTH_EXTRA = 8;
/** Extra line width at zoom `RACE_GEOMETRY_ZOOM_HI` for invisible `linesHit` (pointer target). */
const RACE_LINE_HIT_EXTRA_AT_MAX_ZOOM = 10;
const RACE_LINE_OUTLINE_COLOR = '#000000';
const RACE_LINE_OPACITY = 0.7;

const HIGHLIGHT_LINE_COLOR = '#f43f5e';
const HIGHLIGHT_LINE_WIDTH = 6;
const HIGHLIGHT_LINE_OPACITY = 1;

const RACE_LINE_LAYOUT = {
    'line-cap': 'round' as const,
    'line-join': 'round' as const,
};

const POINT_CIRCLE_MAX_RADIUS = 7;
const POINT_CIRCLE_MIN_RADIUS = 1.5;
const POINT_CIRCLE_LOW_ZOOM_SCALE = 1 / 2;
const POINT_CIRCLE_STROKE_COLOR = '#000000';
const POINT_CIRCLE_MAX_STROKE_WIDTH = 1;
const POINT_CIRCLE_MIN_STROKE_WIDTH = 0.21;
/** Extra circle radius at high zoom for invisible `pointsHit` (pointer target). */
const POINT_HIT_RADIUS_PAD_AT_MAX = 6;

/** Same zoom stops as point `circle-radius` / `circle-stroke-width`. */
const RACE_GEOMETRY_ZOOM_LO = 4;
const RACE_GEOMETRY_ZOOM_HI = 12;
/** Thinner at low zoom, thicker at high zoom — same relative range as race points. */
const RACE_LINE_WIDTH_MIN_SCALE = POINT_CIRCLE_MIN_RADIUS / POINT_CIRCLE_MAX_RADIUS;

function raceLineWidthByZoom(maxWidth: number): maplibregl.ExpressionSpecification {
    const minWidth = maxWidth * RACE_LINE_WIDTH_MIN_SCALE;
    return [
        'interpolate',
        ['linear'],
        ['zoom'],
        RACE_GEOMETRY_ZOOM_LO,
        minWidth,
        RACE_GEOMETRY_ZOOM_HI,
        maxWidth,
    ] as maplibregl.ExpressionSpecification;
}

// =============================================================================
// Label typography (symbol layers)
// =============================================================================

const RACE_LABEL_TEXT_COLOR = '#0f172a';
const RACE_LABEL_HALO_COLOR = 'rgba(255, 255, 255, 0.96)';
const RACE_LABEL_TEXT_FONT = ['Noto Sans Regular'] as const;
const RACE_LABEL_MIN_ZOOM = 6.7;
const RACE_POINT_HIT_MIN_ZOOM = 6;

type RaceSymbolLayout = NonNullable<
    Extract<maplibregl.LayerSpecification, { type: 'symbol' }>['layout']
>;

const RACE_LABEL_MAX_CHARS = 24;
const RACE_LABEL_TEXT_FIELD = [
    'let',
    'raceName',
    ['coalesce', ['get', 'name'], ''],
    [
        'case',
        ['>', ['length', ['var', 'raceName']], RACE_LABEL_MAX_CHARS],
        ['concat', ['slice', ['var', 'raceName'], 0, RACE_LABEL_MAX_CHARS - 3], '...'],
        ['var', 'raceName'],
    ],
] as unknown as NonNullable<RaceSymbolLayout['text-field']>;
const RACE_LABEL_TEXT_SIZE = [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    8,
    14,
    14,
] as unknown as NonNullable<RaceSymbolLayout['text-size']>;
const RACE_LABEL_TEXT_MAX_WIDTH = 100 as NonNullable<RaceSymbolLayout['text-max-width']>;

const RACE_LABEL_SYMBOL_PAINT = {
    'text-color': RACE_LABEL_TEXT_COLOR,
    'text-halo-color': RACE_LABEL_HALO_COLOR,
    'text-halo-width': 1.25,
    'text-halo-blur': 0.35,
} satisfies NonNullable<maplibregl.SymbolLayerSpecification['paint']>;

const RACE_LABEL_VIEWPORT_TEXT_LAYOUT = {
    'text-pitch-alignment': 'viewport' as const,
    'text-rotation-alignment': 'viewport' as const,
};

// =============================================================================
// Filter helpers (vector tiles)
// =============================================================================

function buildRaceFilterExpression(filters: RaceFilters, opts?: { distanceAllowIds?: string[] }) {
    const expression: unknown[] = ['all'];
    if (filters.raceTypes.length > 0) {
        expression.push([
            'any',
            ...filters.raceTypes.map((type) => ['!=', ['index-of', type, ['get', 'raceType']], -1]),
        ]);
    }
    if (filters.dateFrom) {
        expression.push(['>=', ['get', 'date'], filters.dateFrom]);
    }
    if (filters.dateTo) {
        expression.push(['<=', ['get', 'date'], filters.dateTo]);
    }
    if (filters.distanceMin != null || filters.distanceMax != null) {
        const ids = opts?.distanceAllowIds ?? [];
        if (ids.length > 0) {
            // Style-spec $id equality is type-strict; keep string keys aligned with collection.
            const keys = [...new Set(ids)].sort();
            expression.push([
                'in',
                ['to-string', ['coalesce', ['get', 'featureId'], ['id']]],
                ['literal', keys],
            ] as maplibregl.ExpressionSpecification);
        } else {
            expression.push(['==', 1, 0]);
        }
    }
    if (filters.elevationMin != null) {
        expression.push(['>=', ['to-number', ['get', 'elevationGain']], filters.elevationMin]);
    }
    if (filters.elevationMax != null) {
        expression.push(['<=', ['to-number', ['get', 'elevationGain']], filters.elevationMax]);
    }
    if (filters.minStones != null) {
        expression.push(['>=', ['to-number', ['get', 'runningStones']], filters.minStones]);
    }
    if (filters.minItraPoints != null) {
        expression.push(['>=', ['to-number', ['get', 'itraPoints']], filters.minItraPoints]);
    }
    if (filters.maxFee != null) {
        const userCurrency = get(settings.currency);
        const convertedFee = buildStartFeeConversionExpression(userCurrency);
        expression.push(['<=', convertedFee, filters.maxFee]);
    }
    return expression;
}

function lineStringGeometryExpr(): maplibregl.ExpressionSpecification {
    return ['==', ['geometry-type'], 'LineString'];
}

function pointGeometryExpr(): maplibregl.ExpressionSpecification {
    return ['==', ['geometry-type'], 'Point'];
}

/** Base + geometry + optional `name` match (empty string = no row / hidden interaction layer). */
function filteredLineStringFilter(
    baseFilter: maplibregl.FilterSpecification,
    name: string
): maplibregl.FilterSpecification {
    return [
        'all',
        baseFilter,
        lineStringGeometryExpr(),
        ['==', ['get', 'name'], name],
    ] as maplibregl.FilterSpecification;
}

/** Initial filter for hover/highlight before `applyRaceFilters` runs (no catalog constraints yet). */
function emptyNameLineSeedFilter(): maplibregl.FilterSpecification {
    return ['all', lineStringGeometryExpr(), ['==', ['get', 'name'], '']];
}

function filteredLineStringWithDataFilter(
    baseFilter: maplibregl.FilterSpecification
): maplibregl.FilterSpecification {
    return ['all', baseFilter, lineStringGeometryExpr()] as maplibregl.FilterSpecification;
}

function filteredPointFilter(
    baseFilter: maplibregl.FilterSpecification
): maplibregl.FilterSpecification {
    return ['all', baseFilter, pointGeometryExpr()] as maplibregl.FilterSpecification;
}

// =============================================================================
// MapLibre layer helpers
// =============================================================================

type RaceLinePaint = NonNullable<maplibregl.LineLayerSpecification['paint']>;

function addRaceLineLayerIfMissing(
    map: maplibregl.Map,
    options: {
        id: string;
        beforeId: string;
        filter: maplibregl.FilterSpecification;
        paint: RaceLinePaint;
    }
) {
    const { id, beforeId, filter, paint } = options;
    if (map.getLayer(id)) return;
    map.addLayer(
        {
            id,
            type: 'line',
            source: SOURCE_ID,
            'source-layer': RACE_SOURCE_LAYER,
            filter,
            layout: RACE_LINE_LAYOUT,
            paint,
        },
        beforeId
    );
}

function setLayerFilterIfPresent(
    map: maplibregl.Map,
    layerId: string,
    filter: maplibregl.FilterSpecification
) {
    if (map.getLayer(layerId)) {
        map.setFilter(layerId, filter);
    }
}

function stableStringify(value: unknown): string {
    if (Array.isArray(value)) {
        return `[${value.map((item) => stableStringify(item)).join(',')}]`;
    }
    if (value && typeof value === 'object') {
        return `{${Object.entries(value as Record<string, unknown>)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([key, nestedValue]) => `${JSON.stringify(key)}:${stableStringify(nestedValue)}`)
            .join(',')}}`;
    }
    return JSON.stringify(value);
}

/** Pointer events use hit layers so targets are wider than visible geometry. */
const INTERACTIVE_LAYER_IDS = [LAYER_IDS.linesHit, LAYER_IDS.pointsHit] as const;

// =============================================================================
// RacesLayer
// =============================================================================

export class RacesLayer {
    map: maplibregl.Map;
    layerEventManager: MapLayerEventManager;
    popup: MapPopup;

    unsubscribes: (() => void)[] = [];
    updateBinded = this.update.bind(this);
    handleClickBinded = this.handleClick.bind(this);
    handleMouseEnterBinded = this.handleMouseEnter.bind(this);
    handleMouseLeaveBinded = this.handleMouseLeave.bind(this);
    handlePopupCloseBinded = this.handlePopupClose.bind(this);
    private readonly handleMoveEndBound = () => this.updateBounds();
    private sourceRevision = 0;
    private lastAppliedRaceFilterKey: string | null = null;
    private lastAppliedRaceFilterSourceRevision = -1;
    private readonly lastAppliedLayerFilters = new Map<string, string>();
    private readonly lastAppliedPaintProperties = new Map<string, string>();
    private readonly lastAppliedLayoutProperties = new Map<string, string>();
    private lastVisibility: 'visible' | 'none' | null = null;
    private lastRaceColorKey: string | null = null;
    private readonly onRacesSourceDataBound = (e: maplibregl.MapSourceDataEvent) => {
        if (e.sourceId !== SOURCE_ID || !e.isSourceLoaded) return;
        this.sourceRevision += 1;
        const filters = get(raceFilters);
        if (filters.distanceMin == null && filters.distanceMax == null) return;
        try {
            this.applyRaceFilters(filters);
        } catch {
            // Map not ready
        }
    };
    private readonly onMapIdleBound = () => {
        const filters = get(raceFilters);
        if (filters.distanceMin == null && filters.distanceMax == null) return;
        try {
            this.applyRaceFilters(filters);
        } catch {
            // Map not ready
        }
    };

    constructor(map: maplibregl.Map, layerEventManager: MapLayerEventManager) {
        this.map = map;
        this.layerEventManager = layerEventManager;
        this.popup = new MapPopup(map, {
            closeButton: false,
            focusAfterOpen: false,
            maxWidth: 'none',
            offset: 10,
            hideOnMouseMove: false,
        });
    }

    // --- Lifecycle ----------------------------------------------------------------

    add() {
        this.map.on('moveend', this.handleMoveEndBound);
        this.map.on('sourcedata', this.onRacesSourceDataBound);
        this.map.on('idle', this.onMapIdleBound);
        this.updateBounds();
        this.map.on('style.load', this.updateBinded);
        this.unsubscribes.push(settings.showRaces.subscribe(this.updateBinded));
        this.unsubscribes.push(raceFilters.subscribe(this.updateBinded));

        for (const layerId of INTERACTIVE_LAYER_IDS) {
            this.layerEventManager.on('click', layerId, this.handleClickBinded);
            this.layerEventManager.on('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.on('mouseleave', layerId, this.handleMouseLeaveBinded);
        }

        this.popup.popup.on('close', this.handlePopupCloseBinded);

        this.update();
    }

    remove() {
        this.map.off('moveend', this.handleMoveEndBound);
        this.map.off('sourcedata', this.onRacesSourceDataBound);
        this.map.off('idle', this.onMapIdleBound);
        this.map.off('style.load', this.updateBinded);
        this.popup.popup.off('close', this.handlePopupCloseBinded);
        this.unsubscribes.forEach((u) => u());
        this.unsubscribes = [];

        for (const layerId of INTERACTIVE_LAYER_IDS) {
            this.layerEventManager.off('click', layerId, this.handleClickBinded);
            this.layerEventManager.off('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.off('mouseleave', layerId, this.handleMouseLeaveBinded);
        }

        try {
            if (this.map.getLayer(LEGACY_RACE_LINE_LABEL_LAYER_ID)) {
                this.map.removeLayer(LEGACY_RACE_LINE_LABEL_LAYER_ID);
            }
            for (const id of Object.values(LAYER_IDS)) {
                if (this.map.getLayer(id)) this.map.removeLayer(id);
            }
            if (this.map.getSource(SOURCE_ID)) this.map.removeSource(SOURCE_ID);
        } catch {
            // Map may be gone
        }
    }

    update() {
        const showRaces = get(settings.showRaces);
        const filters = get(raceFilters);

        try {
            this.setSource();
            this.ensureLineStackLayers();
            this.setPointLayer();
            this.setPointLabelLayer();
            this.setPointHitLayer();
            this.setLineNameLabelLayer();
            this.applyRaceFilters(filters);
            this.syncRaceGeometryColors();
            this.setVisibility(showRaces);
        } catch {
            // Map not ready
        }
    }

    private setLayerFilterIfChanged(layerId: string, filter: maplibregl.FilterSpecification) {
        if (!this.map.getLayer(layerId)) return;
        const filterKey = stableStringify(filter);
        if (this.lastAppliedLayerFilters.get(layerId) === filterKey) return;
        setLayerFilterIfPresent(this.map, layerId, filter);
        this.lastAppliedLayerFilters.set(layerId, filterKey);
    }

    private setPaintPropertyIfChanged(layerId: string, property: string, value: unknown) {
        if (!this.map.getLayer(layerId)) return;
        const cacheKey = `${layerId}:${property}`;
        const serializedValue = stableStringify(value);
        if (this.lastAppliedPaintProperties.get(cacheKey) === serializedValue) return;
        this.map.setPaintProperty(layerId, property, value as any);
        this.lastAppliedPaintProperties.set(cacheKey, serializedValue);
    }

    private setLayoutPropertyIfChanged(layerId: string, property: string, value: unknown) {
        if (!this.map.getLayer(layerId)) return;
        const cacheKey = `${layerId}:${property}`;
        const serializedValue = stableStringify(value);
        if (this.lastAppliedLayoutProperties.get(cacheKey) === serializedValue) return;
        this.map.setLayoutProperty(layerId, property, value as any);
        this.lastAppliedLayoutProperties.set(cacheKey, serializedValue);
    }

    // --- Vector source ------------------------------------------------------------

    setSource() {
        const source = this.map.getSource(SOURCE_ID) as VectorTileSource | undefined;
        if (!source) {
            this.map.addSource(SOURCE_ID, {
                type: 'vector',
                url: `pmtiles://${RACES_PM_TILES_URL}`,
                promoteId: { [RACE_SOURCE_LAYER]: 'featureId' },
            });
        }
    }

    // --- Line stack (outline, data, hover, highlight) ---------------------------

    private ensureLineStackLayers() {
        const lineStringFilter: maplibregl.FilterSpecification = ['all', lineStringGeometryExpr()];

        addRaceLineLayerIfMissing(this.map, {
            id: LAYER_IDS.linesOutline,
            beforeId: ANCHOR_LAYER_KEY.overpass,
            filter: lineStringFilter,
            paint: {
                'line-color': RACE_LINE_OUTLINE_COLOR,
                'line-width': raceLineWidthByZoom(RACE_LINE_WIDTH + RACE_LINE_OUTLINE_EXTRA),
                'line-opacity': RACE_LINE_OPACITY,
            },
        });

        addRaceLineLayerIfMissing(this.map, {
            id: LAYER_IDS.lines,
            beforeId: ANCHOR_LAYER_KEY.overpass,
            filter: lineStringFilter,
            paint: {
                'line-color': raceRouteFillColorExpression(),
                'line-width': raceLineWidthByZoom(RACE_LINE_WIDTH),
                'line-opacity': RACE_LINE_OPACITY,
            },
        });

        addRaceLineLayerIfMissing(this.map, {
            id: LAYER_IDS.hover,
            beforeId: LAYER_IDS.lines,
            filter: emptyNameLineSeedFilter(),
            paint: {
                'line-color': raceRouteFillColorExpression(),
                'line-width': raceLineWidthByZoom(RACE_LINE_WIDTH + RACE_LINE_HOVER_WIDTH_EXTRA),
                'line-opacity': RACE_LINE_OPACITY,
            },
        });

        addRaceLineLayerIfMissing(this.map, {
            id: LAYER_IDS.highlight,
            beforeId: ANCHOR_LAYER_KEY.overpass,
            filter: emptyNameLineSeedFilter(),
            paint: {
                'line-color': HIGHLIGHT_LINE_COLOR,
                'line-width': raceLineWidthByZoom(HIGHLIGHT_LINE_WIDTH),
                'line-opacity': HIGHLIGHT_LINE_OPACITY,
            },
        });

        // Wider than `lines` but fully transparent — MapLayerEventManager queries this layer for hits.
        addRaceLineLayerIfMissing(this.map, {
            id: LAYER_IDS.linesHit,
            beforeId: LAYER_IDS.highlight,
            filter: lineStringFilter,
            paint: {
                'line-color': '#000000',
                'line-width': raceLineWidthByZoom(
                    RACE_LINE_WIDTH + RACE_LINE_HIT_EXTRA_AT_MAX_ZOOM
                ),
                'line-opacity': 0,
            },
        });
    }

    private setLineInteractionFilter(layerId: string, name: string) {
        const filters = get(raceFilters);
        const distanceAllowIds =
            filters.distanceMin != null || filters.distanceMax != null
                ? this.collectDistanceMatchingIds(filters)
                : undefined;
        const base = buildRaceFilterExpression(filters, {
            distanceAllowIds,
        }) as maplibregl.FilterSpecification;
        setLayerFilterIfPresent(this.map, layerId, filteredLineStringFilter(base, name));
    }

    setHover(name: string) {
        this.setLineInteractionFilter(LAYER_IDS.hover, name);
    }

    clearHover() {
        this.setLineInteractionFilter(LAYER_IDS.hover, '');
    }

    setHighlight(name: string) {
        this.setLineInteractionFilter(LAYER_IDS.highlight, name);
    }

    clearHighlight() {
        this.setLineInteractionFilter(LAYER_IDS.highlight, '');
    }

    /** Keep category colors in sync when the style or this code changes (layers may already exist). */
    syncRaceGeometryColors() {
        const color = raceRouteFillColorExpression();
        const colorKey = stableStringify(color);
        if (this.lastRaceColorKey === colorKey) return;
        this.lastRaceColorKey = colorKey;
        this.setPaintPropertyIfChanged(LAYER_IDS.lines, 'line-color', color);
        this.setPaintPropertyIfChanged(LAYER_IDS.points, 'circle-color', color);
        this.setPaintPropertyIfChanged(LAYER_IDS.pointsHit, 'circle-color', color);
        this.setPaintPropertyIfChanged(LAYER_IDS.hover, 'line-color', color);
        this.setPaintPropertyIfChanged(LAYER_IDS.linesHit, 'line-color', color);
    }

    // --- Points & labels ----------------------------------------------------------

    setPointLayer() {
        if (!this.map.getLayer(LAYER_IDS.points)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.points,
                    type: 'circle',
                    source: SOURCE_ID,
                    'source-layer': RACE_SOURCE_LAYER,
                    filter: pointGeometryExpr(),
                    paint: {
                        'circle-radius': [
                            'interpolate',
                            ['linear'],
                            ['zoom'],
                            RACE_GEOMETRY_ZOOM_LO,
                            POINT_CIRCLE_MIN_RADIUS * POINT_CIRCLE_LOW_ZOOM_SCALE,
                            RACE_GEOMETRY_ZOOM_HI,
                            POINT_CIRCLE_MAX_RADIUS,
                        ],
                        'circle-color': raceRouteFillColorExpression(),
                        'circle-stroke-color': POINT_CIRCLE_STROKE_COLOR,
                        'circle-stroke-width': [
                            'interpolate',
                            ['linear'],
                            ['zoom'],
                            RACE_GEOMETRY_ZOOM_LO,
                            POINT_CIRCLE_MIN_STROKE_WIDTH,
                            RACE_GEOMETRY_ZOOM_HI,
                            POINT_CIRCLE_MAX_STROKE_WIDTH,
                        ],
                        'circle-opacity': 0.85,
                    },
                },
                ANCHOR_LAYER_KEY.overpass
            );
        }
    }

    setPointHitLayer() {
        if (!this.map.getLayer(LAYER_IDS.pointsHit)) {
            const padMin = POINT_HIT_RADIUS_PAD_AT_MAX * RACE_LINE_WIDTH_MIN_SCALE;
            this.map.addLayer(
                {
                    id: LAYER_IDS.pointsHit,
                    type: 'circle',
                    source: SOURCE_ID,
                    'source-layer': RACE_SOURCE_LAYER,
                    minzoom: RACE_POINT_HIT_MIN_ZOOM,
                    filter: pointGeometryExpr(),
                    paint: {
                        'circle-radius': [
                            'interpolate',
                            ['linear'],
                            ['zoom'],
                            RACE_GEOMETRY_ZOOM_LO,
                            POINT_CIRCLE_MIN_RADIUS + padMin,
                            RACE_GEOMETRY_ZOOM_HI,
                            POINT_CIRCLE_MAX_RADIUS + POINT_HIT_RADIUS_PAD_AT_MAX,
                        ],
                        'circle-color': raceRouteFillColorExpression(),
                        'circle-opacity': 0,
                        'circle-stroke-width': 0,
                    },
                },
                LAYER_IDS.pointLabels
            );
        }
    }

    setPointLabelLayer() {
        if (!this.map.getLayer(LAYER_IDS.pointLabels)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.pointLabels,
                    type: 'symbol',
                    source: SOURCE_ID,
                    'source-layer': RACE_SOURCE_LAYER,
                    minzoom: RACE_LABEL_MIN_ZOOM,
                    filter: pointGeometryExpr(),
                    layout: {
                        'text-field': RACE_LABEL_TEXT_FIELD,
                        'text-size': RACE_LABEL_TEXT_SIZE,
                        'text-max-width': RACE_LABEL_TEXT_MAX_WIDTH,
                        'text-font': [...RACE_LABEL_TEXT_FONT],
                        'text-offset': [0, 1.2],
                        'text-anchor': 'top',
                        ...RACE_LABEL_VIEWPORT_TEXT_LAYOUT,
                        'text-allow-overlap': false,
                        'text-ignore-placement': false,
                        'text-optional': true,
                    },
                    paint: RACE_LABEL_SYMBOL_PAINT,
                },
                ANCHOR_LAYER_KEY.overpass
            );
        }
    }

    setLineNameLabelLayer() {
        if (this.map.getLayer(LEGACY_RACE_LINE_LABEL_LAYER_ID)) {
            this.map.removeLayer(LEGACY_RACE_LINE_LABEL_LAYER_ID);
        }
        const beforeId = this.map.getLayer(LAYER_IDS.pointLabels)
            ? LAYER_IDS.pointLabels
            : LAYER_IDS.points;

        const lineNameLayout = {
            'symbol-placement': 'line-center' as const,
            'text-field': RACE_LABEL_TEXT_FIELD,
            'text-size': RACE_LABEL_TEXT_SIZE,
            'text-max-width': RACE_LABEL_TEXT_MAX_WIDTH,
            'text-font': [...RACE_LABEL_TEXT_FONT],
            'text-allow-overlap': false,
            'text-ignore-placement': true,
            'text-optional': true,
            ...RACE_LABEL_VIEWPORT_TEXT_LAYOUT,
            'text-max-angle': 360,
        } satisfies NonNullable<maplibregl.SymbolLayerSpecification['layout']>;

        const spec: maplibregl.LayerSpecification = {
            id: LAYER_IDS.lineNameLabels,
            type: 'symbol',
            source: SOURCE_ID,
            'source-layer': RACE_SOURCE_LAYER,
            minzoom: RACE_LABEL_MIN_ZOOM,
            filter: lineStringGeometryExpr(),
            layout: lineNameLayout,
            paint: RACE_LABEL_SYMBOL_PAINT,
        };

        if (this.map.getLayer(LAYER_IDS.lineNameLabels)) {
            this.map.moveLayer(LAYER_IDS.lineNameLabels, beforeId);
            for (const key of Object.keys(lineNameLayout) as (keyof typeof lineNameLayout)[]) {
                this.setLayoutPropertyIfChanged(LAYER_IDS.lineNameLabels, key, lineNameLayout[key]);
            }
            for (const key of Object.keys(
                RACE_LABEL_SYMBOL_PAINT
            ) as (keyof typeof RACE_LABEL_SYMBOL_PAINT)[]) {
                this.setPaintPropertyIfChanged(
                    LAYER_IDS.lineNameLabels,
                    key,
                    RACE_LABEL_SYMBOL_PAINT[key]
                );
            }
            return;
        }

        this.map.addLayer(spec, beforeId);
    }

    // --- Filters & visibility -----------------------------------------------------

    private collectDistanceMatchingIds(filters: RaceFilters): string[] {
        const ids = new Set<string>();
        if (!this.map.getSource(SOURCE_ID)) return [];
        try {
            for (const f of this.map.querySourceFeatures(SOURCE_ID, {
                sourceLayer: RACE_SOURCE_LAYER,
            })) {
                const raw = f.properties?.featureId ?? f.id;
                if (raw === undefined || raw === null) continue;
                if (!raceDistanceMatchesFilters(f.properties?.distance, filters)) continue;
                ids.add(String(raw));
            }
        } catch {
            return [];
        }
        return Array.from(ids);
    }

    applyRaceFilters(filters: RaceFilters) {
        const filterKey = stableStringify(filters);
        if (
            this.lastAppliedRaceFilterKey === filterKey &&
            this.lastAppliedRaceFilterSourceRevision === this.sourceRevision
        ) {
            return;
        }

        const distanceAllowIds =
            filters.distanceMin != null || filters.distanceMax != null
                ? this.collectDistanceMatchingIds(filters)
                : undefined;
        const baseFilter = buildRaceFilterExpression(filters, {
            distanceAllowIds,
        }) as maplibregl.FilterSpecification;
        const lineFilter = filteredLineStringWithDataFilter(baseFilter);
        const pointFilter = filteredPointFilter(baseFilter);
        const hiddenInteraction = filteredLineStringFilter(baseFilter, '');

        this.setLayerFilterIfChanged(LAYER_IDS.linesOutline, lineFilter);
        this.setLayerFilterIfChanged(LAYER_IDS.lines, lineFilter);
        this.setLayerFilterIfChanged(LAYER_IDS.linesHit, lineFilter);
        this.setLayerFilterIfChanged(LAYER_IDS.lineNameLabels, lineFilter);
        this.setLayerFilterIfChanged(LAYER_IDS.points, pointFilter);
        this.setLayerFilterIfChanged(LAYER_IDS.pointsHit, pointFilter);
        this.setLayerFilterIfChanged(LAYER_IDS.pointLabels, pointFilter);
        this.setLayerFilterIfChanged(LAYER_IDS.hover, hiddenInteraction);
        this.setLayerFilterIfChanged(LAYER_IDS.highlight, hiddenInteraction);

        this.lastAppliedRaceFilterKey = filterKey;
        this.lastAppliedRaceFilterSourceRevision = this.sourceRevision;
    }

    updateBounds() {
        const bounds = this.map.getBounds();
        updateVisibleMapBounds(bounds);
    }

    setVisibility(visible: boolean) {
        const nextVisibility = visible ? 'visible' : 'none';
        if (this.lastVisibility === nextVisibility) return;
        this.lastVisibility = nextVisibility;
        for (const layerId of Object.values(LAYER_IDS)) {
            if (this.map.getLayer(layerId)) {
                this.setLayoutPropertyIfChanged(layerId, 'visibility', nextVisibility);
            }
        }
    }

    // --- Pointer & popup ----------------------------------------------------------

    handleClick(e: maplibregl.MapLayerMouseEvent) {
        const features = e.features ?? [];
        if (features.length === 0) return;

        const popupItems = features
            .map((feature) => {
                const props = feature.properties;
                if (!props) return null;
                const geometry = feature.geometry;
                const geometryType =
                    geometry?.type === 'LineString' || geometry?.type === 'Point'
                        ? (geometry.type as 'LineString' | 'Point')
                        : undefined;
                const linestring =
                    geometry?.type === 'LineString'
                        ? (geometry as GeoJSON.LineString).coordinates
                        : undefined;
                return {
                    item: {
                        _type: 'race',
                        name: props.name,
                        website: props.website,
                        gpx: props.gpx,
                        distance: props.distance,
                        elevationGain: props.elevationGain,
                        country: props.country,
                        lastScrapedUtc: props.lastScrapedUtc,
                        date: props.date,
                        raceType: props.raceType,
                        geometryType,
                        linestring,
                        image: props.image,
                        logo: props.logo,
                        isUtmb:
                            typeof props.website === 'string' &&
                            props.website.toLowerCase().includes('utmb'),
                        runningStones:
                            props.runningStones != null ? Number(props.runningStones) : undefined,
                        registrationOpen:
                            props.registrationOpen != null
                                ? props.registrationOpen === true ||
                                  props.registrationOpen === 'true'
                                : undefined,
                        lng: e.lngLat.lng,
                        lat: e.lngLat.lat,
                        lon: e.lngLat.lng,
                        startFee: props.startFee,
                        currency: props.currency,
                        itraPoints: props.itraPoints,
                        itraNationalLeague: props.itraNationalLeague,
                    },
                };
            })
            .filter((item): item is { item: any } => item !== null);

        if (popupItems.length === 0) return;

        const firstFeature = features[0];
        const props = firstFeature.properties;
        if (props) {
            const featureId = String(firstFeature.id ?? props.name ?? '');
            this.setHighlight(props.name ?? featureId);
        }

        if (popupItems.length === 1) {
            this.popup.setItem(popupItems[0], { pinned: true });
        } else {
            this.popup.setItem(
                {
                    item: popupItems[0].item,
                    items: popupItems,
                    itemIndex: 0,
                },
                { pinned: true }
            );
        }
        this.popup.popup.setLngLat(e.lngLat).addTo(this.map);
        (e.originalEvent as any).__mapLayerConsumed = true;
    }

    handleMouseEnter(e: maplibregl.MapLayerMouseEvent) {
        this.map.getCanvas().style.cursor = 'pointer';
        const name = e.features?.[0]?.properties?.name;
        if (name) this.setHover(name);
    }

    handleMouseLeave() {
        this.map.getCanvas().style.cursor = '';
        this.clearHover();
    }

    handlePopupClose() {
        this.clearHighlight();
    }
}
