import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Protocol } from 'pmtiles';
import { get, writable, type Writable } from 'svelte/store';
import { settings } from '#lib/logic/settings.js';
import { rewriteMapTilerUrl } from '#lib/maptiler.js';
import { ANCHOR_LAYER_KEY, StyleManager } from '#lib/components/map/style.js';
import { MapLayerEventManager } from '#lib/components/map/map-layer-event-manager.js';
import {
    getCappedPixelRatio,
    isCoarsePointerDevice,
    isLowPowerDevice,
    isPhoneSizedDevice,
    prefersReducedMotion,
    watchCappedPixelRatio,
} from '#lib/components/map/device.js';
import { getRacesPmTiles } from './races/races-store.js';

const { distanceUnits, showExploredTrails, activeOverlayPackages } = settings;

maplibregl.setWorkerUrl(workerUrl);

let pmtilesProtocolRegistered = false;

const VISITED_MAGMA_STOPS = [
    { t: 0, color: '#000004' },
    { t: 0.22, color: '#3b0f70' },
    { t: 0.44, color: '#8c2981' },
    { t: 0.66, color: '#de4968' },
    { t: 0.84, color: '#fe9f6d' },
    { t: 1, color: '#fcfdbf' },
] as const;

function buildVisitedGradientCss(): string {
    const magmaStops = VISITED_MAGMA_STOPS.map((stop) => `${stop.color} ${stop.t * 100}%`).join(
        ', '
    );
    return `linear-gradient(to right, #000004 0%, ${magmaStops})`;
}

class VisitedHighwaysScaleControl implements maplibregl.IControl {
    private _container: HTMLDivElement | null = null;
    private _minLabel: HTMLSpanElement | null = null;
    private _maxLabel: HTMLSpanElement | null = null;

    onAdd(): HTMLElement {
        const container = document.createElement('div');
        container.className = 'maplibregl-ctrl stigar-visited-scale';

        const bar = document.createElement('div');
        bar.className = 'stigar-visited-scale__bar';
        bar.style.background = buildVisitedGradientCss();

        const labels = document.createElement('div');
        labels.className = 'stigar-visited-scale__labels';

        const minLabel = document.createElement('span');
        minLabel.textContent = '0';

        const maxLabel = document.createElement('span');
        maxLabel.textContent = '0';

        labels.appendChild(minLabel);
        labels.appendChild(maxLabel);
        container.appendChild(bar);
        container.appendChild(labels);

        this._container = container;
        this._minLabel = minLabel;
        this._maxLabel = maxLabel;
        return container;
    }

    onRemove(): void {
        this._container?.parentNode?.removeChild(this._container);
        this._container = null;
        this._minLabel = null;
        this._maxLabel = null;
    }

    update(maxVisitedCount: number, visible: boolean): void {
        if (!this._container || !this._minLabel || !this._maxLabel) {
            return;
        }

        this._container.style.display = visible ? 'flex' : 'none';
        if (!visible) {
            return;
        }

        const clampedMax = Math.max(0, Math.floor(maxVisitedCount));
        this._minLabel.textContent = '0';
        this._maxLabel.textContent = String(clampedMax);
    }
}

class SearchButtonControl implements maplibregl.IControl {
    private _container: HTMLElement | null = null;

    onAdd(): HTMLElement {
        this._container = document.createElement('div');
        this._container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'maplibregl-ctrl-icon maplibregl-ctrl-search';
        btn.setAttribute('aria-label', 'Search');
        btn.title = 'Search (F)';
        btn.innerHTML =
            '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
        btn.addEventListener('click', () => {
            window.dispatchEvent(new Event('toggle-feature-search'));
        });
        this._container.appendChild(btn);
        return this._container;
    }

    onRemove(): void {
        this._container?.parentNode?.removeChild(this._container);
        this._container = null;
    }
}

let fitBoundsOptions: maplibregl.MapOptions['fitBoundsOptions'] = {
    maxZoom: 15,
    linear: true,
    easing: () => 1,
};

const GLOBE_INTRO_MAX_ZOOM = 1.25;
const MAP_VIEW_STORAGE_KEY = 'stigar.mapView.v1';

type PersistedMapView = {
    lng: number;
    lat: number;
    zoom: number;
    bearing: number;
    pitch: number;
};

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

function isValidPersistedMapView(value: unknown): value is PersistedMapView {
    if (!value || typeof value !== 'object') return false;
    const candidate = value as Partial<PersistedMapView>;
    const numbers = [
        candidate.lng,
        candidate.lat,
        candidate.zoom,
        candidate.bearing,
        candidate.pitch,
    ];
    if (numbers.some((v) => typeof v !== 'number' || Number.isNaN(v) || !Number.isFinite(v))) {
        return false;
    }

    return (
        candidate.lng! >= -180 &&
        candidate.lng! <= 180 &&
        candidate.lat! >= -90 &&
        candidate.lat! <= 90 &&
        candidate.zoom! >= 0 &&
        candidate.zoom! <= 24 &&
        candidate.bearing! >= -360 &&
        candidate.bearing! <= 360 &&
        candidate.pitch! >= 0 &&
        candidate.pitch! <= 90
    );
}

