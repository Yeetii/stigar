import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import MaplibreGeocoder, {
    type MaplibreGeocoderFeatureResults,
} from '@maplibre/maplibre-gl-geocoder';
import '@maplibre/maplibre-gl-geocoder/dist/maplibre-gl-geocoder.css';
import { get, writable, type Writable } from 'svelte/store';
import { settings } from '$lib/logic/settings';
import { ANCHOR_LAYER_KEY, StyleManager } from '$lib/components/map/style';
import { MapLayerEventManager } from '$lib/components/map/map-layer-event-manager';

const { treeFileView, elevationProfile, bottomPanelSize, rightPanelSize, distanceUnits } = settings;

let fitBoundsOptions: maplibregl.MapOptions['fitBoundsOptions'] = {
    maxZoom: 15,
    linear: true,
    easing: () => 1,
};

export class MapLibreGLMap {
    private _maptilerKey: string = '';
    private _map: maplibregl.Map | null = null;
    private _mapStore: Writable<maplibregl.Map | null> = writable(null);
    private _styleManager: StyleManager | null = null;
    private _onLoadCallbacks: ((map: maplibregl.Map) => void)[] = [];
    private _unsubscribes: (() => void)[] = [];
    private _resizeFrame: number | null = null;
    private _containerResizeObserver: ResizeObserver | null = null;
    private _lastContainerRect: DOMRect | null = null;
    private callOnLoadBinded: () => void = this.callOnLoad.bind(this);
    public layerEventManager: MapLayerEventManager | null = null;

    subscribe(run: (value: maplibregl.Map | null) => void, invalidate?: () => void) {
        return this._mapStore.subscribe(run, invalidate);
    }

    init(
        maptilerKey: string,
        language: string,
        hash: boolean,
        geocoder: boolean,
        geolocate: boolean
    ) {
        this._maptilerKey = maptilerKey;
        this._styleManager = new StyleManager(this._mapStore, this._maptilerKey);
        const maplibreglAny = maplibregl as any;
        if (!maplibreglAny.__pmtilesProtocolRegistered) {
            const pmtilesProtocol = new Protocol();
            maplibregl.addProtocol('pmtiles', pmtilesProtocol.tile.bind(pmtilesProtocol));
            maplibreglAny.__pmtilesProtocolRegistered = true;
        }
        const map = new maplibregl.Map({
            container: 'map',
            style: {
                version: 8,
                projection: {
                    type: 'globe',
                },
                sources: {},
                layers: [],
            },
            zoom: 0,
            hash,
            boxZoom: false,
            maxPitch: 90,
        });
        this.layerEventManager = new MapLayerEventManager(map);
        map.addControl(
            new maplibregl.NavigationControl({
                visualizePitch: true,
            })
        );
        if (geocoder) {
            let geocoderControl = new MaplibreGeocoder(
                {
                    forwardGeocode: async (config) => {
                        const results: MaplibreGeocoderFeatureResults = {
                            features: [],
                            type: 'FeatureCollection',
                        };
                        try {
                            const request = `https://nominatim.openstreetmap.org/search?format=json&q=${config.query}&limit=5&accept-language=${language}`;
                            const response = await fetch(request);
                            const geojson = await response.json();
                            results.features = geojson.map((result: any) => ({
                                type: 'Feature',
                                geometry: {
                                    type: 'Point',
                                    coordinates: [result.lon, result.lat],
                                },
                                place_name: result.display_name,
                            }));
                        } catch (_error) {}
                        return results;
                    },
                },
                {
                    maplibregl,
                    enableEventLogging: false,
                    collapsed: true,
                    flyTo: fitBoundsOptions,
                    language,
                }
            );
            map.addControl(geocoderControl);
        }
        if (geolocate) {
            map.addControl(
                new maplibregl.GeolocateControl({
                    positionOptions: {
                        enableHighAccuracy: true,
                    },
                    fitBoundsOptions,
                    trackUserLocation: true,
                })
            );
        }
        const scaleControl = new maplibregl.ScaleControl({
            unit: get(distanceUnits),
        });
        map.addControl(scaleControl);
        map.on('load', () => {
            this._map = map;
            this._mapStore.set(map);
            (window as Window & { _map?: maplibregl.Map })._map = map;
            this._lastContainerRect = map.getContainer().getBoundingClientRect();
            this._containerResizeObserver?.disconnect();
            this._containerResizeObserver = new ResizeObserver(() => this.resize());
            this._containerResizeObserver.observe(map.getContainer());
            this.resize();
            scaleControl.setUnit(get(distanceUnits));
        });
        map.on('style.load', () => this.resize());
        map.on('style.load', this.callOnLoadBinded);

        this._unsubscribes.push(treeFileView.subscribe(() => this.resize()));
        this._unsubscribes.push(elevationProfile.subscribe(() => this.resize()));
        this._unsubscribes.push(bottomPanelSize.subscribe(() => this.resize()));
        this._unsubscribes.push(rightPanelSize.subscribe(() => this.resize()));
        this._unsubscribes.push(
            distanceUnits.subscribe((units) => {
                scaleControl.setUnit(units);
            })
        );
    }

