<script lang="ts">
    import { onMount, setContext } from 'svelte';
    import BasemapQuickSwitch from '$lib/components/map/BasemapQuickSwitch.svelte';
    import OverlayQuickSwitch from '$lib/components/map/OverlayQuickSwitch.svelte';
    import FileListNodeStore from '$lib/components/file-list/FileListNodeStore.svelte';
    import { ListFileItem } from '$lib/components/file-list/file-list';
    import { library, getChildren, getFileIdFromRef, isFileRef } from '$lib/logic/library';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { selection } from '$lib/logic/selection';
    import { settings } from '$lib/logic/settings';

    setContext('orientation', 'horizontal');
    setContext('recursive', false);

    const { treeFileView } = settings;

    const rootFiles = $derived.by(() =>
        getChildren($library, null)
            .filter((refId): refId is `file:${string}` => isFileRef(refId))
            .map((refId) => getFileIdFromRef(refId))
            .filter((fileId) => ($fileStateCollection.get(fileId)?.file?.trk.length ?? 0) > 0)
            .map((fileId) => ({ fileId, file: $fileStateCollection.get(fileId) }))
            .filter((entry) => entry.file !== undefined)
    );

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
    <BasemapQuickSwitch />
    <OverlayQuickSwitch />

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
