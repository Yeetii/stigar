<script lang="ts">
    import { onMount, setContext } from 'svelte';
    import FilterIcon from '@lucide/svelte/icons/filter';
    import FileListNodeStore from '$lib/components/file-list/FileListNodeStore.svelte';
    import * as Popover from '$lib/components/ui/popover';
    import { library, getChildren, getFileIdFromRef, isFileRef } from '$lib/logic/library';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { ListFileItem } from '$lib/components/file-list/file-list';
    import { selection } from '$lib/logic/selection';
    import { i18n } from '$lib/i18n.svelte';
    import { routingProfiles } from '$lib/components/toolbar/tools/routing/routing';
    import { settings } from '$lib/logic/settings';
    import {
        routeTypeFilter,
        matchesRouteTypeFilter,
        shouldShowFileForRouteTypeFilter,
    } from '$lib/logic/route-type-filter';

    setContext('orientation', 'horizontal');
    setContext('recursive', false);

    const { treeFileView } = settings;
    const routeTypes = Object.keys(routingProfiles);
    let filterOpen = $state(false);
    const routeFilterLabel = $derived(i18n._('toolbar.routing.activity_filter') ?? 'Route types');

    function formatRouteTypeLabel(type: string) {
        const key = `toolbar.routing.activities.${type}`;
        const translated = i18n._(key);
        if (translated && translated !== key) {
            return translated;
        }

        return type
            .split('_')
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(' ');
    }

    function toggleRouteType(type: string) {
        const next = $routeTypeFilter.includes(type)
            ? $routeTypeFilter.filter((value) => value !== type)
            : [...$routeTypeFilter, type];
        routeTypeFilter.set(next);
    }

    function clearRouteTypeFilter() {
        routeTypeFilter.set([]);
    }

    const rootFiles = $derived.by(() =>
        getChildren($library, null)
            .filter((refId): refId is `file:${string}` => isFileRef(refId))
            .map((refId) => getFileIdFromRef(refId))
            .filter((fileId) => ($fileStateCollection.get(fileId)?.file?.trk.length ?? 0) > 0)
            .map((fileId) => ({ fileId, file: $fileStateCollection.get(fileId) }))
            .filter((entry) => entry.file !== undefined)
            .filter((entry) =>
                entry.file?.file
                    ? matchesRouteTypeFilter(entry.file.file._data?.routeActivity, $routeTypeFilter)
                    : true
            )
    );

    $effect(() => {
        if ($routeTypeFilter.length === 0) {
            return;
        }

        const filteredFileIds = new Set<string>();

        $selection.forEach((item) => {
            const fileId = item.getFileId();
            if (!fileId || filteredFileIds.has(fileId)) {
                return;
            }

            const file = $fileStateCollection.get(fileId)?.file;
            if (file && !shouldShowFileForRouteTypeFilter(file, $routeTypeFilter)) {
                filteredFileIds.add(fileId);
            }
        });

        if (filteredFileIds.size === 0) {
            return;
        }

        selection.update(($selection) => {
            filteredFileIds.forEach((fileId) => {
                $selection.deleteChild(fileId);
            });
            return $selection;
        });
    });

    onMount(() => {
        selection.update(($selection) => {
            $selection.forEach((item) => {
                if (!(item instanceof ListFileItem)) {
                    $selection.toggle(item);
                    $selection.set(new ListFileItem(item.getFileId()), true);
                }
            });
            return $selection;
        });
    });
</script>

<div class="pointer-events-auto flex h-8 items-start gap-2 px-1">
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
        <Popover.Content side="top" align="start" sideOffset={10} class="w-56 p-3">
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
                                onchange={() => toggleRouteType(type)}
                            />
                            <span>{formatRouteTypeLabel(type)}</span>
                        </label>
                    {/each}
                </div>
            </div>
        </Popover.Content>
    </Popover.Root>

    {#if !$treeFileView}
        <div class="horizontal flex min-w-0 flex-1 flex-row gap-1 overflow-x-auto">
            {#each rootFiles as entry (entry.fileId)}
                {#if entry.file}
                    <div class="tab-item shrink-0">
                        <FileListNodeStore file={entry.file} />
                    </div>
                {/if}
            {/each}
        </div>
    {/if}
</div>

<style lang="postcss">
    @reference "../../../app.css";

    .tab-item {
        @apply rounded-md;
        @apply h-fit;
        @apply leading-none;
    }

    .horizontal {
        @apply h-8 items-start;
    }

    .horizontal :global(button) {
        @apply bg-(--selection);
        @apply hover:bg-background;
        width: auto;
    }

    .horizontal :global(.sortable-selected button) {
        @apply bg-background;
    }

    .horizontal :global([data-slot='button']) {
        width: auto;
        max-width: 18rem;
    }

    .horizontal :global([data-slot='button'] > span) {
        width: auto;
    }
</style>
