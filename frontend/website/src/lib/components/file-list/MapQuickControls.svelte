<script lang="ts">
    import BasemapQuickSwitch from '#lib/components/map/BasemapQuickSwitch.svelte';
    import OverlayQuickSwitch from '#lib/components/map/OverlayQuickSwitch.svelte';
    import OverlayControls from '#lib/components/map/OverlayControls.svelte';

    let { bottom, marginBottom }: { bottom: string; marginBottom: string } = $props();
</script>

<div
    class="pointer-events-none absolute left-0 z-30 w-full"
    style:bottom
    style:margin-bottom={marginBottom}
>
    <div class="pointer-events-none flex flex-col items-start gap-1 px-1">
        <div class="pointer-events-auto px-0.5">
            <OverlayControls />
        </div>
        <div
            class="map-quick-switches pointer-events-auto h-10 w-fit max-w-full overflow-x-auto sm:overflow-visible"
        >
            <div class="flex w-max items-start gap-2">
                <BasemapQuickSwitch />
                <OverlayQuickSwitch />
            </div>
        </div>
    </div>
</div>

<style lang="postcss">
    .map-quick-switches {
        -webkit-overflow-scrolling: touch;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
        -ms-overflow-style: none;
    }

    .map-quick-switches::-webkit-scrollbar {
        display: none;
    }
</style>
