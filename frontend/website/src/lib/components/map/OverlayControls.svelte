<script lang="ts">
    import { SlidersHorizontal } from '@lucide/svelte';
    import { settings } from '$lib/logic/settings';
    import { peakFiltersOpen } from '$lib/components/map/peaks-layer/peaks-store';
    import { i18n } from '$lib/i18n.svelte';
    import type { OverlayPackageId } from '$lib/logic/settings';
    import type { LayerTreeType } from '$lib/assets/layers';
    import RaceFiltersPanel from './races/RaceFiltersPanel.svelte';

    const { activeOverlayPackages, currentOverlays, currentOverpassQueries } = settings;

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
            <div class="flex flex-row flex-wrap items-center gap-1">
                {#if activePackages.includes('trails')}
                    {#each TRAIL_TYPES as trailId (trailId)}
                        {@const enabled = isTrailEnabled(trailId)}
                        <button
                            type="button"
                            class="pointer-events-auto flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs shadow-sm backdrop-blur transition-colors {enabled
                                ? 'bg-primary border-primary text-primary-foreground'
                                : 'bg-background/95 text-foreground hover:bg-accent'}"
                            onclick={() => toggleTrailType(trailId)}
                        >
                            {i18n._(`layers.label.${trailId}`, trailId)}
                        </button>
                    {/each}
                {/if}

                {#if activePackages.includes('poi')}
                    {#each poiCategories as cat (cat.id)}
                        <button
                            type="button"
                            class="pointer-events-auto flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs shadow-sm backdrop-blur transition-colors {cat.enabled
                                ? 'bg-primary border-primary text-primary-foreground'
                                : 'bg-background/95 text-foreground hover:bg-accent'}"
                            onclick={() => togglePoiCategory(cat.id)}
                        >
                            {i18n._(`layers.label.${cat.id}`, cat.id)}
                        </button>
                    {/each}
                {/if}
            </div>
        {/if}
    </div>
{/if}
