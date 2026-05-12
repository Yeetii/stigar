<script lang="ts">
    import { onMount, onDestroy } from 'svelte';
    import { SlidersHorizontal } from '@lucide/svelte';
    import { settings } from '$lib/logic/settings';
    import { peakFiltersOpen } from '$lib/components/map/peaks-layer/peaks-store';
    import { i18n } from '$lib/i18n.svelte';
    import {
        currentRadarFrameTime,
        radarData,
        manualRadarFrameIndex,
    } from '$lib/components/map/weather/weather-store';
    import { isTypingTarget } from '$lib/components/map/keyboard';
    import SubToggleButton from '$lib/components/map/SubToggleButton.svelte';
    import type { OverlayPackageId } from '$lib/components/map/overlay-quick-switch-config';
    import type { LayerTreeType } from '$lib/assets/layers';
    import { activeSession } from '$lib/stores/session-store';
    import RaceFiltersPanel from './races/RaceFiltersPanel.svelte';

    const {
        activeOverlayPackages,
        currentOverlays,
        currentOverpassQueries,
        showExploredTrails,
        showWeatherStations,
        showWebcams,
        showWeatherRadar,
    } = settings;

    const activePackages = $derived<OverlayPackageId[]>($activeOverlayPackages ?? []);

    // --- Waymarked trail types for the Trails package ---
    const TRAIL_TYPES = [
        'waymarkedTrailsHiking',
        'waymarkedTrailsCycling',
        'waymarkedTrailsMTB',
        'waymarkedTrailsSkating',
        'waymarkedTrailsHorseRiding',
        'waymarkedTrailsWinter',
    ] as const;

    const VISITED_HIGHWAYS_TOGGLE = {
        id: 'visitedHighways',
        hotkey: 'v',
        label: 'Visited',
    } as const;

    function isTrailEnabled(id: string): boolean {
        const overlays = $currentOverlays;
        const wt = (overlays?.overlays as LayerTreeType | undefined)?.world as
            | LayerTreeType
            | undefined;
        const trails = wt?.waymarked_trails as LayerTreeType | undefined;
        return trails?.[id] === true;
    }

    function toggleTrailType(id: string) {
        settings.currentOverlays.update((overlays) => {
            if (!overlays) return overlays;
            const world = (overlays.overlays as LayerTreeType | undefined)?.world as
                | LayerTreeType
                | undefined;
            const wt = world?.waymarked_trails as LayerTreeType | undefined;
            if (!wt) return overlays;
            return {
                ...overlays,
                overlays: {
                    ...(overlays.overlays as LayerTreeType),
                    world: {
                        ...(world as LayerTreeType),
                        waymarked_trails: {
                            ...wt,
                            [id]: !wt[id],
                        },
                    },
                },
            };
        });
    }

    function toggleVisitedHighways() {
        showExploredTrails.set(!$showExploredTrails);
    }

    // --- POI categories for the POI package ---
    function getPoiCategories(): Array<{ id: string; enabled: boolean }> {
        const queries = $currentOverpassQueries;
        const poi = queries?.points_of_interest as LayerTreeType | undefined;
        if (!poi) return [];
        return Object.keys(poi).map((id) => {
            const sub = poi[id];
            const enabled =
                typeof sub === 'boolean'
                    ? sub
                    : Object.values(sub as LayerTreeType).some((v) => v === true);
            return { id, enabled };
        });
    }

    function togglePoiCategory(categoryId: string) {
        settings.currentOverpassQueries.update((queries) => {
            if (!queries) return queries;
            const poi = queries.points_of_interest as LayerTreeType | undefined;
            if (!poi) return queries;
            const sub = poi[categoryId];
            if (typeof sub === 'boolean') {
                return {
                    ...queries,
                    points_of_interest: { ...poi, [categoryId]: !sub },
                };
            }
            const subTree = sub as LayerTreeType;
            const allEnabled = Object.values(subTree).every((v) => v === true);
            const toggled: LayerTreeType = {};
            for (const key of Object.keys(subTree)) {
                toggled[key] = !allEnabled;
            }
            return {
                ...queries,
                points_of_interest: { ...poi, [categoryId]: toggled },
            };
        });
    }

    const poiCategories = $derived(getPoiCategories());

    const radarFrames = $derived($radarData?.radar ?? []);
    const radarSliderMax = $derived(Math.max(0, radarFrames.length - 1));
    const radarSliderValue = $derived($manualRadarFrameIndex ?? radarSliderMax);

    const radarTimestampLabel = $derived(
        $currentRadarFrameTime
            ? new Date($currentRadarFrameTime).toLocaleTimeString(undefined, {
                  weekday: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
              })
            : null
    );

    // Weather sub-toggle items. Letters avoid overlay quick-switch keys (q w e r t y u)
    // and trail keys (h c m k o i).
    const WEATHER_ITEMS = [
        { key: 's', label: 'Stations' },
        { key: 'b', label: 'Webcams' },
        { key: 'a', label: 'Radar' },
    ] as const;

    type WeatherKey = (typeof WEATHER_ITEMS)[number]['key'];

    function isWeatherItemActive(key: WeatherKey): boolean {
        if (key === 's') return $showWeatherStations;
        if (key === 'b') return $showWebcams;
        return $showWeatherRadar;
    }

    function toggleWeatherItem(key: WeatherKey) {
        if (key === 's') showWeatherStations.set(!$showWeatherStations);
        else if (key === 'b') showWebcams.set(!$showWebcams);
        else showWeatherRadar.set(!$showWeatherRadar);
    }

    // Hotkey assignments for trail sub-toggles. Letters avoid overlay quick-switch
    // keys (q w e r t y u) and weather keys (s b a).
    const TRAIL_HOTKEYS: Record<string, string> = {
        waymarkedTrailsHiking: 'h',
        waymarkedTrailsCycling: 'c',
        waymarkedTrailsMTB: 'm',
        waymarkedTrailsSkating: 'k', // s(k)ating — s is taken
        waymarkedTrailsHorseRiding: 'o', // h(o)rse   — h is taken
        waymarkedTrailsWinter: 'i', // w(i)nter   — w is taken
    };

    type SubHotkey = { code: string; packageId: OverlayPackageId; action: () => void };

    const SUB_HOTKEYS: SubHotkey[] = [
        ...WEATHER_ITEMS.map(({ key }) => ({
            code: `Key${key.toUpperCase()}`,
            packageId: 'weather' as OverlayPackageId,
            action: () => toggleWeatherItem(key),
        })),
        ...($activeSession
            ? [
                  {
                      code: `Key${VISITED_HIGHWAYS_TOGGLE.hotkey.toUpperCase()}`,
                      packageId: 'trails' as OverlayPackageId,
                      action: toggleVisitedHighways,
                  },
              ]
            : []),
        ...Object.entries(TRAIL_HOTKEYS).map(([trailId, key]) => ({
            code: `Key${key.toUpperCase()}`,
            packageId: 'trails' as OverlayPackageId,
            action: () => toggleTrailType(trailId),
        })),
    ];

    function onKeyDown(event: KeyboardEvent) {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        if (isTypingTarget(event.target)) return;
        const hotkey = SUB_HOTKEYS.find(
            (h) => h.code === event.code && activePackages.includes(h.packageId)
        );
        if (!hotkey) return;
        hotkey.action();
        event.preventDefault();
    }

    onMount(() => window.addEventListener('keydown', onKeyDown));
    onDestroy(() => window.removeEventListener('keydown', onKeyDown));
