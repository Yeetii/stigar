import { get } from 'svelte/store';
import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
import type { MapLayerEventManager } from '$lib/components/map/map-layer-event-manager';
import maplibregl, { type VectorTileSource } from 'maplibre-gl';
import { MapPopup } from '$lib/components/map/map-popup';
import { raceFilters } from './races-filters';
import { updateVisibleMapBounds } from './visible-bounds-store';
import { settings } from '$lib/logic/settings';
import type { RaceFilters } from '$lib/logic/settings';
import { buildStartFeeConversionExpression } from '$lib/logic/currency';
import { raceRouteFillColorExpression } from './race-route-colors';

const SOURCE_ID = 'races';
const LAYER_IDS = {
    lines: 'races-lines',
    hover: 'races-hover',
    highlight: 'races-highlight',
    /** Names on LineString features (`line-center` + shared text style). */
    lineNameLabels: 'races-line-name-labels',
    points: 'races-points',
    pointLabels: 'races-point-labels',
} as const;

/** Removed in favor of `lineNameLabels`; strip if still present from an older session. */
const LEGACY_RACE_LINE_LABEL_LAYER_ID = 'races-labels';

const RACE_LINE_WIDTH = 3;
const RACE_LINE_OPACITY = 0.7;
const HIGHLIGHT_LINE_COLOR = '#f43f5e';
const HIGHLIGHT_LINE_WIDTH = 6;
const HIGHLIGHT_LINE_OPACITY = 1;
/** Shared typography / paint for race point + line name symbol layers. */
const RACE_LABEL_TEXT_COLOR = '#0f172a';
const RACE_LABEL_HALO_COLOR = 'rgba(255, 255, 255, 0.96)';
const RACE_LABEL_TEXT_FONT = ['Noto Sans Regular', 'Arial Unicode MS Regular'] as const;

/** Symbol `layout` slice from the style spec (avoids `readonly` tuple vs mutable expression mismatch). */
type RaceSymbolLayout = NonNullable<Extract<maplibregl.LayerSpecification, { type: 'symbol' }>['layout']>;

// Literals infer `readonly [...]`; MapLibre expects mutable expression tuples.
const RACE_LABEL_TEXT_FIELD = ['get', 'name'] as unknown as NonNullable<RaceSymbolLayout['text-field']>;
/** Zoom-scaled size for both point labels and repeating line labels. */
const RACE_LABEL_TEXT_SIZE = [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    8,
    14,
    14,
] as unknown as NonNullable<RaceSymbolLayout['text-size']>;
const RACE_LABEL_SYMBOL_PAINT = {
    'text-color': RACE_LABEL_TEXT_COLOR,
    'text-halo-color': RACE_LABEL_HALO_COLOR,
    'text-halo-width': 1.25,
    'text-halo-blur': 0.35,
} satisfies NonNullable<maplibregl.SymbolLayerSpecification['paint']>;
/** Screen-aligned text for globe + pitch. */
const RACE_LABEL_VIEWPORT_TEXT_LAYOUT = {
    'text-pitch-alignment': 'viewport' as const,
    'text-rotation-alignment': 'viewport' as const,
};
const POINT_CIRCLE_MAX_RADIUS = 7;
const POINT_CIRCLE_MIN_RADIUS = 1.5;
const POINT_CIRCLE_STROKE_COLOR = '#ffffff';
const POINT_CIRCLE_MAX_STROKE_WIDTH = 1;
const POINT_CIRCLE_MIN_STROKE_WIDTH = 0.21;

const RACES_PM_TILES_URL =
    'https://cosmoslocalstorage.blob.core.windows.net/race-tiles/production/trails.pmtiles';
const RACE_SOURCE_LAYER = 'trails';

