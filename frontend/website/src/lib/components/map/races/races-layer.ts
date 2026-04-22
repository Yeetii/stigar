import { get } from 'svelte/store';
import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
import type { MapLayerEventManager } from '$lib/components/map/map-layer-event-manager';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import { MapPopup } from '$lib/components/map/map-popup';
import { ensureRacesForBounds } from './races-store';
import { filteredRacesData, raceFilters } from './races-filters';
import { updateVisibleMapBounds } from './visible-bounds-store';
import { settings } from '$lib/logic/settings';

const SOURCE_ID = 'races';
const LAYER_IDS = {
    lines: 'races-lines',
    hover: 'races-hover',
    highlight: 'races-highlight',
    labels: 'races-labels',
    points: 'races-points',
    pointLabels: 'races-point-labels',
} as const;

const RACE_LINE_COLOR = '#e11d48';
const RACE_LINE_WIDTH = 3;
const RACE_LINE_OPACITY = 0.7;
const HIGHLIGHT_LINE_COLOR = '#f43f5e';
const HIGHLIGHT_LINE_WIDTH = 6;
const HIGHLIGHT_LINE_OPACITY = 1;
const LABEL_TEXT_COLOR = '#0f172a';
const LABEL_HALO_COLOR = 'rgba(255, 255, 255, 0.96)';
const POINT_CIRCLE_MAX_RADIUS = 7;
const POINT_CIRCLE_MIN_RADIUS = 1.5;
const POINT_CIRCLE_COLOR = '#e11d48';
const POINT_CIRCLE_STROKE_COLOR = '#ffffff';
const POINT_CIRCLE_MAX_STROKE_WIDTH = 1;
const POINT_CIRCLE_MIN_STROKE_WIDTH = 0.21;

const MIN_FETCH_ZOOM = 4;

export class RacesLayer {
    map: maplibregl.Map;
    layerEventManager: MapLayerEventManager;
    popup: MapPopup;
    selectedRaceId: string | null = null;

    unsubscribes: (() => void)[] = [];
    queryIfNeededBinded = this.queryIfNeeded.bind(this);
    updateBinded = this.update.bind(this);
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
            this.queryIfNeededBinded();
            updateVisibleMapBounds(this.map.getBounds());
        });
        // Set initial bounds
        updateVisibleMapBounds(this.map.getBounds());
        this.map.on('style.load', this.updateBinded);
        this.unsubscribes.push(filteredRacesData.subscribe(this.updateBinded));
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
        this.queryIfNeeded();
    }

    remove() {
        this.map.off('moveend', this.queryIfNeededBinded);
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
            for (const id of Object.values(LAYER_IDS)) {
                if (this.map.getLayer(id)) this.map.removeLayer(id);
            }
            if (this.map.getSource(SOURCE_ID)) this.map.removeSource(SOURCE_ID);
        } catch {
            // Map may be gone
        }
    }

    queryIfNeeded() {
        if (this.map.getZoom() < MIN_FETCH_ZOOM) return;
        if (!get(settings.showRaces)) return;
        ensureRacesForBounds(this.map.getBounds());
    }

    update() {
        const showRaces = get(settings.showRaces);
        const data = get(filteredRacesData);

        try {
            this.setSource(data);
            this.setLineLayers();
            this.setHoverLayer();
            this.setHighlightLayer();
            this.setLabelLayer();
            this.setPointLayer();
            this.setPointLabelLayer();
            this.setVisibility(showRaces);
        } catch {
            // Map not ready
        }
    }

    setSource(data: GeoJSON.FeatureCollection) {
        const source = this.map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
        if (source) {
            source.setData(data);
        } else {
            this.map.addSource(SOURCE_ID, { type: 'geojson', data });
        }
    }

    setLineLayers() {
        if (!this.map.getLayer(LAYER_IDS.lines)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.lines,
                    type: 'line',
                    source: SOURCE_ID,
                    filter: ['==', ['geometry-type'], 'LineString'],
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': RACE_LINE_COLOR,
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
                        'line-color': RACE_LINE_COLOR,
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
            this.map.setFilter(LAYER_IDS.hover, [
                'all',
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], name],
            ]);
        }
    }

    clearHover() {
        if (this.map.getLayer(LAYER_IDS.hover)) {
            this.map.setFilter(LAYER_IDS.hover, [
                'all',
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], ''],
            ]);
        }
    }

    setHighlight(name: string) {
        this.selectedRaceId = name;
        if (this.map.getLayer(LAYER_IDS.highlight)) {
            this.map.setFilter(LAYER_IDS.highlight, [
                'all',
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], name],
            ]);
        }
    }

    clearHighlight() {
        this.selectedRaceId = null;
        if (this.map.getLayer(LAYER_IDS.highlight)) {
            this.map.setFilter(LAYER_IDS.highlight, [
                'all',
                ['==', ['geometry-type'], 'LineString'],
                ['==', ['get', 'name'], ''],
            ]);
        }
    }

    setLabelLayer() {
        if (!this.map.getLayer(LAYER_IDS.labels)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.labels,
                    type: 'symbol',
                    source: SOURCE_ID,
                    minzoom: 9,
                    filter: ['==', ['geometry-type'], 'LineString'],
                    layout: {
                        'symbol-placement': 'line-center',
                        'text-field': ['get', 'name'],
                        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10, 14, 13],
                        'text-font': ['Noto Sans Regular'],
                        'text-allow-overlap': false,
                        'text-ignore-placement': false,
                    },
                    paint: {
                        'text-color': LABEL_TEXT_COLOR,
                        'text-halo-color': LABEL_HALO_COLOR,
                        'text-halo-width': 1.25,
                        'text-halo-blur': 0.35,
                    },
                },
                ANCHOR_LAYER_KEY.overpass
            );
        }
    }

    setPointLayer() {
        if (!this.map.getLayer(LAYER_IDS.points)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.points,
                    type: 'circle',
                    source: SOURCE_ID,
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
                        'circle-color': POINT_CIRCLE_COLOR,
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
                    minzoom: 9,
                    filter: ['==', ['geometry-type'], 'Point'],
                    layout: {
                        'text-field': ['get', 'name'],
                        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10, 14, 13],
                        'text-font': ['Noto Sans Regular'],
                        'text-offset': [0, 1.2],
                        'text-anchor': 'top',
                        'text-allow-overlap': false,
                        'text-ignore-placement': false,
                    },
                    paint: {
                        'text-color': LABEL_TEXT_COLOR,
                        'text-halo-color': LABEL_HALO_COLOR,
                        'text-halo-width': 1.25,
                        'text-halo-blur': 0.35,
                    },
                },
                ANCHOR_LAYER_KEY.overpass
            );
        }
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
