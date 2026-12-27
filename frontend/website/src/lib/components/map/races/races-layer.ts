import { get } from 'svelte/store';
import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
import type { MapLayerEventManager } from '#lib/components/map/map-layer-event-manager.js';
import * as maplibregl from 'maplibre-gl';
import type { VectorTileSource } from 'maplibre-gl';
import { MapPopup, type PopupItem } from '#lib/components/map/map-popup.js';
import { raceDistanceMatchesFilters, raceFilters } from './races-filters';
import { updateVisibleMapBounds } from './visible-bounds-store';
import { settings } from '#lib/logic/settings.js';
import type { RaceFilters } from '#lib/logic/settings.js';
import { buildStartFeeConversionExpression } from '#lib/logic/currency.js';
import { raceRouteFillColorExpression } from './race-route-colors';
import {
    addRaceFeaturesToCache,
    racesCache,
    setActiveRaceProfileSource,
    type RaceProfileSource,
} from './races-store';
import {
    getOptionalString,
    getPreferredRacePopupItemIndex,
    resolveRaceProfileSource,
} from './race-profile-resolution';
import { hoveredPoint } from '#lib/logic/statistics.js';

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
export const RACES_PM_TILES_URL = 'https://m920s.tail59cad8.ts.net/tiles/trails.pmtiles';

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

/** Hover and the selected race share one visual language: category color, wider line. */
export function activeRaceLinePaint(): maplibregl.LineLayerSpecification['paint'] {
    return {
        'line-color': raceRouteFillColorExpression(),
        'line-width': raceLineWidthByZoom(RACE_LINE_WIDTH + RACE_LINE_HOVER_WIDTH_EXTRA),
        'line-opacity': RACE_LINE_OPACITY,
    };
}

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
const RACE_LABEL_PADDING = 4 as NonNullable<RaceSymbolLayout['text-padding']>;

/**
 * Symbol sort key prioritizing the flagship/longest distance and highest elevation
 * when multiple races share the same course or coordinates.
 * Lower numbers are drawn first and win collision priority in MapLibre.
 */
export const RACE_LABEL_SORT_KEY = [
    'let',
    'distStr',
    ['to-string', ['coalesce', ['get', 'distance'], '']],
    [
        'let',
        'spaceIdx',
        ['index-of', ' ', ['var', 'distStr']],
        [
            'let',
            'parsedDist',
            [
                'case',
                ['>', ['var', 'spaceIdx'], 0],
                ['to-number', ['slice', ['var', 'distStr'], 0, ['var', 'spaceIdx']], 0],
                ['to-number', ['var', 'distStr'], 0],
            ],
            [
                '-',
                0,
                [
                    '+',
                    ['*', ['var', 'parsedDist'], 10000],
                    ['to-number', ['coalesce', ['get', 'elevationGain'], 0], 0],
                ],
            ],
        ],
    ],
] as unknown as NonNullable<RaceSymbolLayout['symbol-sort-key']>;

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

/**
 * Race popups can page through multiple overlapping features by storing them in `items`
 * and tracking the currently shown entry with `itemIndex`.
 * This helper normalizes that index and falls back to the root popup item when no list exists.
 */
function getActivePopupItem<T>(popupItem: PopupItem<T> | null): PopupItem<T> | null {
    if (!popupItem) {
        return null;
    }

    if (!Array.isArray(popupItem.items) || popupItem.items.length === 0) {
        return popupItem;
    }

    const normalizedIndex = Math.min(
        Math.max(popupItem.itemIndex ?? 0, 0),
        popupItem.items.length - 1
    );
    return popupItem.items[normalizedIndex] ?? popupItem;
}

function getRaceItemsFromPopupItem(
    popupItem: PopupItem | null
): Array<RaceProfileSource & { _type: 'race' }> {
    return (
        popupItem?.items
            ?.map((item) => item.item)
            .filter(
                (item): item is RaceProfileSource & { _type: 'race' } => item?._type === 'race'
            ) ?? []
    );
}

