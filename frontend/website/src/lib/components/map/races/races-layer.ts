import { get } from 'svelte/store';
import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
import type { MapLayerEventManager } from '$lib/components/map/map-layer-event-manager';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import { MapPopup } from '$lib/components/map/map-popup';
import { racesData, ensureRacesForBounds } from './races-store';
import { settings } from '$lib/logic/settings';

const SOURCE_ID = 'races';
const LAYER_IDS = {
    lines: 'races-lines',
    highlight: 'races-highlight',
    labels: 'races-labels',
} as const;

const RACE_LINE_COLOR = '#e11d48';
const RACE_LINE_WIDTH = 3;
const RACE_LINE_OPACITY = 0.7;
const HIGHLIGHT_LINE_COLOR = '#f43f5e';
const HIGHLIGHT_LINE_WIDTH = 6;
const HIGHLIGHT_LINE_OPACITY = 1;
const LABEL_TEXT_COLOR = '#0f172a';
const LABEL_HALO_COLOR = 'rgba(255, 255, 255, 0.96)';

const MIN_FETCH_ZOOM = 6;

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
            maxWidth: undefined,
            offset: 10,
            hideOnMouseMove: false,
        });
    }

    add() {
        this.map.on('moveend', this.queryIfNeededBinded);
        this.map.on('style.load', this.updateBinded);
        this.unsubscribes.push(racesData.subscribe(this.updateBinded));
        this.unsubscribes.push(settings.showRaces.subscribe(this.updateBinded));

        this.layerEventManager.on('click', LAYER_IDS.lines, this.handleClickBinded);
        this.layerEventManager.on('mouseenter', LAYER_IDS.lines, this.handleMouseEnterBinded);
        this.layerEventManager.on('mouseleave', LAYER_IDS.lines, this.handleMouseLeaveBinded);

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
        const data = get(racesData);

        try {
            this.setSource(data);
            this.setLineLayers();
            this.setHighlightLayer();
            this.setLabelLayer();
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
                    minzoom: 4,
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

    setHighlightLayer() {
        if (!this.map.getLayer(LAYER_IDS.highlight)) {
            this.map.addLayer(
                {
                    id: LAYER_IDS.highlight,
                    type: 'line',
                    source: SOURCE_ID,
                    minzoom: 4,
                    filter: ['==', ['get', 'name'], ''],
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

    setHighlight(name: string) {
        this.selectedRaceId = name;
        if (this.map.getLayer(LAYER_IDS.highlight)) {
            this.map.setFilter(LAYER_IDS.highlight, ['==', ['get', 'name'], name]);
        }
    }

    clearHighlight() {
        this.selectedRaceId = null;
        if (this.map.getLayer(LAYER_IDS.highlight)) {
            this.map.setFilter(LAYER_IDS.highlight, ['==', ['get', 'name'], '']);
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

    setVisibility(visible: boolean) {
        for (const layerId of Object.values(LAYER_IDS)) {
            if (this.map.getLayer(layerId)) {
                this.map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
            }
        }
    }

    handleClick(e: maplibregl.MapLayerMouseEvent) {
        if (!e.features || e.features.length === 0) return;
        const feature = e.features[0];
        const props = feature.properties;
        if (!props) return;

        const featureId = String(feature.id ?? props.name ?? '');
        this.setHighlight(props.name ?? featureId);

        this.popup.setItem(
            {
                item: {
                    _type: 'race',
                    name: props.name,
                    coursePageUrl: props.coursePageUrl,
                    gpxUrl: props.gpxUrl,
                    gpx: props.gpx,
                    distance: props.distance,
                    elevationGain: props.elevationGain,
                    lng: e.lngLat.lng,
                    lat: e.lngLat.lat,
                },
            },
            { pinned: true }
        );
        this.popup.popup.setLngLat(e.lngLat).addTo(this.map);
    }

    handleMouseEnter() {
        this.map.getCanvas().style.cursor = 'pointer';
    }

    handleMouseLeave() {
        this.map.getCanvas().style.cursor = '';
    }

    handlePopupClose() {
        this.clearHighlight();
    }
}
