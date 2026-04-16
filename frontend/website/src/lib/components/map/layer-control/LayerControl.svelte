<script lang="ts">
    import CustomControl from '$lib/components/map/custom-control/CustomControl.svelte';
    import LayerTree from './LayerTree.svelte';
    import { OverpassLayer } from './overpass-layer';
    import { Separator } from '$lib/components/ui/separator';
    import { ScrollArea } from '$lib/components/ui/scroll-area/index.js';
    import { Checkbox } from '$lib/components/ui/checkbox';
    import { Layers, SlidersHorizontal } from '@lucide/svelte';
    import { settings } from '$lib/logic/settings';
    import { map } from '$lib/components/map/map';
    import { peakFiltersOpen } from '$lib/components/map/peaks-layer/peaks-store';
    import { raceFiltersOpen } from '$lib/components/map/races/races-filters';

    let container: HTMLDivElement;
    let overpassLayer: OverpassLayer;

    const {
        currentBasemap,
        previousBasemap,
        currentOverlays,
        currentOverpassQueries,
        showPeaks,
        showProtectedAreas,
        showRaces,
        showStatshuntersTiles,
        showExploredTrails,
        selectedBasemapTree,
        selectedOverlayTree,
        selectedOverpassTree,
    } = settings;

    map.onLoad((_map: maplibregl.Map) => {
        if (overpassLayer) {
            overpassLayer.remove();
        }
        overpassLayer = new OverpassLayer(_map, map.layerEventManager!);
        overpassLayer.add();
    });

    let open = $state(false);
    function openLayerControl() {
        open = true;
    }
    function closeLayerControl() {
        open = false;
    }
    let cancelEvents = $state(false);
</script>

<CustomControl class="group min-w-[29px] min-h-[29px] overflow-hidden">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        bind:this={container}
        class="size-full"
        onmouseenter={openLayerControl}
        onmouseleave={closeLayerControl}
        onpointerenter={() => {
            if (!open) {
                cancelEvents = true;
                openLayerControl();
                setTimeout(() => {
                    cancelEvents = false;
                }, 500);
            }
        }}
    >
        <div
            class="flex flex-row justify-center items-center delay-100 transition-[opacity] duration-0 {open
                ? 'opacity-0 size-0 delay-0'
                : 'w-[29px] h-[29px]'}"
        >
            <Layers size="20" />
        </div>
        <div
            class="transition-[grid-template-rows grid-template-cols] grid grid-rows-[0fr] grid-cols-[0fr] duration-150 h-full {open
                ? 'grid-rows-[1fr] grid-cols-[1fr]'
                : ''} {cancelEvents ? 'pointer-events-none' : ''}"
        >
            <ScrollArea class="overflow-hidden">
                <div class="h-fit">
                    <div class="p-2 ml-1">
                        <LayerTree
                            layerTree={$selectedBasemapTree}
                            name="basemaps"
                            selected={$currentBasemap}
                            onselect={(value) => {
                                $previousBasemap = $currentBasemap;
                                $currentBasemap = value;
                            }}
                        />
                    </div>
                    <Separator class="w-full" />
                    <div class="p-2 ml-1">
                        {#if $currentOverlays}
                            <LayerTree
                                layerTree={$selectedOverlayTree}
                                name="overlays"
                                multiple={true}
                                bind:checked={$currentOverlays}
                            />
                            <Separator class="my-2" />
                            <div class="flex flex-col gap-2 pb-1">
                                <label class="flex items-center gap-2 text-sm">
                                    <Checkbox bind:checked={$showStatshuntersTiles} />
                                    <span>StatsHunters</span>
                                </label>
                                <label class="flex items-center gap-2 text-sm">
                                    <Checkbox bind:checked={$showProtectedAreas} />
                                    <span>Protected areas</span>
                                </label>
                                <label class="flex items-center gap-2 text-sm">
                                    <Checkbox bind:checked={$showPeaks} />
                                    <span>Peaks / Summited peaks</span>
                                    {#if $showPeaks}
                                        <button
                                            type="button"
                                            class="ml-auto flex items-center rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                                            title="Peak filters"
                                            onclick={() => peakFiltersOpen.set(true)}
                                        >
                                            <SlidersHorizontal size="14" />
                                        </button>
                                    {/if}
                                </label>
                                <label class="flex items-center gap-2 text-sm">
                                    <Checkbox bind:checked={$showRaces} />
                                    <span>Races</span>
                                    {#if $showRaces}
                                        <button
                                            type="button"
                                            class="ml-auto flex items-center rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                                            title="Race filters"
                                            onclick={() => raceFiltersOpen.set(true)}
                                        >
                                            <SlidersHorizontal size="14" />
                                        </button>
                                    {/if}
                                </label>
                                <label class="flex items-center gap-2 text-sm">
                                    <Checkbox bind:checked={$showExploredTrails} />
                                    <span>Explored trails</span>
                                </label>
                            </div>
                        {/if}
                    </div>
                    <Separator class="w-full" />
                    <div class="p-2 ml-1">
                        {#if $currentOverpassQueries}
                            <LayerTree
                                layerTree={$selectedOverpassTree}
                                name="overpass"
                                multiple={true}
                                bind:checked={$currentOverpassQueries}
                            />
                        {/if}
                    </div>
                </div>
            </ScrollArea>
        </div>
    </div>
</CustomControl>

<svelte:window
    on:click={(e: MouseEvent) => {
        const target = e.target as Node | null;
        if (open && !cancelEvents && target && container && !container.contains(target)) {
            closeLayerControl();
        }
    }}
/>
