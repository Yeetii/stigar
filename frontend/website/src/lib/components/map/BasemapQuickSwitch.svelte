<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { map } from '$lib/components/map/map';
    import { basemapDebugInfo } from '$lib/components/map/style';
    import BasemapQuickSwitchPreview from '$lib/components/map/BasemapQuickSwitchPreview.svelte';
    import {
        QUICK_SWITCH_KEYS,
        getBoundBasemapEntries,
        resolveBasemapKeyForView,
        switchToBasemap,
    } from '$lib/components/map/basemap-quick-switch';
    import { settings, type BasemapQuickSwitchKey } from '$lib/logic/settings';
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

    function isTypingTarget(target: EventTarget | null) {
        return (
            target instanceof HTMLElement &&
            (target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.tagName === 'SELECT' ||
                target.isContentEditable ||
                target.role === 'combobox' ||
                target.role === 'textbox' ||
                target.role === 'menu' ||
                target.role === 'menuitem' ||
                target.role === 'menuitemradio' ||
                target.role === 'menuitemcheckbox')
        );
    }

    function onKeyDown(event: KeyboardEvent) {
        if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
        if (!QUICK_SWITCH_KEYS.includes(event.key as BasemapQuickSwitchKey)) return;

        const basemapKey = $basemapQuickSwitches[event.key as BasemapQuickSwitchKey];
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

    const entries = $derived.by(() =>
        getBoundBasemapEntries($basemapQuickSwitches).map((entry) => {
            const basemapKey = entry.basemapKey!;
            const resolvedBasemapKey = resolveBasemapKeyForView(
                basemapKey,
                zoom,
                center.lng,
                center.lat
            );
            return {
                ...entry,
                basemapKey,
                resolvedBasemapKey,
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
                class="relative size-8 shrink-0 overflow-hidden rounded-md bg-background/95 shadow-sm ring-1 backdrop-blur transition-transform hover:scale-[1.05] {entry.isActive
                    ? 'ring-primary ring-2'
                    : 'ring-border/80'}"
                title={`${entry.key}: ${entry.basemapKey}`}
                aria-label={`Switch to basemap ${entry.basemapKey} with key ${entry.key}`}
                onclick={() => switchToBasemap(entry.basemapKey)}
            >
                <BasemapQuickSwitchPreview
                    basemapKey={entry.basemapKey}
                    lng={center.lng}
                    lat={center.lat}
                    {zoom}
                />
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
