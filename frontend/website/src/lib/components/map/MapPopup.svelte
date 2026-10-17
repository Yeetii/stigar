<script lang="ts">
    import { TrackPoint, Waypoint } from 'gpx';
    import WaypointPopup from '#lib/components/map/gpx-layer/WaypointPopup.svelte';
    import TrackpointPopup from '#lib/components/map/gpx-layer/TrackpointPopup.svelte';
    import OverpassPopup from '#lib/components/map/layer-control/OverpassPopup.svelte';
    import PeakPopup from '#lib/components/map/peaks-layer/PeakPopup.svelte';
    import TrailMarkingPopup from '#lib/components/map/trail-marking/TrailMarkingPopup.svelte';
    import ProtectedAreaPopup from '#lib/components/map/protected-areas/ProtectedAreaPopup.svelte';
    import RacePopup from '#lib/components/map/races/RacePopup.svelte';
    import StatsHuntersTilePopup from '#lib/components/map/statshunters/StatsHuntersTilePopup.svelte';
    import WeatherStationPopup from '#lib/components/map/weather/WeatherStationPopup.svelte';
    import WebcamPopup from '#lib/components/map/weather/WebcamPopup.svelte';
    import type { PopupItem } from '#lib/components/map/map-popup.js';
    import type { Writable } from 'svelte/store';

    let {
        item,
        onContainerReady,
    }: { item: Writable<PopupItem | null>; onContainerReady: (div: HTMLDivElement) => void } =
        $props();

    let container: HTMLDivElement | null = $state(null);
    let currentIndex = $state(0);
    let activePopup: PopupItem | null = $state(null);

    $effect(() => {
        if (container) {
            onContainerReady(container);
        }
    });

    $effect(() => {
        if (!$item?.items || $item.items.length === 0) {
            currentIndex = 0;
            activePopup = $item;
            return;
        }

        const normalizedIndex = Math.min(Math.max($item.itemIndex ?? 0, 0), $item.items.length - 1);
        currentIndex = normalizedIndex;
        activePopup = $item.items[normalizedIndex];
    });

    function selectPopupIndex(index: number) {
        if (!$item?.items || $item.items.length === 0) return;
        const normalizedIndex = Math.min(Math.max(index, 0), $item.items.length - 1);
        item.set({ ...$item, itemIndex: normalizedIndex });
    }
</script>

<div bind:this={container}>
    <div class="popup-center-content flex flex-col items-center justify-center">
        {#if $item}
            {#if activePopup?.item instanceof Waypoint}
                <WaypointPopup waypoint={activePopup} />
            {:else if activePopup?.item instanceof TrackPoint}
                <TrackpointPopup trackpoint={activePopup} />
            {:else if activePopup?.item?._type === 'trail-marking'}
                <TrailMarkingPopup item={activePopup} />
            {:else if activePopup?.item?._type === 'peak'}
                <PeakPopup peak={activePopup} />
            {:else if activePopup?.item?._type === 'protected-area'}
                <ProtectedAreaPopup area={activePopup} />
            {:else if activePopup?.item?._type === 'race'}
                <RacePopup race={activePopup} />
            {:else if activePopup?.item?._type === 'statshunters-tile'}
                <StatsHuntersTilePopup tile={activePopup} />
            {:else if activePopup?.item?._type === 'weather-station'}
                <WeatherStationPopup station={activePopup} />
            {:else if activePopup?.item?._type === 'webcam'}
                <WebcamPopup webcam={activePopup} />
            {:else if activePopup}
                <OverpassPopup poi={activePopup} />
            {/if}
            {#if $item.items && $item.items.length > 1}
                <div class="mt-2 flex items-center gap-3 text-[18px] text-slate-200 p-[2px]">
                    <button
                        class="rounded-full w-8 h-8 flex items-center justify-center bg-slate-900/80 hover:bg-slate-800 transition-all"
                        onclick={() => selectPopupIndex(currentIndex - 1)}
                        disabled={currentIndex === 0}
                        aria-label="Previous item"
                    >
                        <span
                            class="flex items-center justify-center text-2xl font-black"
                            style="line-height:1"
                        >
                            <svg
                                width="22"
                                height="22"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="3.2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                class="chevron-icon"
                                style="display:block;margin:auto"
                            >
                                <polyline points="15 18 9 12 15 6" />
                            </svg>
                        </span>
                    </button>
                    <span class="font-semibold text-base select-none">
                        {currentIndex + 1}/{$item.items.length}
                    </span>
                    <button
                        class="rounded-full w-8 h-8 flex items-center justify-center bg-slate-900/80 hover:bg-slate-800 transition-all"
                        onclick={() => selectPopupIndex(currentIndex + 1)}
                        disabled={currentIndex === $item.items.length - 1}
                        aria-label="Next item"
                    >
                        <span
                            class="flex items-center justify-center text-2xl font-black"
                            style="line-height:1"
                        >
                            <svg
                                width="22"
                                height="22"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="3.2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                class="chevron-icon"
                                style="display:block;margin:auto;transform:scaleX(-1)"
                            >
                                <polyline points="15 18 9 12 15 6" />
                            </svg>
                        </span>
                    </button>
                </div>
            {/if}
        {/if}
    </div>
</div>
