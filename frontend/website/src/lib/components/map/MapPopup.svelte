<script lang="ts">
    import { TrackPoint, Waypoint } from 'gpx';
    import WaypointPopup from '$lib/components/map/gpx-layer/WaypointPopup.svelte';
    import TrackpointPopup from '$lib/components/map/gpx-layer/TrackpointPopup.svelte';
    import OverpassPopup from '$lib/components/map/layer-control/OverpassPopup.svelte';
    import PeakPopup from '$lib/components/map/peaks-layer/PeakPopup.svelte';
    import TrailMarkingPopup from '$lib/components/map/trail-marking/TrailMarkingPopup.svelte';
    import ProtectedAreaPopup from '$lib/components/map/protected-areas/ProtectedAreaPopup.svelte';
    import RacePopup from '$lib/components/map/races/RacePopup.svelte';
    import type { PopupItem } from '$lib/components/map/map-popup';
    import type { Writable } from 'svelte/store';

    let {
        item,
        onContainerReady,
    }: { item: Writable<PopupItem | null>; onContainerReady: (div: HTMLDivElement) => void } =
        $props();

    let container: HTMLDivElement | null = $state(null);

    $effect(() => {
        if (container) {
            onContainerReady(container);
        }
    });
</script>

<div bind:this={container}>
    {#if $item}
        {#if $item.item instanceof Waypoint}
            <WaypointPopup waypoint={$item} />
        {:else if $item.item instanceof TrackPoint}
            <TrackpointPopup trackpoint={$item} />
        {:else if $item.item?._type === 'trail-marking'}
            <TrailMarkingPopup item={$item} />
        {:else if $item.item?._type === 'peak'}
            <PeakPopup peak={$item} />
        {:else if $item.item?._type === 'protected-area'}
            <ProtectedAreaPopup area={$item} />
        {:else if $item.item?._type === 'race'}
            <RacePopup race={$item} />
        {:else}
            <OverpassPopup poi={$item} />
        {/if}
    {/if}
</div>