export class MapLibreGLMap {
    private _map: maplibregl.Map | null = null;
    private _mapStore: Writable<maplibregl.Map | null> = writable(null);
    private _styleManager: StyleManager | null = null;
    private _onLoadCallbacks: ((map: maplibregl.Map) => void)[] = [];
    private _unsubscribes: (() => void)[] = [];
    private _resizeFrame: number | null = null;
    private _unwatchPixelRatio: (() => void) | null = null;
    private _containerResizeObserver: ResizeObserver | null = null;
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
    private _persistMapViewBinded = (): void => this.persistMapView();
    private _visibilityChangeBinded = (): void => {
        if (document.visibilityState === 'hidden') {
            this.persistMapView();
        }
    };

    subscribe(run: (value: maplibregl.Map | null) => void, invalidate?: () => void) {
        return this._mapStore.subscribe(run, invalidate);
    }

    init(
        language: string,
        hash: boolean,
        geocoder: boolean,
        geolocate: boolean,
        globeIntro = true
    ) {
        const isMobileDevice = isCoarsePointerDevice();
        const lowPowerDevice = isLowPowerDevice();
        const projectionType: 'globe' | 'mercator' = lowPowerDevice ? 'mercator' : 'globe';
        // Phones get a lower canvas resolution cap than desktop: 1.5x still looks
        // sharp on a small screen while rendering ~4x fewer pixels than a 3x DPR.
        const maxPixelRatio = isMobileDevice ? 1.5 : 2;
        const pixelRatio = getCappedPixelRatio(window.devicePixelRatio, maxPixelRatio);
        const isPhoneDevice = isPhoneSizedDevice(Math.min(window.innerWidth, window.innerHeight));

        // In dev, restore position from sessionStorage so globe intro doesn't re-fire on every HMR cycle.
        let hmrPos: {
            lng: number;
            lat: number;
            zoom: number;
            bearing: number;
            pitch: number;
        } | null = null;
        if (import.meta.env.DEV) {
            try {
                const saved = sessionStorage.getItem('__mapHmrPos');
                if (saved) {
                    hmrPos = JSON.parse(saved);
                    sessionStorage.removeItem('__mapHmrPos');
                }
            } catch {}
        }

        const hasHashPosition = hasUrlHashMapPosition(hash);
        const persistedPos = !hmrPos && !hasHashPosition ? this.loadPersistedMapView() : null;

        this._globeIntroEnabled =
            !hmrPos &&
            !persistedPos &&
            !lowPowerDevice &&
            globeIntro &&
            !prefersReducedMotion() &&
            !hasHashPosition;
        this._globeIntroStarted = false;
        this._styleManager = new StyleManager(this._mapStore);
        if (!pmtilesProtocolRegistered) {
            const pmtilesProtocol = new Protocol();
            // Share the header/directory cache with the metadata loader so both use
            // one warmed instance instead of racing on the first range request.
            pmtilesProtocol.add(getRacesPmTiles());
            maplibregl.addProtocol('pmtiles', pmtilesProtocol.tile.bind(pmtilesProtocol));
            pmtilesProtocolRegistered = true;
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
            center: hmrPos
                ? ([hmrPos.lng, hmrPos.lat] as [number, number])
                : persistedPos
                  ? ([persistedPos.lng, persistedPos.lat] as [number, number])
                  : ([0, 20] as [number, number]),
            zoom: hmrPos ? hmrPos.zoom : (persistedPos?.zoom ?? 0),
            bearing: hmrPos ? hmrPos.bearing : (persistedPos?.bearing ?? 0),
            pitch: hmrPos ? hmrPos.pitch : (persistedPos?.pitch ?? 0),
            hash,
            boxZoom: false,
            maxPitch: 90,
            renderWorldCopies: false,
            // Rotate/tilt around the point under the pointer (on terrain when
            // active) instead of pivoting on the center of the viewport.
            dragRotate: { around: 'pointer' },
            trackResize: false,
            antialias: false,
            pixelRatio,
            // Tile/symbol fade animations keep rendering for hundreds of ms after
            // every pan or zoom; low-power devices trade the fade for a static frame.
            fadeDuration: lowPowerDevice ? 0 : 300,
            // Two-finger pitch on a phone easily drops into 3D (heavy rendering and
            // terrain DEM fetches). Tablets keep the gesture and the 3D button
            // works everywhere.
            touchPitch: !isPhoneDevice,
            transformRequest: (url: string) => ({
                url: rewriteMapTilerUrl(url),
            }),
        } as maplibregl.MapOptions & { antialias?: boolean };
        const map = new maplibregl.Map(mapOptions);
        (window as Window & { _map?: maplibregl.Map })._map = map;
        this._unwatchPixelRatio = watchCappedPixelRatio(map, maxPixelRatio);
        this.layerEventManager = new MapLayerEventManager(map);
        map.addControl(
            new maplibregl.NavigationControl({
                visualizePitch: true,
            })
        );
        if (geocoder) {
            map.addControl(new SearchButtonControl());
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
        const visitedScaleControl = new VisitedHighwaysScaleControl();
        map.addControl(visitedScaleControl, 'bottom-left');

        const updateVisitedScaleControl = () => {
            const trailsActive = (get(activeOverlayPackages) ?? []).includes('trails');
            const visible = trailsActive && get(showExploredTrails);
            visitedScaleControl.update(500, visible);
        };

        updateVisitedScaleControl();
        map.on('load', () => {
            this._map = map;
            this._mapStore.set(map);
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
        map.on('moveend', this._persistMapViewBinded);

        window.addEventListener('pagehide', this._persistMapViewBinded);
        document.addEventListener('visibilitychange', this._visibilityChangeBinded);

        this._unsubscribes.push(
            distanceUnits.subscribe((units) => {
                scaleControl.setUnit(units);
            }),
            showExploredTrails.subscribe(() => {
                updateVisitedScaleControl();
            }),
            activeOverlayPackages.subscribe(() => {
                updateVisitedScaleControl();
            })
        );
    }

    destroy() {
        this.persistMapView();
        this.stopOpeningGlobeSpin();
        this._unwatchPixelRatio?.();
        this._unwatchPixelRatio = null;
        this._globeIntroEnabled = false;

        this._map?.off('moveend', this._persistMapViewBinded);
        window.removeEventListener('pagehide', this._persistMapViewBinded);
        document.removeEventListener('visibilitychange', this._visibilityChangeBinded);

        if (this._resizeFrame !== null) {
            cancelAnimationFrame(this._resizeFrame);
            this._resizeFrame = null;
        }

        this._containerResizeObserver?.disconnect();
        this._containerResizeObserver = null;

        // Save position for HMR re-init before removing the map.
        if (import.meta.env.DEV && this._map) {
            try {
                const c = this._map.getCenter();
                sessionStorage.setItem(
                    '__mapHmrPos',
                    JSON.stringify({
                        lng: c.lng,
                        lat: c.lat,
                        zoom: this._map.getZoom(),
                        bearing: this._map.getBearing(),
                        pitch: this._map.getPitch(),
                    })
                );
            } catch {}
        }

        const win = window as Window & { _map?: maplibregl.Map };
        const mapInstance = this._map ?? win._map;
        this._map = null;
        this._styleManager?.destroy();
        this._styleManager = null;
        // Notify subscribers (e.g. layer components) before removing the map so
        // their cleanup callbacks can call map methods (getLayer, removeLayer, etc.)
        // on a still-valid instance. Calling remove() first leaves the map in a
        // destroyed state and causes those calls to throw.
        this._mapStore.set(null);
        delete win._map;
        if (mapInstance) {
            mapInstance.remove();
        }
        this._unsubscribes.forEach((unsubscribe) => unsubscribe());
        this._unsubscribes = [];
    }

    resize() {
        if (!this._map) {
            return;
        }

        if (this._resizeFrame !== null) {
            cancelAnimationFrame(this._resizeFrame);
        }

        this._resizeFrame = requestAnimationFrame(() => {
            this._resizeFrame = null;
            if (!this._map) return;
            this._map.resize();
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

    private loadPersistedMapView(): PersistedMapView | null {
        try {
            const raw = localStorage.getItem(MAP_VIEW_STORAGE_KEY);
            if (!raw) return null;
            const parsed: unknown = JSON.parse(raw);
            return isValidPersistedMapView(parsed) ? parsed : null;
        } catch {
            return null;
        }
    }

    private persistMapView() {
        if (!this._map || this._globeSpinActive) return;

        try {
            const center = this._map.getCenter();
            const payload: PersistedMapView = {
                lng: center.lng,
                lat: center.lat,
                zoom: this._map.getZoom(),
                bearing: this._map.getBearing(),
                pitch: this._map.getPitch(),
            };

            localStorage.setItem(MAP_VIEW_STORAGE_KEY, JSON.stringify(payload));
        } catch {
            // Ignore persistence errors (private mode/quota/security restrictions).
        }
    }
}

export const map = new MapLibreGLMap();

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        map.destroy();
    });
}