function buildRaceFilterExpression(filters: RaceFilters) {
    const expression: any[] = ['all'];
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
    if (filters.distanceMin != null) {
        expression.push(['>=', ['to-number', ['get', 'distance']], filters.distanceMin]);
    }
    if (filters.distanceMax != null) {
        expression.push(['<=', ['to-number', ['get', 'distance']], filters.distanceMax]);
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

export class RacesLayer {
    map: maplibregl.Map;
    layerEventManager: MapLayerEventManager;
    popup: MapPopup;
    selectedRaceId: string | null = null;

    unsubscribes: (() => void)[] = [];
    updateBinded = this.update.bind(this);
    handleMoveBinded = this.handleMove.bind(this);
    handleClickBinded = this.handleClick.bind(this);
    handleMouseEnterBinded = this.handleMouseEnter.bind(this);
    handleMouseLeaveBinded = this.handleMouseLeave.bind(this);
    handlePopupCloseBinded = this.handlePopupClose.bind(this);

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

    add() {
        this.map.on('moveend', () => {
            this.updateBounds();
        });
        // Set initial bounds and prefetch visible race tiles
        this.updateBounds();
        this.map.on('style.load', this.updateBinded);
        this.unsubscribes.push(settings.showRaces.subscribe(this.updateBinded));
        this.unsubscribes.push(raceFilters.subscribe(this.updateBinded));

        this.layerEventManager.on('click', LAYER_IDS.lines, this.handleClickBinded);
        this.layerEventManager.on('mouseenter', LAYER_IDS.lines, this.handleMouseEnterBinded);
        this.layerEventManager.on('mouseleave', LAYER_IDS.lines, this.handleMouseLeaveBinded);

        this.layerEventManager.on('click', LAYER_IDS.points, this.handleClickBinded);
        this.layerEventManager.on('mouseenter', LAYER_IDS.points, this.handleMouseEnterBinded);
        this.layerEventManager.on('mouseleave', LAYER_IDS.points, this.handleMouseLeaveBinded);

        this.popup.popup.on('close', this.handlePopupCloseBinded);

        this.update();
    }

    remove() {
        this.map.off('move', this.handleMoveBinded);
        this.map.off('style.load', this.updateBinded);
        this.popup.popup.off('close', this.handlePopupCloseBinded);
        this.unsubscribes.forEach((u) => u());
        this.unsubscribes = [];

        this.layerEventManager.off('click', LAYER_IDS.lines, this.handleClickBinded);
        this.layerEventManager.off('mouseenter', LAYER_IDS.lines, this.handleMouseEnterBinded);
        this.layerEventManager.off('mouseleave', LAYER_IDS.lines, this.handleMouseLeaveBinded);

        this.layerEventManager.off('click', LAYER_IDS.points, this.handleClickBinded);
        this.layerEventManager.off('mouseenter', LAYER_IDS.points, this.handleMouseEnterBinded);
        this.layerEventManager.off('mouseleave', LAYER_IDS.points, this.handleMouseLeaveBinded);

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
            this.setLineLayers();
            this.setHoverLayer();
            this.setHighlightLayer();
            // Point layers must exist first so line labels can sit above circles but under point text.
            this.setPointLayer();
            this.setPointLabelLayer();
            this.setLineNameLabelLayer();
            this.applyRaceFilters(filters);
            this.syncRaceGeometryColors();
            this.setVisibility(showRaces);
        } catch {
            // Map not ready
        }
    }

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

    setLineLayers() {
        if (!this.map.getLayer(LAYER_IDS.lines)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.lines,
                    type: 'line',
                    source: SOURCE_ID,
                    'source-layer': RACE_SOURCE_LAYER,
                    filter: ['all', ['==', ['geometry-type'], 'LineString']],
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': raceRouteFillColorExpression(),
                        'line-width': RACE_LINE_WIDTH,
                        'line-opacity': RACE_LINE_OPACITY,
                    },
                },
                ANCHOR_LAYER_KEY.overpass
            );
        }
    }

    setHoverLayer() {
        if (!this.map.getLayer(LAYER_IDS.hover)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.hover,
                    type: 'line',
                    source: SOURCE_ID,
                    'source-layer': RACE_SOURCE_LAYER,
                    filter: [
                        'all',
                        ['==', ['geometry-type'], 'LineString'],
                        ['==', ['get', 'name'], ''],
                    ],
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': raceRouteFillColorExpression(),
                        'line-width': RACE_LINE_WIDTH + 4,
                        'line-opacity': RACE_LINE_OPACITY,
                    },
                },
                LAYER_IDS.lines
            );
        }
    }

    setHighlightLayer() {
        if (!this.map.getLayer(LAYER_IDS.highlight)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.highlight,
                    type: 'line',
                    source: SOURCE_ID,
                    'source-layer': RACE_SOURCE_LAYER,
                    filter: [
                        'all',
                        ['==', ['geometry-type'], 'LineString'],
                        ['==', ['get', 'name'], ''],
                    ],
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': HIGHLIGHT_LINE_COLOR,
                        'line-width': HIGHLIGHT_LINE_WIDTH,
                        'line-opacity': HIGHLIGHT_LINE_OPACITY,
                    },
                },
                ANCHOR_LAYER_KEY.overpass
            );
        }
    }

    setHover(name: string) {
        if (this.map.getLayer(LAYER_IDS.hover)) {
            const baseFilter = buildRaceFilterExpression(get(raceFilters));
            this.map.setFilter(LAYER_IDS.hover, [
                'all',
                baseFilter,
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], name],
            ] as any);
        }
    }

    clearHover() {
        if (this.map.getLayer(LAYER_IDS.hover)) {
            const baseFilter = buildRaceFilterExpression(get(raceFilters));
            this.map.setFilter(LAYER_IDS.hover, [
                'all',
                baseFilter,
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], ''],
            ] as any);
        }
    }

    setHighlight(name: string) {
        this.selectedRaceId = name;
        if (this.map.getLayer(LAYER_IDS.highlight)) {
            const baseFilter = buildRaceFilterExpression(get(raceFilters));
            this.map.setFilter(LAYER_IDS.highlight, [
                'all',
                baseFilter,
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], name],
            ] as any);
        }
    }

    clearHighlight() {
        this.selectedRaceId = null;
        if (this.map.getLayer(LAYER_IDS.highlight)) {
            const baseFilter = buildRaceFilterExpression(get(raceFilters));
            this.map.setFilter(LAYER_IDS.highlight, [
                'all',
                baseFilter,
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], ''],
            ] as any);
        }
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
        if (this.map.getLayer(LAYER_IDS.hover)) {
            this.map.setPaintProperty(LAYER_IDS.hover, 'line-color', color);
        }
    }

    setPointLayer() {
        if (!this.map.getLayer(LAYER_IDS.points)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.points,
                    type: 'circle',
                    source: SOURCE_ID,
                    'source-layer': RACE_SOURCE_LAYER,
                    filter: ['==', ['geometry-type'], 'Point'],
                    paint: {
                        // Dots shrink as you zoom out: radius 5 at zoom 12+, 3 at zoom 8, 1.5 at zoom 4
                        'circle-radius': [
                            'interpolate',
                            ['linear'],
                            ['zoom'],
                            4,
                            POINT_CIRCLE_MIN_RADIUS,
                            12,
                            POINT_CIRCLE_MAX_RADIUS,
                        ],
                        'circle-color': raceRouteFillColorExpression(),
                        'circle-stroke-color': POINT_CIRCLE_STROKE_COLOR,
                        // Stroke width scales with radius, keeping the same ratio as at max zoom
                        'circle-stroke-width': [
                            'interpolate',
                            ['linear'],
                            ['zoom'],
                            4,
                            POINT_CIRCLE_MIN_STROKE_WIDTH,
                            12,
                            POINT_CIRCLE_MAX_STROKE_WIDTH,
                        ],
                        'circle-opacity': 0.85,
                    },
                },
                ANCHOR_LAYER_KEY.overpass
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
                    minzoom: 6,
                    filter: ['==', ['geometry-type'], 'Point'],
                    layout: {
                        'text-field': RACE_LABEL_TEXT_FIELD,
                        'text-size': RACE_LABEL_TEXT_SIZE,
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
            'text-font': [...RACE_LABEL_TEXT_FONT],
            'text-allow-overlap': false,
            'text-ignore-placement': true,
            'text-optional': true,
            ...RACE_LABEL_VIEWPORT_TEXT_LAYOUT,
            // Globe: dense tile subdivision can fail the default angle window; keep labels placeable.
            'text-max-angle': 360,
        } satisfies NonNullable<maplibregl.SymbolLayerSpecification['layout']>;

        const spec: maplibregl.LayerSpecification = {
            id: LAYER_IDS.lineNameLabels,
            type: 'symbol',
            source: SOURCE_ID,
            'source-layer': RACE_SOURCE_LAYER,
            filter: ['==', ['geometry-type'], 'LineString'],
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

    applyRaceFilters(filters: RaceFilters) {
        const baseFilter: any = buildRaceFilterExpression(filters);
        const lineFilter: any = ['all', baseFilter, ['==', ['geometry-type'], 'LineString']];
        const pointFilter: any = ['all', baseFilter, ['==', ['geometry-type'], 'Point']];

        if (this.map.getLayer(LAYER_IDS.lines)) {
            this.map.setFilter(LAYER_IDS.lines, lineFilter as any);
        }
        if (this.map.getLayer(LAYER_IDS.lineNameLabels)) {
            this.map.setFilter(LAYER_IDS.lineNameLabels, lineFilter as any);
        }
        if (this.map.getLayer(LAYER_IDS.points)) {
            this.map.setFilter(LAYER_IDS.points, pointFilter as any);
        }
        if (this.map.getLayer(LAYER_IDS.pointLabels)) {
            this.map.setFilter(LAYER_IDS.pointLabels, pointFilter as any);
        }
        if (this.map.getLayer(LAYER_IDS.hover)) {
            this.map.setFilter(LAYER_IDS.hover, [
                'all',
                baseFilter,
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], ''],
            ] as any);
        }
        if (this.map.getLayer(LAYER_IDS.highlight)) {
            this.map.setFilter(LAYER_IDS.highlight, [
                'all',
                baseFilter,
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], ''],
            ] as any);
        }
    }

    updateBounds() {
        const bounds = this.map.getBounds();
        updateVisibleMapBounds(bounds);
    }

    handleMove() {
        // No-op: race count / bounds updates are only processed on moveend.
    }

    setVisibility(visible: boolean) {
        for (const layerId of Object.values(LAYER_IDS)) {
            if (this.map.getLayer(layerId)) {
                this.map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
            }
        }
    }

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
