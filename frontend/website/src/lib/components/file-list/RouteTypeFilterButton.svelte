<script lang="ts">
    import FilterIcon from '@lucide/svelte/icons/filter';
    import * as Popover from '#lib/components/ui/popover/index.js';
    import { routingProfiles } from '#lib/components/toolbar/tools/routing/routing.js';
    import { formatRoutingProfileLabel } from '#lib/components/toolbar/tools/routing/routing-profile-metadata.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import { routeTypeFilter, toggleRouteTypeFilter } from '#lib/logic/route-type-filter.js';

    let filterOpen = $state(false);
    const routeTypes = Object.keys(routingProfiles);
    const routeFilterLabel = $derived(i18n._('toolbar.routing.activity_filter') ?? 'Route types');

    function formatRouteTypeLabel(type: string) {
        return formatRoutingProfileLabel(type, i18n._);
    }

    function clearRouteTypeFilter() {
        routeTypeFilter.set([]);
    }
</script>

<Popover.Root bind:open={filterOpen}>
    <Popover.Trigger
        class="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/80 bg-background/95 text-muted-foreground shadow-sm backdrop-blur hover:bg-accent hover:text-foreground"
        aria-label={routeFilterLabel}
        title={routeFilterLabel}
    >
        <FilterIcon size="14" class="shrink-0" />
        {#if $routeTypeFilter.length > 0}
            <span
                class="absolute -right-1 -top-1 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-medium leading-none text-background"
            >
                {$routeTypeFilter.length}
            </span>
        {/if}
    </Popover.Trigger>
    <Popover.Content side="bottom" align="start" sideOffset={8} class="w-56 p-3">
        <div class="flex flex-col gap-3">
            <div class="flex items-center justify-between gap-2">
                <p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {routeFilterLabel}
                </p>
                <button
                    type="button"
                    class="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                    onclick={clearRouteTypeFilter}
                    disabled={$routeTypeFilter.length === 0}
                >
                    Clear
                </button>
            </div>
            <div class="flex flex-col gap-1">
                {#each routeTypes as type}
                    <label
                        class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent"
                    >
                        <input
                            type="checkbox"
                            class="h-4 w-4"
                            checked={$routeTypeFilter.includes(type)}
                            onchange={() =>
                                routeTypeFilter.set(toggleRouteTypeFilter($routeTypeFilter, type))}
                        />
                        <span>{formatRouteTypeLabel(type)}</span>
                    </label>
                {/each}
            </div>
        </div>
    </Popover.Content>
</Popover.Root>
