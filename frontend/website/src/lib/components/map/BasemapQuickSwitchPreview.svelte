<script lang="ts">
    import maplibregl from 'maplibre-gl';
    import { onDestroy, onMount } from 'svelte';
    import {
        getBasemapPreviewStyle,
        type PreviewStyleInput,
    } from '$lib/components/map/basemap-quick-switch';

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

    function getPreviewState() {
        const next = getBasemapPreviewStyle(basemapKey, zoom, lng, lat, resolvedBasemapKey);
        return {
            resolvedBasemapKey: next.resolvedBasemapKey,
            style: next.style,
            styleKey: getStyleCacheKey(next.style),
        };
    }

    function getStyleCacheKey(style: PreviewStyleInput) {
        if (typeof style === 'string') return style;
        if (!style) return 'null';
        return JSON.stringify(style);
    }

    function cloneStyle(style: PreviewStyleInput) {
        if (typeof style === 'string' || style === null) return style;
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

        const next = getPreviewState();
        resolvedBasemapKey = next.resolvedBasemapKey;

        previewMap.jumpTo({
            center: [(tileBounds[0] + tileBounds[2]) / 2, (tileBounds[1] + tileBounds[3]) / 2],
            zoom,
            bearing: 0,
            pitch: 0,
        });
        if (next.style && next.styleKey !== appliedStyleKey) {
            appliedStyleKey = next.styleKey;
            previewMap.setStyle(cloneStyle(next.style));
            previewMap.once('style.load', fitTile);
        } else {
            previewMap.fitBounds(tileBounds, { animate: false, padding: 0, bearing: 0, pitch: 0 });
        }
    }

    onMount(() => {
        const initial = getPreviewState();
        resolvedBasemapKey = initial.resolvedBasemapKey;
        appliedStyleKey = initial.styleKey;

        previewMap = new maplibregl.Map({
            container,
            style:
                cloneStyle(initial.style) ??
                ({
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
                } satisfies maplibregl.StyleSpecification),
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
        });
        previewMap.once('load', fitTile);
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
