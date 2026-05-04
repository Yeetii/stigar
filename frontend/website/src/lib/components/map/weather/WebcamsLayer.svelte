<script lang="ts">
    import { onDestroy } from 'svelte';
    import maplibregl from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { settings } from '$lib/logic/settings';
    import { webcamData, initWeatherStore, type Webcam } from './weather-store';

    const { showWebcams } = settings;
    const BASE_WIDTH = 360;
    const BASE_HEIGHT = 240;
    const MIN_ZOOM = 6.5;
    const MAX_ZOOM = 14;

    let expandedElement: HTMLElement | null = null;
    let attachedMap: maplibregl.Map | null = null;
    let markers: { marker: maplibregl.Marker; frame: HTMLElement }[] = [];

    function getWebcamName(webcam: Webcam) {
        const filename = webcam.url.split('/').pop()?.split('?')[0] ?? '';
        return ((webcam.location.id as string | undefined) ?? filename ?? 'Webcam').trim();
    }

    function createMarkerElement(webcam: Webcam) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'webcam-marker';
        element.title = getWebcamName(webcam);
        element.setAttribute('aria-label', `Open webcam ${getWebcamName(webcam)}`);

        const frame = document.createElement('span');
        frame.className = 'webcam-marker__frame';

        const image = document.createElement('img');
        image.className = 'webcam-marker__image';
        image.src = webcam.url;
        image.alt = getWebcamName(webcam);
        image.loading = 'lazy';
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => {
            element.classList.add('webcam-marker--broken');
        });
        image.addEventListener('load', () => {
            element.classList.remove('webcam-marker--broken');
        });

        const fallback = document.createElement('span');
        fallback.className = 'webcam-marker__fallback';
        fallback.setAttribute('aria-hidden', 'true');
        fallback.textContent = '📷';

        const pointer = document.createElement('span');
        pointer.className = 'webcam-marker__pointer';
        pointer.setAttribute('aria-hidden', 'true');

        frame.append(image, fallback);
        element.append(frame, pointer);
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

        return { element, frame };
    }

    function clearMarkers() {
        for (const { marker } of markers) {
            marker.remove();
        }
        markers = [];
        expandedElement = null;
    }

    function updateMarkerScale() {
        if (!attachedMap) return;
        const zoom = attachedMap.getZoom();
        const t = Math.max(0, Math.min(1, (zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)));
        const width = Math.round(BASE_WIDTH * t);
        const height = Math.round(BASE_HEIGHT * t);
        const hide = width < 10;
        for (const { marker, frame } of markers) {
            frame.style.width = `${width}px`;
            frame.style.height = `${height}px`;
            frame.style.visibility = hide ? 'hidden' : 'visible';
            marker.getElement().style.pointerEvents = hide ? 'none' : '';
        }
    }

    function renderMarkers() {
        const mapInstance = $map;
        clearMarkers();

        if (!mapInstance || !$showWebcams) {
            return;
        }

        for (const webcam of $webcamData) {
            if (webcam.location.geometry.type !== 'Point') continue;

            const { element, frame } = createMarkerElement(webcam);
            const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
                .setLngLat(webcam.location.geometry.coordinates)
                .addTo(mapInstance);

            markers.push({ marker, frame });
        }

        updateMarkerScale();
    }

    function collapseExpanded() {
        if (expandedElement) {
            expandedElement.classList.remove('webcam-marker--expanded');
            expandedElement = null;
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            if (attachedMap !== mapInstance) {
                attachedMap?.off('zoom', updateMarkerScale);
                attachedMap?.off('click', collapseExpanded);
                mapInstance.on('zoom', updateMarkerScale);
                mapInstance.on('click', collapseExpanded);
                attachedMap = mapInstance;
            }
            renderMarkers();
        } else {
            attachedMap?.off('zoom', updateMarkerScale);
            attachedMap?.off('click', collapseExpanded);
            attachedMap = null;
            clearMarkers();
        }
    });

    $effect(() => {
        if ($showWebcams) {
            initWeatherStore();
        }
        renderMarkers();
    });

    $effect(() => {
        $webcamData;
        renderMarkers();
    });

    onDestroy(() => {
        attachedMap?.off('zoom', updateMarkerScale);
        attachedMap?.off('click', collapseExpanded);
        unsubscribe();
        clearMarkers();
    });
</script>

<style>
    /* Markers are created imperatively via document.createElement so Svelte's
       scoped attribute is never applied. All rules must be :global. */
    :global(.webcam-marker) {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0;
        border: 0;
        background: transparent;
        padding: 0;
        cursor: pointer;
    }

    :global(.webcam-marker__frame) {
        position: relative;
        width: 0;
        height: 0;
        overflow: hidden;
        border: 2px solid rgb(255 255 255 / 0.95);
        border-radius: 10px;
        background: rgb(15 23 42 / 0.9);
        box-shadow: 0 8px 20px rgb(15 23 42 / 0.22);
        visibility: hidden;
    }

    :global(.webcam-marker__image),
    :global(.webcam-marker__fallback) {
        position: absolute;
        inset: 0;
        height: 100%;
        width: 100%;
    }

    :global(.webcam-marker__image) {
        display: block;
        object-fit: cover;
        background: rgb(226 232 240);
    }

    :global(.webcam-marker__fallback) {
        display: none;
        align-items: center;
        justify-content: center;
        font-size: 2rem;
        line-height: 1;
        color: white;
    }

    :global(.webcam-marker--broken .webcam-marker__image) {
        display: none;
    }

    :global(.webcam-marker--broken .webcam-marker__fallback) {
        display: flex;
    }

    :global(.webcam-marker__pointer) {
        height: 0;
        width: 0;
        border-left: 7px solid transparent;
        border-right: 7px solid transparent;
        border-top: 10px solid rgb(255 255 255 / 0.95);
        filter: drop-shadow(0 4px 6px rgb(15 23 42 / 0.18));
        transform: translateY(-1px);
    }

    :global(.webcam-marker--expanded) {
        z-index: 9999 !important;
    }

    :global(.webcam-marker--expanded .webcam-marker__frame) {
        transform: scale(4);
        transform-origin: bottom center;
        box-shadow: 0 16px 40px rgb(15 23 42 / 0.4);
    }
</style>
