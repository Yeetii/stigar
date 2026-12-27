<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { map } from '#lib/components/map/map.js';
    import { basemapDebugInfo } from '#lib/components/map/style.js';
    import BasemapQuickSwitchPreview from '#lib/components/map/BasemapQuickSwitchPreview.svelte';
    import {
        QUICK_SWITCH_KEYS,
        getBoundBasemapEntries,
        getPreviewTileBounds,
        resolveBasemapKeyForView,
        snapToTileCenter,
        switchToBasemap,
    } from '#lib/components/map/basemap-quick-switch.js';
    import { isAerialBasemap } from '#lib/assets/layers.js';
    import { settings, type BasemapQuickSwitchKey } from '#lib/logic/settings.js';
    import { isTypingTarget } from '#lib/components/map/keyboard.js';
    import type maplibregl from 'maplibre-gl';

    const { basemapQuickSwitches } = settings;

    let mapInstance: maplibregl.Map | null = null;
    let center = $state({ lng: 0, lat: 0 });
    let zoom = $state(0);

    function updateView() {
        if (!mapInstance) return;
        const nextCenter = mapInstance.getCenter();
        center = { lng: nextCenter.lng, lat: nextCenter.lat };
        zoom = mapInstance.getZoom();
    }

    function basemapKeyFromKeyboard(event: KeyboardEvent): BasemapQuickSwitchKey | null {
        const fromCode =
            event.code.match(/^Digit([1-9])$/)?.[1] ?? event.code.match(/^Numpad([1-9])$/)?.[1];
        if (fromCode && QUICK_SWITCH_KEYS.includes(fromCode as BasemapQuickSwitchKey)) {
            return fromCode as BasemapQuickSwitchKey;
        }
        if (QUICK_SWITCH_KEYS.includes(event.key as BasemapQuickSwitchKey)) {
            return event.key as BasemapQuickSwitchKey;
        }
        return null;
    }

    function onKeyDown(event: KeyboardEvent) {
        if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
        const digit = basemapKeyFromKeyboard(event);
        if (!digit) return;

        const basemapKey = $basemapQuickSwitches[digit];
        if (!basemapKey) return;

        switchToBasemap(basemapKey);
        event.preventDefault();
    }

    const unsubscribe = map.subscribe((nextMap) => {
        if (mapInstance && mapInstance !== nextMap) {
            mapInstance.off('moveend', updateView);
            mapInstance.off('zoomend', updateView);
            mapInstance.off('style.load', updateView);
        }

        mapInstance = nextMap;
        if (nextMap) {
            nextMap.on('moveend', updateView);
            nextMap.on('zoomend', updateView);
            nextMap.on('style.load', updateView);
            updateView();
        }
    });

    onMount(() => {
        window.addEventListener('keydown', onKeyDown);
    });

    onDestroy(() => {
        window.removeEventListener('keydown', onKeyDown);
        unsubscribe();
        if (mapInstance) {
            mapInstance.off('moveend', updateView);
            mapInstance.off('zoomend', updateView);
            mapInstance.off('style.load', updateView);
        }
    });

    // Max tile zoom for preview bounds — beyond this the area gets too small to be useful.
    const PREVIEW_MAX_ZOOM = 14;

    const entries = $derived.by(() =>
        getBoundBasemapEntries($basemapQuickSwitches).map((entry) => {
            // Floor to integer: fitBounds always shows 1 tile regardless of zoom level,
            // but tile math (snapToTileCenter / getPreviewTileBounds) requires integer zoom.
            const previewZoom = Math.min(Math.floor(zoom), PREVIEW_MAX_ZOOM);
            const basemapKey = entry.basemapKey!;
            const resolvedBasemapKey = resolveBasemapKeyForView(
                basemapKey,
                zoom,
                center.lng,
                center.lat
            );
            const snappedCenter = snapToTileCenter(center.lng, center.lat, previewZoom);
            const tileBounds = getPreviewTileBounds(center.lng, center.lat, previewZoom);
            return {
                ...entry,
                basemapKey,
                resolvedBasemapKey,
                previewZoom,
                snappedCenter,
                tileBounds,
                isAerial: isAerialBasemap(resolvedBasemapKey),
                isActive:
                    $basemapDebugInfo.selectedBasemap === basemapKey ||
                    ($basemapDebugInfo.selectedBasemap === basemapKey &&
                        $basemapDebugInfo.activeBasemap === resolvedBasemapKey),
            };
        })
    );
</script>

{#if entries.length > 0}
    <div class="flex flex-row gap-1 shrink-0">
        {#each entries as entry (entry.key)}
            <button
                type="button"
                class="relative size-10 shrink-0 overflow-hidden rounded-md bg-background/95 shadow-sm ring-1 backdrop-blur transition-transform hover:scale-[1.05] {entry.isActive
                    ? 'ring-primary ring-2'
                    : 'ring-border/80'}"
                title={`${entry.key}: ${entry.basemapKey}`}
                aria-label={`Switch to basemap ${entry.basemapKey} with key ${entry.key}`}
                onclick={() => switchToBasemap(entry.basemapKey)}
            >
                <div
                    class="absolute inset-0"
                    style={entry.isAerial ? 'filter: brightness(1.4) contrast(1.05)' : ''}
                >
                    <BasemapQuickSwitchPreview
                        basemapKey={entry.basemapKey}
                        lng={entry.snappedCenter.lng}
                        lat={entry.snappedCenter.lat}
                        zoom={entry.previewZoom}
                        tileBounds={entry.tileBounds}
                    />
                </div>
                <div class="absolute inset-0 bg-black/15"></div>
                <span
                    class="absolute inset-0 flex items-center justify-center text-[20px] font-black leading-none text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95)]"
                >
                    {entry.key}
                </span>
            </button>
        {/each}
    </div>
{/if}