    destroy() {
        if (this._resizeFrame !== null) {
            cancelAnimationFrame(this._resizeFrame);
            this._resizeFrame = null;
        }

        this._containerResizeObserver?.disconnect();
        this._containerResizeObserver = null;
        this._lastContainerRect = null;

        if (this._map) {
            this._map.remove();
            this._mapStore.set(null);
        }
        this._unsubscribes.forEach((unsubscribe) => unsubscribe());
        this._unsubscribes = [];
    }

    resize() {
        if (!this._map) {
            return;
        }

        const container = this._map.getContainer();
        const previousRect = this._lastContainerRect ?? container.getBoundingClientRect();
        if (previousRect.width === 0 || previousRect.height === 0) {
            this._map.resize();
            this._lastContainerRect = container.getBoundingClientRect();
            return;
        }

        const viewportAnchor = {
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
        };
        const clampToRange = (value: number, max: number) => Math.min(Math.max(value, 0), max);
        const getAnchorPoint = (rect: DOMRect) =>
            [
                clampToRange(viewportAnchor.x - rect.left, rect.width),
                clampToRange(viewportAnchor.y - rect.top, rect.height),
            ] as [number, number];

        const previousAnchorPoint = getAnchorPoint(previousRect);
        const anchorLngLat = this._map.unproject(previousAnchorPoint);
        const zoom = this._map.getZoom();
        const bearing = this._map.getBearing();
        const pitch = this._map.getPitch();

        if (this._resizeFrame !== null) {
            cancelAnimationFrame(this._resizeFrame);
        }

        this._resizeFrame = requestAnimationFrame(() => {
            this._resizeFrame = null;

            if (!this._map) {
                return;
            }

            this._map.resize();

            const nextRect = container.getBoundingClientRect();
            if (nextRect.width === 0 || nextRect.height === 0) {
                this._lastContainerRect = nextRect;
                return;
            }

            const nextAnchorPoint = getAnchorPoint(nextRect);

            const currentAnchorPixel = this._map.project(anchorLngLat);
            const centerPixel = {
                x: nextRect.width / 2,
                y: nextRect.height / 2,
            };
            const adjustedCenterPixel = [
                centerPixel.x + currentAnchorPixel.x - nextAnchorPoint[0],
                centerPixel.y + currentAnchorPixel.y - nextAnchorPoint[1],
            ] as [number, number];
            const adjustedCenter = this._map.unproject(adjustedCenterPixel);
            this._map.jumpTo({ center: adjustedCenter, zoom, bearing, pitch });
            this._lastContainerRect = this._map.getContainer().getBoundingClientRect();
        });
    }

    toggle3D() {
        if (this._map) {
            if (this._map.getPitch() === 0) {
                this._map.easeTo({ pitch: 70 });
            } else {
                this._map.easeTo({ pitch: 0 });
            }
        }
    }

    onLoad(callback: (map: maplibregl.Map) => void) {
        if (this._map) {
            callback(this._map);
        } else {
            this._onLoadCallbacks.push(callback);
        }
    }

    callOnLoad() {
        if (this._map && this._map.getLayer(ANCHOR_LAYER_KEY.overlays)) {
            this._onLoadCallbacks.forEach((callback) => callback(this._map!));
            this._onLoadCallbacks = [];
            this._map.off('style.load', this.callOnLoadBinded);
        }
    }
}

export const map = new MapLibreGLMap();
