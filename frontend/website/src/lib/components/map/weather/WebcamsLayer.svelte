<script lang="ts">
    import { onDestroy } from 'svelte';
    import maplibregl from 'maplibre-gl';
    import './webcam-markers.css';
    import { map } from '$lib/components/map/map';
    import { settings } from '$lib/logic/settings';
    import { initWeatherStore } from './weather-store';
    import { createTileFetcher } from '../tile-fetcher';

    const { showWebcams } = settings;

    const WEATHER_API_BASE =
        import.meta.env.PUBLIC_WEATHER_API_URL ?? 'https://func-weather-prod.azurewebsites.net/api';
    const TILE_ZOOM = 8;

    const MIN_WEBCAM_ZOOM = 5;

    type WebcamProps = { name?: string; imageUrl?: string; fetchedAt?: string };

    let attachedMap: maplibregl.Map | null = null;
    let markers: maplibregl.Marker[] = [];
    let expandedElement: HTMLElement | null = null;
    let updateHandler: (() => void) | null = null;
    let mapClickHandler: (() => void) | null = null;
    let abortController: AbortController | null = null;

    // Create tile fetcher for webcams
    const webcamFetcher = createTileFetcher({
        tileZoom: TILE_ZOOM,
        getApiUrl: (x, y) => `${WEATHER_API_BASE}/webcams/${TILE_ZOOM}/${x}/${y}`,
        normalizeFeature: (f) => ({
            ...f,
            id: String(f.id),
            properties: { ...f.properties, id: String(f.id) },
        }),
    });

    function applyZoomScale(zoom: number, inner: HTMLElement, ts: HTMLElement) {
        inner.style.transform = `scale(${Math.max(0, Math.min(1, zoom - 5))})`;
        ts.style.visibility = zoom >= 9 ? 'visible' : 'hidden';
    }

    function createSingletonElement(props: WebcamProps, zoom: number) {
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

        return element;
    }



    async function renderMarkers(mapInstance: maplibregl.Map, zoom: number, features: GeoJSON.Feature[]) {
        for (const m of markers) m.remove();
        markers = [];
        expandedElement = null;

        if (zoom < MIN_WEBCAM_ZOOM || features.length === 0) return;

        // Use features from fetcher directly
        // Filter: only show vegvesen/trafikverket images at zoom >= 8
        const points: GeoJSON.Feature<GeoJSON.Point, WebcamProps>[] = [];
        for (const f of features) {
            if (f.geometry?.type !== 'Point') continue;
            const props = f.properties || {};
            // Hide vegvesen and trafikverket images unless zoom >= 8
            const url = props.imageUrl?.toLowerCase() || '';
            if (url.includes('vegvesen') || url.includes('trafikverket')) {
                if (zoom < 8) continue;
            }
            points.push(f as GeoJSON.Feature<GeoJSON.Point, WebcamProps>);
        }

        // Render points
        for (const f of points) {
            const [lng, lat] = f.geometry.coordinates;
            const props = f.properties || {};
            const element = createSingletonElement(props, zoom);
            const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
                .setLngLat([lng, lat])
                .addTo(mapInstance);
            markers.push(marker);
        }
    }

    function addWebcamsLayer(mapInstance: maplibregl.Map) {
        updateHandler = async () => {
            const zoom = mapInstance.getZoom();
            if (zoom < MIN_WEBCAM_ZOOM) {
                renderMarkers(mapInstance, zoom, []);
                return;
            }

            // Create abort controller for this update cycle
            const localAbortController = new AbortController();
            abortController = localAbortController;

            const bounds = mapInstance.getBounds();

            await webcamFetcher.ensureTilesForBoundingBox(
                {
                    west: bounds.getWest(),
                    south: bounds.getSouth(),
                    east: bounds.getEast(),
                    north: bounds.getNorth(),
                },
                localAbortController.signal
            );

            if (localAbortController.signal.aborted) return;

            const features = webcamFetcher.getFeatures();
            await renderMarkers(mapInstance, zoom, features);
        };

        mapClickHandler = () => {
            if (expandedElement) {
                expandedElement.classList.remove('webcam-marker--expanded');
                expandedElement = null;
            }
        };

        mapInstance.on('moveend', updateHandler);
        mapInstance.on('click', mapClickHandler);
        updateHandler();
    }

    function removeWebcamsLayer(mapInstance: maplibregl.Map) {
        if (updateHandler) mapInstance.off('moveend', updateHandler);
        if (mapClickHandler) mapInstance.off('click', mapClickHandler);
        // Don't abort controller - let background fetches complete
        // Fetcher deduplicates, so stale responses are ignored
        for (const m of markers) m.remove();
        markers = [];
        expandedElement = null;
        webcamFetcher.clear();
        updateHandler = null;
        mapClickHandler = null;
        abortController = null;
    }

    const unsubscribe = map.subscribe((m) => {
        if (m) {
            attachedMap = m;
            if ($showWebcams) addWebcamsLayer(m);
        } else attachedMap = null;
    });

    $effect(() => {
        const m = $map;
        if (!m) return;
        if ($showWebcams) {
            initWeatherStore();
            addWebcamsLayer(m);
        } else {
            removeWebcamsLayer(m);
        }
    });

    onDestroy(() => {
        if (attachedMap) removeWebcamsLayer(attachedMap);
        unsubscribe();
    });
</script>
