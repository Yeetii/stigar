<script lang="ts">
    import { onMount, setContext } from 'svelte';
    import FileListNodeStore from '$lib/components/file-list/FileListNodeStore.svelte';
    import { library, getChildren, getFileIdFromRef, isFileRef } from '$lib/logic/library';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { ListFileItem } from '$lib/components/file-list/file-list';
    import { selection } from '$lib/logic/selection';

    setContext('orientation', 'horizontal');
    setContext('recursive', false);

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

<div class="horizontal flex flex-row gap-1 px-1">
    {#each rootFiles as entry (entry.fileId)}
        {#if entry.file}
            <div class="tab-item">
                <FileListNodeStore file={entry.file} />
            </div>
        {/if}
    {/each}
</div>

<style lang="postcss">
    @reference "../../../app.css";

    .tab-item {
        @apply rounded-md;
        @apply h-fit;
        @apply leading-none;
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
