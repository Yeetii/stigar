<script lang="ts">
    import { onDestroy } from 'svelte';
    import * as maplibregl from 'maplibre-gl';
    import './webcam-markers.css';
    import { map } from '#lib/components/map/map.js';
    import { settings } from '#lib/logic/settings.js';
    import { initWeatherStore } from './weather-store';
    import { createTileFetcher } from '../tile-fetcher';
    import { get } from 'svelte/store';
    import { currentTool, Tool } from '#lib/components/toolbar/tools.js';

    const { showWebcams } = settings;

    const WEATHER_API_BASE =
        import.meta.env.PUBLIC_WEATHER_API_URL ?? 'https://func-weather-prod.azurewebsites.net/api';
    const TILE_ZOOM = 8;

    const MIN_WEBCAM_ZOOM = 5;
    const MIN_FETCH_ZOOM = 5;

    type WebcamProps = { name?: string; imageUrl?: string; fetchedAt?: string };
    type MarkerEntry = { marker: maplibregl.Marker; inner: HTMLElement; timestamp: HTMLElement };

    let attachedMap: maplibregl.Map | null = null;
    const markerMap = new Map<string, MarkerEntry>();
    let expandedElement: HTMLElement | null = null;
    let moveEndHandler: (() => void) | null = null;
    let zoomEndHandler: (() => void) | null = null;
    let mapClickHandler: (() => void) | null = null;

    // Create tile fetcher for webcams
    const webcamFetcher = createTileFetcher({
        tileZoom: TILE_ZOOM,
        getApiUrl: (x, y) => `${WEATHER_API_BASE}/webcams/${TILE_ZOOM}/${x}/${y}`,
        normalizeFeature: (f) => ({
            ...f,
            id: String(f.id),
            properties: { ...f.properties, id: String(f.id) },
        }),
        onTileLoaded: () => {
            const mapInstance = $map;
            if (!mapInstance || !$showWebcams) return;
            const zoom = mapInstance.getZoom();
            if (zoom < MIN_WEBCAM_ZOOM) return;
            const bounds = mapInstance.getBounds();
            const west = bounds.getWest(),
                east = bounds.getEast();
            const south = bounds.getSouth(),
                north = bounds.getNorth();
            const viewportFeatures = webcamFetcher.getFeatures().filter((f) => {
                if (f.geometry?.type !== 'Point') return false;
                const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates;
                return lng >= west && lng <= east && lat >= south && lat <= north;
            });
            renderMarkers(mapInstance, zoom, viewportFeatures);
        },
    });

    function applyZoomScale(zoom: number, inner: HTMLElement, ts: HTMLElement) {
        inner.style.transform = `scale(${Math.max(0, Math.min(1, zoom - 5))})`;
        ts.style.visibility = zoom >= 9 ? 'visible' : 'hidden';
    }

    function createMarkerElement(
        props: WebcamProps,
        zoom: number
    ): { element: HTMLElement; inner: HTMLElement; timestamp: HTMLElement } {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'webcam-marker';
        element.title = props.name || 'Webcam';
        element.setAttribute('aria-label', `Webcam: ${props.name || 'Webcam'}`);

        const inner = document.createElement('div');
        inner.className = 'webcam-marker__inner';

        const frame = document.createElement('span');
        frame.className = 'webcam-marker__frame';

        const image = document.createElement('img');
        image.className = 'webcam-marker__image';
        image.alt = props.name || '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        if (props.imageUrl) image.src = props.imageUrl;

        const timestamp = document.createElement('span');
        timestamp.className = 'webcam-marker__timestamp';
        timestamp.setAttribute('aria-hidden', 'true');
        if (props.fetchedAt) {
            timestamp.textContent = new Date(props.fetchedAt).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            });
        }

        const pointer = document.createElement('span');
        pointer.className = 'webcam-marker__pointer';
        pointer.setAttribute('aria-hidden', 'true');

        frame.append(image, timestamp);
        inner.append(frame, pointer);
        element.append(inner);

        applyZoomScale(zoom, inner, timestamp);

        let pDownX = 0;
        let pDownY = 0;
        element.addEventListener('pointerdown', (e) => {
            pDownX = e.clientX;
            pDownY = e.clientY;
        });
        element.addEventListener('click', (event) => {
            if (get(currentTool) === Tool.ROUTING) return;
            if (Math.hypot(event.clientX - pDownX, event.clientY - pDownY) > 5) return;
            event.stopPropagation();
            if (expandedElement && expandedElement !== element) {
                expandedElement.classList.remove('webcam-marker--expanded');
            }
            element.classList.toggle('webcam-marker--expanded');
            expandedElement = element.classList.contains('webcam-marker--expanded')
                ? element
                : null;
        });

        return { element, inner, timestamp };
    }

    function getMarkerId(f: GeoJSON.Feature): string {
        return String(f.id ?? (f.geometry as GeoJSON.Point).coordinates.join(','));
    }

    function isVegvesenOrTrafikverket(props: WebcamProps): boolean {
        const url = props.imageUrl?.toLowerCase() ?? '';
        return url.includes('vegvesen') || url.includes('trafikverket');
    }

    function renderMarkers(mapInstance: maplibregl.Map, zoom: number, features: GeoJSON.Feature[]) {
        if (zoom < MIN_WEBCAM_ZOOM) {
            clearMarkers();
            return;
        }

        // Determine which features should be visible
        const visibleIds = new Set<string>();
        const visibleFeatures: GeoJSON.Feature[] = [];
        for (const f of features) {
            if (f.geometry?.type !== 'Point') continue;
            const props = (f.properties ?? {}) as WebcamProps;
            if (isVegvesenOrTrafikverket(props) && zoom < 8) continue;
            const id = getMarkerId(f);
            visibleIds.add(id);
            visibleFeatures.push(f);
        }

        // Add new markers / update zoom scale on existing ones
        for (const f of visibleFeatures) {
            const id = getMarkerId(f);
            const existing = markerMap.get(id);
            if (existing) {
                applyZoomScale(zoom, existing.inner, existing.timestamp);
            } else {
                const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates;
                const props = (f.properties ?? {}) as WebcamProps;
                const { element, inner, timestamp } = createMarkerElement(props, zoom);
                if (get(currentTool) === Tool.ROUTING) element.style.pointerEvents = 'none';
                const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
                    .setLngLat([lng, lat])
                    .addTo(mapInstance);
                markerMap.set(id, { marker, inner, timestamp });
            }
        }

        // Remove markers that are no longer in the visible set
        for (const [id, entry] of markerMap) {
            if (!visibleIds.has(id)) {
                if (entry.marker.getElement() === expandedElement) {
                    expandedElement.classList.remove('webcam-marker--expanded');
                    expandedElement = null;
                }
                entry.marker.remove();
                markerMap.delete(id);
            }
        }
    }

    function clearMarkers() {
        for (const { marker } of markerMap.values()) marker.remove();
        markerMap.clear();
        expandedElement = null;
    }

    async function updateWebcams() {
        const mapInstance = $map;
        if (!mapInstance) return;

        if (!$showWebcams) {
            clearMarkers();
            return;
        }

        const zoom = mapInstance.getZoom();
        if (zoom < MIN_FETCH_ZOOM) {
            clearMarkers();
            return;
        }

        const bounds = mapInstance.getBounds();
        await webcamFetcher.ensureTilesForBoundingBox({
            west: bounds.getWest(),
            south: bounds.getSouth(),
            east: bounds.getEast(),
            north: bounds.getNorth(),
        });

        // The toggle can change while tile loading is in flight; do not re-render
        // markers that were explicitly turned off.
        if (!$showWebcams || $map !== mapInstance) {
            clearMarkers();
            return;
        }

        const west = bounds.getWest();
        const east = bounds.getEast();
        const south = bounds.getSouth();
        const north = bounds.getNorth();
        const viewportFeatures = webcamFetcher.getFeatures().filter((f) => {
            if (f.geometry?.type !== 'Point') return false;
            const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates;
            return lng >= west && lng <= east && lat >= south && lat <= north;
        });

        renderMarkers(mapInstance, zoom, viewportFeatures);
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            attachedMap = mapInstance;

            moveEndHandler = () => {
                void updateWebcams();
            };
            zoomEndHandler = () => {
                void updateWebcams();
            };
            mapClickHandler = () => {
                if (expandedElement) {
                    expandedElement.classList.remove('webcam-marker--expanded');
                    expandedElement = null;
                }
            };

            mapInstance.on('moveend', moveEndHandler);
            mapInstance.on('zoomend', zoomEndHandler);
            mapInstance.on('click', mapClickHandler);

            if ($showWebcams) {
                initWeatherStore();
                void updateWebcams();
            }
        } else {
            attachedMap = null;
        }
    });

    $effect(() => {
        const m = $map;
        if (!m) return;
        if ($showWebcams) {
            initWeatherStore();
            void updateWebcams();
        } else {
            clearMarkers();
        }
    });

    const unsubscribeTool = currentTool.subscribe((tool) => {
        const isRouting = tool === Tool.ROUTING;
        for (const { marker } of markerMap.values()) {
            (marker.getElement() as HTMLElement).style.pointerEvents = isRouting ? 'none' : '';
        }
    });

    onDestroy(() => {
        if (attachedMap) {
            if (moveEndHandler) attachedMap.off('moveend', moveEndHandler);
            if (zoomEndHandler) attachedMap.off('zoomend', zoomEndHandler);
            if (mapClickHandler) attachedMap.off('click', mapClickHandler);
        }
        clearMarkers();
        webcamFetcher.clear();
        unsubscribe();
        unsubscribeTool();
    });
</script>
