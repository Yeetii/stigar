<script lang="ts">
    import { onDestroy } from 'svelte';
    import maplibregl from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { settings } from '$lib/logic/settings';
    import { initWeatherStore } from './weather-store';

    const { showWebcams } = settings;

    const WEATHER_API_BASE =
        import.meta.env.PUBLIC_WEATHER_API_URL ?? 'https://func-weather-prod.azurewebsites.net/api';

    const PROTOCOL = 'webcam-tile';
    const SOURCE_ID = 'webcams-source';
    const LAYER_ID = 'webcams-layer';

    let attachedMap: maplibregl.Map | null = null;
    let expandedElement: HTMLElement | null = null;
    const markerMap = new Map<
        string,
        { marker: maplibregl.Marker; element: HTMLElement; inner: HTMLElement; ts: HTMLElement }
    >();

    function createMarkerElement(title: string, fetchedAt?: string) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'webcam-marker';
        element.title = title;
        element.setAttribute('aria-label', `Webcam: ${title}`);

        const inner = document.createElement('div');
        inner.className = 'webcam-marker__inner';

        const frame = document.createElement('span');
        frame.className = 'webcam-marker__frame';

        const image = document.createElement('img');
        image.className = 'webcam-marker__image';
        image.alt = title;
        image.loading = 'lazy';
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';

        const timestamp = document.createElement('span');
        timestamp.className = 'webcam-marker__timestamp';
        timestamp.setAttribute('aria-hidden', 'true');
        if (fetchedAt) {
            timestamp.textContent = new Date(fetchedAt).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            });
        }
        timestamp.style.visibility = 'hidden';

        const pointer = document.createElement('span');
        pointer.className = 'webcam-marker__pointer';
        pointer.setAttribute('aria-hidden', 'true');

        frame.append(image, timestamp);
        inner.append(frame, pointer);
        element.append(inner);

        element.addEventListener('click', (event) => {
            event.stopPropagation();
            if (expandedElement && expandedElement !== element) {
                expandedElement.classList.remove('webcam-marker--expanded');
            }
            element.classList.toggle('webcam-marker--expanded');
            expandedElement = element.classList.contains('webcam-marker--expanded')
                ? element
                : null;
        });

        return { element, image, inner, ts: timestamp };
    }

    function clearMarkers() {
        for (const { marker } of markerMap.values()) {
            marker.remove();
        }
        markerMap.clear();
        expandedElement = null;
    }

    function applyZoomToElement(zoom: number, inner: HTMLElement, ts: HTMLElement) {
        inner.style.transform = `scale(${Math.max(0, Math.min(1, zoom - 5))})`;
        ts.style.visibility = zoom >= 9 ? 'visible' : 'hidden';
    }

    function updateMarkersForZoom(zoom: number) {
        for (const { inner, ts } of markerMap.values()) {
            applyZoomToElement(zoom, inner, ts);
        }
    }

    let zoomHandler: (() => void) | null = null;
    let lastZoom: number | null = null;

    function addMarkersFromFeatures(
        features: GeoJSON.Feature<
            GeoJSON.Point,
            { name?: string; imageUrl?: string; fetchedAt?: string }
        >[]
    ) {
        const mapInstance = attachedMap;
        if (!mapInstance) return;

        for (const feature of features) {
            if (feature.geometry.type !== 'Point') continue;

            // Use imageUrl as the unique key, fall back to coordinates
            const id = feature.properties.imageUrl ?? feature.geometry.coordinates.join(',');
            if (markerMap.has(id)) continue;

            const { element, image, inner, ts } = createMarkerElement(
                feature.properties.name || 'Webcam',
                feature.properties.fetchedAt
            );
            if (feature.properties.imageUrl) {
                image.src = feature.properties.imageUrl;
            }

            // Apply current zoom immediately
            applyZoomToElement(mapInstance.getZoom(), inner, ts);

            const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
                .setLngLat(feature.geometry.coordinates as maplibregl.LngLatLike)
                .addTo(mapInstance);

            markerMap.set(id, { marker, element, inner, ts });
        }
    }

    // Register a custom protocol so MapLibre owns tile fetching.
    // The handler fetches each GeoJSON tile and creates markers as a side effect,
    // then returns a transparent 1×1 image to satisfy the raster source.
    maplibregl.addProtocol(PROTOCOL, async (params, abortController) => {
        const tileUrl = params.url.replace(`${PROTOCOL}://`, `${WEATHER_API_BASE}/webcams/`);
        try {
            const response = await fetch(tileUrl, { signal: abortController.signal });
            if (response.ok) {
                const data = (await response.json()) as GeoJSON.FeatureCollection<
                    GeoJSON.Point,
                    { name?: string; imageUrl?: string; fetchedAt?: string }
                >;
                addMarkersFromFeatures(data.features ?? []);
            }
        } catch {
            // Silently ignore fetch / abort errors
        }
        // Return a transparent 1×1 bitmap; the raster layer is invisible (opacity 0)
        const canvas = new OffscreenCanvas(1, 1);
        return { data: await createImageBitmap(canvas) };
    });

    function addWebcamsLayer(mapInstance: maplibregl.Map) {
        if (mapInstance.getSource(SOURCE_ID)) return;
        mapInstance.addSource(SOURCE_ID, {
            type: 'raster',
            tiles: [`${PROTOCOL}://{z}/{x}/{y}`],
            tileSize: 256,
            maxzoom: 8,
        });
        mapInstance.addLayer({
            id: LAYER_ID,
            type: 'raster',
            source: SOURCE_ID,
            paint: { 'raster-opacity': 0 },
        });
        zoomHandler = () => {
            const zoom = mapInstance.getZoom();
            if (zoom === lastZoom) return;
            lastZoom = zoom;
            updateMarkersForZoom(zoom);
        };
        mapInstance.on('render', zoomHandler);
        updateMarkersForZoom(mapInstance.getZoom());
    }

    function removeWebcamsLayer(mapInstance: maplibregl.Map) {
        if (zoomHandler) {
            mapInstance.off('render', zoomHandler);
            zoomHandler = null;
            lastZoom = null;
        }
        if (mapInstance.getLayer(LAYER_ID)) mapInstance.removeLayer(LAYER_ID);
        if (mapInstance.getSource(SOURCE_ID)) mapInstance.removeSource(SOURCE_ID);
    }

    function collapseExpanded() {
        if (expandedElement) {
            expandedElement.classList.remove('webcam-marker--expanded');
            expandedElement = null;
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            attachedMap = mapInstance;
            if ($showWebcams) {
                addWebcamsLayer(mapInstance);
                mapInstance.on('click', collapseExpanded);
            }
        } else {
            attachedMap = null;
        }
    });

    $effect(() => {
        const mapInstance = $map;
        if (!mapInstance) return;

        if ($showWebcams) {
            initWeatherStore();
            addWebcamsLayer(mapInstance);
        } else {
            removeWebcamsLayer(mapInstance);
            clearMarkers();
        }
    });

    onDestroy(() => {
        if (attachedMap) {
            removeWebcamsLayer(attachedMap);
            attachedMap.off('click', collapseExpanded);
        }
        clearMarkers();
        maplibregl.removeProtocol(PROTOCOL);
        unsubscribe();
    });