function getRaceProfileSourceFromPopupItem(popupItem: PopupItem | null): RaceProfileSource | null {
    const activePopupItem = getActivePopupItem(popupItem);
    const activeRace = activePopupItem?.item;
    if (!activeRace || activeRace._type !== 'race') {
        return null;
    }

    return resolveRaceProfileSource(
        activeRace,
        getRaceItemsFromPopupItem(popupItem),
        get(racesCache).values()
    );
}

/**
 * The name currently marked on the map: the hovered race, or — when a popup is
 * pinned — the race in the popup. Keeping one source of truth means hovering a
 * race and selecting it look identical, and the selection survives mouseleave.
 */
export function resolveMarkedRaceName(
    popupItem: PopupItem | null,
    popupPinned: boolean,
    hoveredName: string
): string {
    const pinnedName = getRaceHighlightName(popupItem);
    if (popupPinned && pinnedName.length > 0) {
        return pinnedName;
    }
    return hoveredName;
}

/**
 * A 'close' event can fire while a popup is being re-added (MapLibre removes
 * the old popup first). Only clear the mark for a genuine close — never while
 * the popup is still pinned/open, or the selection visibly blinks off and on.
 */
export function shouldClearMarkOnClose(popupPinned: boolean): boolean {
    return !popupPinned;
}

export function getRaceHighlightName(popupItem: PopupItem | null): string {
    const activeItem = getActivePopupItem(popupItem)?.item;
    if (!activeItem || activeItem._type !== 'race') {
        return '';
    }

    const name = (activeItem as { name?: unknown }).name;
    return typeof name === 'string' ? name : '';
}

// =============================================================================
// Filter helpers (vector tiles)
// =============================================================================