</script>

{#if activePackages.length > 0}
    <div class="flex flex-col items-start gap-1.5">
        {#if activePackages.includes('races')}
            <div
                class="pointer-events-auto flex flex-col gap-1.5 rounded-lg border bg-background/95 p-2 shadow-sm backdrop-blur"
            >
                <RaceFiltersPanel />
            </div>
        {/if}

        {#if activePackages.includes('peaks-parks')}
            <button
                type="button"
                class="pointer-events-auto flex items-center gap-1.5 rounded-md border bg-background/95 px-2 py-1 text-xs shadow-sm backdrop-blur hover:bg-accent"
                onclick={() => peakFiltersOpen.set(true)}
            >
                <SlidersHorizontal size={12} />
                Peak filters
            </button>
        {/if}

        {#if activePackages.includes('trails') || activePackages.includes('poi')}
            <div
                class="overlay-controls-row flex flex-row items-center gap-1 overflow-x-auto sm:flex-wrap"
            >
                {#if activePackages.includes('trails')}
                    {#if $activeSession}
                        <SubToggleButton
                            active={$showExploredTrails}
                            onclick={toggleVisitedHighways}
                        >
                            <span class="opacity-50">({VISITED_HIGHWAYS_TOGGLE.hotkey})</span>
                            {i18n._(
                                `layers.label.${VISITED_HIGHWAYS_TOGGLE.id}`,
                                VISITED_HIGHWAYS_TOGGLE.label
                            )}
                        </SubToggleButton>
                    {/if}

                    {#each TRAIL_TYPES as trailId (trailId)}
                        {@const key = TRAIL_HOTKEYS[trailId]}
                        <SubToggleButton
                            active={isTrailEnabled(trailId)}
                            onclick={() => toggleTrailType(trailId)}
                        >
                            {#if key}<span class="opacity-50">({key})</span>{/if}
                            {i18n._(`layers.label.${trailId}`, trailId)}
                        </SubToggleButton>
                    {/each}
                {/if}

                {#if activePackages.includes('poi')}
                    {#each poiCategories as cat (cat.id)}
                        <SubToggleButton
                            active={cat.enabled}
                            onclick={() => togglePoiCategory(cat.id)}
                        >
                            {i18n._(`layers.label.${cat.id}`, cat.id)}
                        </SubToggleButton>
                    {/each}
                {/if}
            </div>
        {/if}

        {#if activePackages.includes('weather')}
            <div class="flex flex-col items-start gap-1">
                {#if $showWeatherRadar && radarFrames.length > 0}
                    <div
                        class="pointer-events-auto flex w-48 flex-col gap-1 rounded-md border bg-background/95 px-2 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur"
                    >
                        <div class="flex items-center justify-between">
                            <span>Radar</span>
                            {#if radarTimestampLabel}
                                <span class="font-mono">{radarTimestampLabel}</span>
                            {/if}
                        </div>
                        <input
                            type="range"
                            min="0"
                            max={radarSliderMax}
                            value={radarSliderValue}
                            class="w-full accent-primary"
                            oninput={(e) => {
                                const v = Number((e.target as HTMLInputElement).value);
                                manualRadarFrameIndex.set(v === radarSliderMax ? null : v);
                            }}
                        />
                    </div>
                {/if}
                <div
                    class="overlay-controls-row flex flex-row items-center gap-1 overflow-x-auto sm:flex-wrap"
                >
                    {#each WEATHER_ITEMS as item (item.key)}
                        <SubToggleButton
                            active={isWeatherItemActive(item.key)}
                            onclick={() => toggleWeatherItem(item.key)}
                        >
                            <span class="opacity-50">({item.key})</span>{item.label}
                        </SubToggleButton>
                    {/each}
                </div>
            </div>
        {/if}
    </div>
{/if}

<style lang="postcss">
    .overlay-controls-row {
        max-width: min(100%, 100vw - 6rem);
        -webkit-overflow-scrolling: touch;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
        -ms-overflow-style: none;
    }

    .overlay-controls-row::-webkit-scrollbar {
        display: none;
    }

    .overlay-controls-row :global(button) {
        flex-shrink: 0;
    }

    @media (min-width: 640px) {
        .overlay-controls-row {
            max-width: 100%;
            overflow-x: visible;
        }
    }
</style>
