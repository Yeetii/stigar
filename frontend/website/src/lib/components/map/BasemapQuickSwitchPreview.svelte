<script lang="ts">
    import * as maplibregl from 'maplibre-gl';
    import { onDestroy, onMount } from 'svelte';
    import {
        getBasemapPreviewStyle,
        type PreviewStyleInput,
    } from '#lib/components/map/basemap-quick-switch.js';
    import { rewriteMapTilerUrl } from '#lib/maptiler.js';

    let {
        basemapKey,
        lng,
        lat,
        zoom,
        tileBounds,
    }: {
        basemapKey: string;
        lng: number;
        lat: number;
        zoom: number;
        tileBounds: [number, number, number, number];
    } = $props();

    let container: HTMLDivElement;
    let previewMap: maplibregl.Map | null = null;
    let resolvedBasemapKey: string | null = null;
    let appliedStyleKey = '';
    let appliedTileBoundsKey = '';
    let previewRequestId = 0;

    async function getPreviewState() {
        const next = await getBasemapPreviewStyle(basemapKey, zoom, lng, lat, resolvedBasemapKey);
        return {
            resolvedBasemapKey: next.resolvedBasemapKey,
            style: next.style,
            styleKey: getStyleCacheKey(next.style),
        };
    }

    function getStyleCacheKey(style: PreviewStyleInput) {
        if (!style) return 'null';
        return JSON.stringify(style);
    }

    function getTileBoundsKey(bounds: [number, number, number, number]) {
        return bounds.join(',');
    }

    function cloneStyle(style: PreviewStyleInput) {
        if (style === null) return style;
        return structuredClone(style);
    }

    function fitTile() {
        if (!previewMap) return;
        requestAnimationFrame(() => {
            previewMap?.resize();
            previewMap?.fitBounds(tileBounds, { animate: false, padding: 0, bearing: 0, pitch: 0 });
        });
    }

    async function syncPreview() {
        if (!previewMap) return;

        const requestId = ++previewRequestId;
        const next = await getPreviewState();
        if (!previewMap || requestId !== previewRequestId) return;
        const nextTileBoundsKey = getTileBoundsKey(tileBounds);
        resolvedBasemapKey = next.resolvedBasemapKey;

        if (next.style && next.styleKey !== appliedStyleKey) {
            appliedStyleKey = next.styleKey;
            appliedTileBoundsKey = nextTileBoundsKey;
            previewMap.setStyle(cloneStyle(next.style));
            previewMap.once('style.load', fitTile);
        } else if (nextTileBoundsKey !== appliedTileBoundsKey) {
            appliedTileBoundsKey = nextTileBoundsKey;
            previewMap.fitBounds(tileBounds, { animate: false, padding: 0, bearing: 0, pitch: 0 });
        }
    }

    onMount(() => {
        appliedTileBoundsKey = getTileBoundsKey(tileBounds);

        previewMap = new maplibregl.Map({
            container,
            style: {
                version: 8,
                sources: {},
                layers: [
                    {
                        id: 'preview-background',
                        type: 'background',
                        paint: {
                            'background-color': '#36536b',
                        },
                    },
                ],
            } satisfies maplibregl.StyleSpecification,
            bounds: tileBounds,
            fitBoundsOptions: { padding: 0, animate: false },
            attributionControl: false,
            boxZoom: false,
            doubleClickZoom: false,
            dragPan: false,
            dragRotate: false,
            interactive: false,
            keyboard: false,
            pitchWithRotate: false,
            scrollZoom: false,
            touchPitch: false,
            touchZoomRotate: false,
            // Previews are 40px thumbnails: 1x avoids 9x pixel work at DPR 3.
            pixelRatio: 1,
            fadeDuration: 0,
            maxTileCacheSize: 8,
            transformRequest: (url: string) => ({
                url: rewriteMapTilerUrl(url),
            }),
        });
        previewMap.once('load', fitTile);
        void syncPreview();
    });

    $effect(() => {
        if (!previewMap) return;
        void syncPreview();
    });

    onDestroy(() => {
        previewMap?.remove();
    });
</script>

<div bind:this={container} class="absolute inset-0 pointer-events-none"></div>

<style>
    :global(.maplibregl-map),
    :global(.maplibregl-canvas-container),
    :global(.maplibregl-canvas) {
        width: 100%;
        height: 100%;
    }
</style>