function buildRaceFilterExpression(filters: RaceFilters, opts?: { distanceAllowIds?: string[] }) {
    const expression: unknown[] = ['all'];
    if (filters.raceTypes.length > 0) {
        expression.push([
            'any',
            ...filters.raceTypes.map((type) => [
                '!=',
                ['index-of', type, ['coalesce', ['get', 'raceType'], '']],
                -1,
            ]),
        ]);
    }
    if (filters.dateFrom) {
        expression.push(['>=', ['coalesce', ['get', 'date'], ''], filters.dateFrom]);
    }
    if (filters.dateTo) {
        expression.push(['<=', ['coalesce', ['get', 'date'], ''], filters.dateTo]);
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
            // Use an expression-mode "always false" to avoid legacy filter validation errors.
            expression.push([
                '==',
                ['geometry-type'],
                '__never__',
            ] as maplibregl.ExpressionSpecification);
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
    const conditions = (baseFilter as unknown[]).slice(1);
    return [
        'all',
        ...conditions,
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
    const conditions = (baseFilter as unknown[]).slice(1);
    return ['all', ...conditions, lineStringGeometryExpr()] as maplibregl.FilterSpecification;
}

function filteredPointFilter(
    baseFilter: maplibregl.FilterSpecification
): maplibregl.FilterSpecification {
    const conditions = (baseFilter as unknown[]).slice(1);
    return ['all', ...conditions, pointGeometryExpr()] as maplibregl.FilterSpecification;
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
    handleMouseMoveBinded = this.handleMouseMove.bind(this);
    handleMouseLeaveBinded = this.handleMouseLeave.bind(this);
    handlePopupCloseBinded = this.handlePopupClose.bind(this);
    private _selectedRaceKey: string | null = null;
    /** Cache key used to skip redundant applyRaceFilters calls on idle/sourcedata. */
    private _lastAppliedDistanceFilterKey: string | null = null;
    private readonly handleMoveEndBound = () => this.updateBounds();
    private readonly onRacesSourceDataBound = (e: maplibregl.MapSourceDataEvent) => {
        if (e.sourceId !== SOURCE_ID || !e.isSourceLoaded) return;
        try {
            const loaded = this.map.querySourceFeatures(SOURCE_ID, {
                sourceLayer: RACE_SOURCE_LAYER,
            }) as GeoJSON.Feature[];
            addRaceFeaturesToCache(loaded);
            const popupItem = get(this.popup.item);
            if (popupItem && this.popup.popup.isOpen()) {
                setActiveRaceProfileSource(this.getActiveRaceProfileSource(popupItem));
            }
        } catch {
            // Map not ready
        }
        const filters = get(raceFilters);
        if (filters.distanceMin == null && filters.distanceMax == null) return;
        // New tiles may bring new features into the allow-list; clear the cache so
        // the filter expression is rebuilt with the updated source feature set.
        this._lastAppliedDistanceFilterKey = null;
        try {
            this.applyRaceFilters(filters);
        } catch {
            // Map not ready
        }
    };
    private readonly onMapIdleBound = () => {
        const filters = get(raceFilters);
        if (filters.distanceMin == null && filters.distanceMax == null) return;
        // Skip if the distance bounds haven't changed since the last apply — MapLibre
        // already has the correct filter expression and idle fires on every pan/zoom.
        const key = `${filters.distanceMin}:${filters.distanceMax}`;
        if (key === this._lastAppliedDistanceFilterKey) return;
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
            // Every close path (map click, item=null, remove) goes through
            // MapPopup.hide(), so this is the reliable place to clear the mark.
            // The raw 'close' event is unreliable: MapLibre can fire it during a
            // re-add while the popup is still logically open.
            onHide: () => this.clearRaceMark(),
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
        this.unsubscribes.push(
            this.popup.item.subscribe((popupItem) => {
                setActiveRaceProfileSource(this.getActiveRaceProfileSource(popupItem));
                // Only mark while the popup is pinned/open. A closed popup keeps
                // its item in the store, so without the pinned check the mark
                // would come back — and could never clear on close.
                const name = resolveMarkedRaceName(popupItem, this.popup.pinned, '');
                this.setHighlight(name);
                this.setHover(name);
            })
        );

        for (const layerId of INTERACTIVE_LAYER_IDS) {
            this.layerEventManager.on('click', layerId, this.handleClickBinded, {
                blockInRoutingMode: true,
            });
            this.layerEventManager.on('mouseenter', layerId, this.handleMouseEnterBinded, {
                blockInRoutingMode: true,
            });
            this.layerEventManager.on('mousemove', layerId, this.handleMouseMoveBinded);
            this.layerEventManager.on('mouseleave', layerId, this.handleMouseLeaveBinded, {
                blockInRoutingMode: true,
            });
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
        setActiveRaceProfileSource(null);

        for (const layerId of INTERACTIVE_LAYER_IDS) {
            this.layerEventManager.off('click', layerId, this.handleClickBinded);
            this.layerEventManager.off('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.off('mousemove', layerId, this.handleMouseMoveBinded);
            this.layerEventManager.off('mouseleave', layerId, this.handleMouseLeaveBinded);
        }
        hoveredPoint.set(null);
        this._selectedRaceKey = null;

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
            paint: activeRaceLinePaint(),
        });

        addRaceLineLayerIfMissing(this.map, {
            id: LAYER_IDS.highlight,
            beforeId: LAYER_IDS.lines,
            filter: emptyNameLineSeedFilter(),
            paint: activeRaceLinePaint(),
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
        if (this.map.getLayer(LAYER_IDS.lines)) {
            this.map.setPaintProperty(LAYER_IDS.lines, 'line-color', color);
        }
        if (this.map.getLayer(LAYER_IDS.points)) {
            this.map.setPaintProperty(LAYER_IDS.points, 'circle-color', color);
        }
        if (this.map.getLayer(LAYER_IDS.pointsHit)) {
            this.map.setPaintProperty(LAYER_IDS.pointsHit, 'circle-color', color);
        }
        if (this.map.getLayer(LAYER_IDS.hover)) {
            this.map.setPaintProperty(LAYER_IDS.hover, 'line-color', color);
        }
        if (this.map.getLayer(LAYER_IDS.highlight)) {
            this.map.setPaintProperty(LAYER_IDS.highlight, 'line-color', color);
        }
        if (this.map.getLayer(LAYER_IDS.linesHit)) {
            this.map.setPaintProperty(LAYER_IDS.linesHit, 'line-color', color);
        }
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
                        'symbol-sort-key': RACE_LABEL_SORT_KEY,
                        'text-padding': RACE_LABEL_PADDING,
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
            'symbol-sort-key': RACE_LABEL_SORT_KEY,
            'text-padding': RACE_LABEL_PADDING,
            'text-allow-overlap': false,
            'text-ignore-placement': false,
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
                this.map.setLayoutProperty(LAYER_IDS.lineNameLabels, key, lineNameLayout[key]);
            }
            for (const key of Object.keys(
                RACE_LABEL_SYMBOL_PAINT
            ) as (keyof typeof RACE_LABEL_SYMBOL_PAINT)[]) {
                this.map.setPaintProperty(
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
        const distanceAllowIds =
            filters.distanceMin != null || filters.distanceMax != null
                ? this.collectDistanceMatchingIds(filters)
                : undefined;
        const baseFilter = buildRaceFilterExpression(filters, {
            distanceAllowIds,
        }) as maplibregl.FilterSpecification;
        const lineFilter = filteredLineStringWithDataFilter(baseFilter);
        const pointFilter = filteredPointFilter(baseFilter);
        const highlightName = resolveMarkedRaceName(get(this.popup.item), this.popup.pinned, '');
        const highlightFilter = filteredLineStringFilter(baseFilter, highlightName);

        setLayerFilterIfPresent(this.map, LAYER_IDS.linesOutline, lineFilter);
        setLayerFilterIfPresent(this.map, LAYER_IDS.lines, lineFilter);
        setLayerFilterIfPresent(this.map, LAYER_IDS.linesHit, lineFilter);
        setLayerFilterIfPresent(this.map, LAYER_IDS.lineNameLabels, lineFilter);
        setLayerFilterIfPresent(this.map, LAYER_IDS.points, pointFilter);
        setLayerFilterIfPresent(this.map, LAYER_IDS.pointsHit, pointFilter);
        setLayerFilterIfPresent(this.map, LAYER_IDS.pointLabels, pointFilter);
        setLayerFilterIfPresent(this.map, LAYER_IDS.hover, highlightFilter);
        setLayerFilterIfPresent(this.map, LAYER_IDS.highlight, highlightFilter);

        this._lastAppliedDistanceFilterKey =
            filters.distanceMin != null || filters.distanceMax != null
                ? `${filters.distanceMin}:${filters.distanceMax}`
                : null;
    }

    updateBounds() {
        const bounds = this.map.getBounds();
        updateVisibleMapBounds(bounds);
    }

    setVisibility(visible: boolean) {
        for (const layerId of Object.values(LAYER_IDS)) {
            if (this.map.getLayer(layerId)) {
                this.map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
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
                const name = getOptionalString(props.name);
                const website = getOptionalString(props.website);
                const gpx = getOptionalString(props.gpx);
                const distance = getOptionalString(props.distance);
                const country = getOptionalString(props.country);
                const lastScrapedUtc = getOptionalString(props.lastScrapedUtc);
                const date = getOptionalString(props.date);
                const raceType = getOptionalString(props.raceType);
                const image = getOptionalString(props.image);
                const logo = getOptionalString(props.logo);
                const startFee = getOptionalString(props.startFee);
                const currency = getOptionalString(props.currency);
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
                        featureId: feature.id ?? props.featureId,
                        name,
                        website,
                        gpx,
                        distance,
                        elevationGain: props.elevationGain,
                        country,
                        lastScrapedUtc,
                        date,
                        raceType,
                        geometryType,
                        linestring,
                        image,
                        logo,
                        isUtmb:
                            typeof website === 'string' && website.toLowerCase().includes('utmb'),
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
                        startFee,
                        currency,
                        itraPoints: props.itraPoints,
                        itraNationalLeague: props.itraNationalLeague,
                        x: props.x != null ? String(props.x) : undefined,
                        y: props.y != null ? String(props.y) : undefined,
                        zoom: props.zoom != null ? String(props.zoom) : undefined,
                    },
                };
            })
            .filter((item): item is { item: any } => item !== null);

        if (popupItems.length === 0) return;

        const firstFeature = features[0];
        const props = firstFeature.properties;
        this._selectedRaceKey = this.getRaceFeatureKey(firstFeature);
        if (props) {
            const featureId = String(firstFeature.id ?? props.name ?? '');
            this.setHighlight(props.name ?? featureId);
        }

        if (popupItems.length === 1) {
            this.popup.setItem(popupItems[0], { pinned: true });
        } else {
            const preferredIndex = getPreferredRacePopupItemIndex(
                popupItems,
                get(racesCache).values()
            );
            this.popup.setItem(
                {
                    item: popupItems[preferredIndex].item,
                    items: popupItems,
                    itemIndex: preferredIndex,
                },
                { pinned: true }
            );
        }
        // setItem() schedules show(), which positions the popup from the item's
        // coordinates. Calling addTo() here as well would remove/re-add the popup
        // and fire a spurious 'close' that briefly clears the mark (a "blink").
        (e.originalEvent as any).__mapLayerHandled = true;
    }

    handleMouseEnter(e: maplibregl.MapLayerMouseEvent) {
        this.map.getCanvas().style.cursor = 'pointer';
        const name = e.features?.[0]?.properties?.name;
        if (typeof name === 'string' && name.length > 0) {
            this.setHover(name);
        }
    }

    handleMouseMove(e: maplibregl.MapLayerMouseEvent) {
        if (!this._selectedRaceKey) {
            hoveredPoint.set(null);
            return;
        }
        const activeFeature = e.features?.[0];
        if (!activeFeature || this.getRaceFeatureKey(activeFeature) !== this._selectedRaceKey) {
            hoveredPoint.set(null);
            return;
        }
        hoveredPoint.set({
            lat: e.lngLat.lat,
            lon: e.lngLat.lng,
        });
    }

    handleMouseLeave() {
        this.map.getCanvas().style.cursor = '';
        // A pinned popup owns the mark while it is open: keep the exact same
        // hover styling on that race instead of clearing it on mouseleave.
        const pinnedName = resolveMarkedRaceName(get(this.popup.item), this.popup.pinned, '');
        if (pinnedName) {
            this.setHover(pinnedName);
        } else {
            this.clearHover();
        }
        hoveredPoint.set(null);
    }

    handlePopupClose() {
        // MapLibre also fires 'close' when re-adding a popup. Only a genuine
        // close (MapPopup.hide(), which sets pinned=false) clears the mark;
        // otherwise clicking a race blinks. onHide() is the primary clear path.
        if (!shouldClearMarkOnClose(this.popup.pinned)) return;
        this.clearRaceMark();
    }

    private clearRaceMark() {
        // The mark lives in both layers, so clear both.
        this.clearHover();
        this.clearHighlight();
        setActiveRaceProfileSource(null);
        hoveredPoint.set(null);
        this._selectedRaceKey = null;
    }

    private getActiveRaceProfileSource(popupItem: PopupItem | null): RaceProfileSource | null {
        return getRaceProfileSourceFromPopupItem(popupItem);
    }

    private getRaceFeatureKey(feature: maplibregl.MapGeoJSONFeature): string {
        return String(feature.id ?? feature.properties?.name ?? '');
    }
}
