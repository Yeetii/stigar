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

const GLOBE_INTRO_MAX_ZOOM = 1.25;

function hasUrlHashMapPosition(hashOption: boolean | string): boolean {
    if (!hashOption) return false;
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return false;
    const firstSegment = raw.split('&')[0];
    let parts: string[];
    if (typeof hashOption === 'string') {
        const match = raw
            .split('&')
            .find((p) => p.startsWith(`${encodeURIComponent(hashOption)}=`));
        if (!match) return false;
        parts = (match.split('=')[1] ?? '').split('/');
    } else {
        parts = firstSegment.split('/');
    }
    if (parts.length < 3) return false;
    const zoom = +parts[0];
    const lat = +parts[1];
    const lng = +parts[2];
    if ([zoom, lat, lng].some((n) => Number.isNaN(n))) return false;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
    return true;
}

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

    private _globeIntroEnabled = false;
    private _globeIntroStarted = false;
    private _globeSpinRaf: number | null = null;
    private _globeSpinActive = false;
    private _globeSpinLastTs = 0;
    private _stopGlobeSpinBinded = (): void => this.stopOpeningGlobeSpin();
    private _globeSpinFrameBinded = (ts: number): void => this.runGlobeSpinFrame(ts);
    private _tryStartGlobeIntroBinded: ((map_: maplibregl.Map) => void) | null = null;

    subscribe(run: (value: maplibregl.Map | null) => void, invalidate?: () => void) {
        return this._mapStore.subscribe(run, invalidate);
    }

    init(
        maptilerKey: string,
        language: string,
        hash: boolean,
        geocoder: boolean,
        geolocate: boolean,
        globeIntro = true
    ) {
        const deviceMemory =
            'deviceMemory' in navigator
                ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
                : undefined;
        const isLowPowerDevice =
            window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
            (deviceMemory !== undefined && deviceMemory <= 2) ||
            (navigator.hardwareConcurrency !== undefined && navigator.hardwareConcurrency <= 2);
        const projectionType: 'globe' | 'mercator' = isLowPowerDevice ? 'mercator' : 'globe';

        this._globeIntroEnabled =
            !isLowPowerDevice &&
            globeIntro &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
            !hasUrlHashMapPosition(hash);
        this._globeIntroStarted = false;
        this._maptilerKey = maptilerKey;
        this._styleManager = new StyleManager(this._mapStore, this._maptilerKey);
        const maplibreglAny = maplibregl as any;
        if (!maplibreglAny.__pmtilesProtocolRegistered) {
            const pmtilesProtocol = new Protocol();
            maplibregl.addProtocol('pmtiles', pmtilesProtocol.tile.bind(pmtilesProtocol));
            maplibreglAny.__pmtilesProtocolRegistered = true;
        }
        const mapOptions = {
            container: 'map',
            style: {
                version: 8,
                projection: {
                    type: projectionType,
                },
                sources: {},
                layers: [],
            },
            center: [0, 20],
            zoom: 0,
            hash,
            boxZoom: false,
            maxPitch: 90,
            renderWorldCopies: false,
            trackResize: false,
            antialias: false,
        } as maplibregl.MapOptions & { antialias?: boolean };
        const map = new maplibregl.Map(mapOptions);
        (window as Window & { _map?: maplibregl.Map })._map = map;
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
            this._lastContainerRect = map.getContainer().getBoundingClientRect();
            this._containerResizeObserver?.disconnect();
            this._containerResizeObserver = new ResizeObserver(() => this.resize());
            this._containerResizeObserver.observe(map.getContainer());
            this.resize();
            scaleControl.setUnit(get(distanceUnits));

            if (this._globeIntroEnabled) {
                map.fitBounds(
                    [
                        [-180, -85],
                        [180, 85],
                    ],
                    { duration: 0, padding: 8, maxZoom: GLOBE_INTRO_MAX_ZOOM }
                );
                this._tryStartGlobeIntroBinded = () => {
                    if (!this._globeIntroEnabled || this._globeIntroStarted) return;
                    if (map.getZoom() > GLOBE_INTRO_MAX_ZOOM) {
                        this.stopOpeningGlobeSpin();
                        return;
                    }
                    if (!map.getLayer(ANCHOR_LAYER_KEY.overlays)) return;
                    this._globeIntroStarted = true;
                    map.off('idle', this._tryStartGlobeIntroBinded!);
                    this._tryStartGlobeIntroBinded = null;
                    this.startOpeningGlobeSpin(map);
                };
                map.on('idle', this._tryStartGlobeIntroBinded);
            }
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
        this.stopOpeningGlobeSpin();
        this._globeIntroEnabled = false;

        if (this._resizeFrame !== null) {
            cancelAnimationFrame(this._resizeFrame);
            this._resizeFrame = null;
        }

        this._containerResizeObserver?.disconnect();
        this._containerResizeObserver = null;
        this._lastContainerRect = null;

        const win = window as Window & { _map?: maplibregl.Map };
        const mapInstance = this._map ?? win._map;
        if (mapInstance) {
            mapInstance.remove();
        }
        this._mapStore.set(null);
        delete win._map;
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

    private startOpeningGlobeSpin(map: maplibregl.Map) {
        if (this._globeSpinActive) return;
        this._globeSpinActive = true;
        this._globeSpinLastTs = 0;
        map.easeTo({ pitch: 55, duration: 1200, easing: (t) => 1 - Math.pow(1 - t, 2) });
        map.on('zoomstart', this._stopGlobeSpinBinded);
        map.on('dragstart', this._stopGlobeSpinBinded);
        map.on('click', this._stopGlobeSpinBinded);
        map.on('touchend', this._stopGlobeSpinBinded);
        this._globeSpinRaf = requestAnimationFrame(this._globeSpinFrameBinded);
    }

    private runGlobeSpinFrame(ts: number) {
        const map = this._map;
        if (!map || !this._globeSpinActive) {
            this._globeSpinRaf = null;
            return;
        }
        if (map.getZoom() > GLOBE_INTRO_MAX_ZOOM) {
            this.stopOpeningGlobeSpin();
            return;
        }
        if (this._globeSpinLastTs === 0) {
            this._globeSpinLastTs = ts;
        }
        const dt = Math.min(ts - this._globeSpinLastTs, 64);
        this._globeSpinLastTs = ts;
        const center = map.getCenter();
        const nextLng = ((((center.lng + (dt / 1000) * 12 + 180) % 360) + 360) % 360) - 180;
        map.setCenter([nextLng, center.lat]);
        this._globeSpinRaf = requestAnimationFrame(this._globeSpinFrameBinded);
    }

    private stopOpeningGlobeSpin() {
        if (!this._globeSpinActive && !this._tryStartGlobeIntroBinded) {
            return;
        }
        const map = this._map;
        if (map) {
            map.off('zoomstart', this._stopGlobeSpinBinded);
            map.off('dragstart', this._stopGlobeSpinBinded);
            map.off('click', this._stopGlobeSpinBinded);
            map.off('touchend', this._stopGlobeSpinBinded);
            if (this._tryStartGlobeIntroBinded) {
                map.off('idle', this._tryStartGlobeIntroBinded);
                this._tryStartGlobeIntroBinded = null;
            }
        }
        if (this._globeSpinRaf !== null) {
            cancelAnimationFrame(this._globeSpinRaf);
            this._globeSpinRaf = null;
        }
        this._globeSpinActive = false;
        this._globeIntroStarted = false;
        this._globeSpinLastTs = 0;
    }
}

export const map = new MapLibreGLMap();