</script>

<style>
    :global(.webcam-marker) {
        display: block;
        border: 0;
        background: transparent;
        padding: 0;
        cursor: pointer;
    }

    :global(.webcam-marker__inner) {
        display: flex;
        flex-direction: column;
        align-items: center;
        transform-origin: bottom center;
    }

    :global(.webcam-marker__frame) {
        position: relative;
        width: 120px;
        height: 80px;
        overflow: hidden;
        border: 2px solid rgb(255 255 255 / 0.95);
        border-radius: 8px;
        background: rgb(15 23 42 / 0.9);
        box-shadow: 0 4px 12px rgb(15 23 42 / 0.3);
    }

    :global(.webcam-marker__image) {
        position: absolute;
        inset: 0;
        height: 100%;
        width: 100%;
        display: block;
        object-fit: cover;
        background: rgb(226 232 240);
    }

    :global(.webcam-marker__timestamp) {
        position: absolute;
        bottom: 4px;
        left: 0;
        right: 0;
        text-align: center;
        font-size: 0.6rem;
        font-weight: 600;
        line-height: 1.2;
        color: rgb(255 255 255 / 0.9);
        text-shadow: 0 1px 3px rgb(0 0 0 / 0.8);
        pointer-events: none;
        white-space: nowrap;
    }

    :global(.webcam-marker__pointer) {
        height: 0;
        width: 0;
        border-left: 7px solid transparent;
        border-right: 7px solid transparent;
        border-top: 10px solid rgb(255 255 255 / 0.95);
        filter: drop-shadow(0 2px 4px rgb(15 23 42 / 0.2));
        transform: translateY(-1px);
    }

    :global(.webcam-marker--expanded) {
        z-index: 9999 !important;
    }

    :global(.webcam-marker--expanded .webcam-marker__frame) {
        width: 360px;
        height: 240px;
        transform: scale(1);
        box-shadow: 0 16px 40px rgb(15 23 42 / 0.4);
    }
</style>
