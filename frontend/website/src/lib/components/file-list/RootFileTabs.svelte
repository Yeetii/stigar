<script lang="ts">
    import { onMount, setContext, tick } from 'svelte';
    import BasemapQuickSwitch from '$lib/components/map/BasemapQuickSwitch.svelte';
    import OverlayQuickSwitch from '$lib/components/map/OverlayQuickSwitch.svelte';
    import OverlayControls from '$lib/components/map/OverlayControls.svelte';
    import FileListNodeStore from '$lib/components/file-list/FileListNodeStore.svelte';
    import { ListFileItem } from '$lib/components/file-list/file-list';
    import { library, getChildren, getFileIdFromRef, isFileRef } from '$lib/logic/library';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { selection } from '$lib/logic/selection';
    import { settings } from '$lib/logic/settings';

    setContext('orientation', 'horizontal');
    setContext('recursive', false);

    const { treeFileView } = settings;

    let toolbarElement: HTMLDivElement | undefined = $state();
    let canScrollLeft = $state(false);
    let canScrollRight = $state(false);

    function updateScrollControls() {
        if (!toolbarElement) {
            canScrollLeft = false;
            canScrollRight = false;
            return;
        }
        const maxScrollLeft = Math.max(0, toolbarElement.scrollWidth - toolbarElement.clientWidth);
        canScrollLeft = toolbarElement.scrollLeft > 1;
        canScrollRight = toolbarElement.scrollLeft < maxScrollLeft - 1;
    }

    const rootFiles = $derived.by(() =>
        getChildren($library, null)
            .filter((refId): refId is `file:${string}` => isFileRef(refId))
            .map((refId) => getFileIdFromRef(refId))
            .filter((fileId) => ($fileStateCollection.get(fileId)?.file?.trk.length ?? 0) > 0)
            .filter((fileId) => $fileStateCollection.get(fileId)?.file?._data.hidden !== true)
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

        const resizeObserver = new ResizeObserver(updateScrollControls);
        if (toolbarElement) {
            resizeObserver.observe(toolbarElement);
            for (const child of toolbarElement.children) {
                resizeObserver.observe(child);
            }
            updateScrollControls();
        }
        window.addEventListener('resize', updateScrollControls);
        return () => {
            resizeObserver.disconnect();
            window.removeEventListener('resize', updateScrollControls);
        };
    });

    $effect(() => {
        rootFiles.length;
        $treeFileView;
        tick().then(updateScrollControls);
    });
</script>

<div class="pointer-events-none flex flex-col items-start gap-1 px-1">
    <div class="pointer-events-auto px-0.5">
        <OverlayControls />
    </div>
    <div class="flex w-full max-w-full items-start">
        <div
            bind:this={toolbarElement}
            class="bottom-toolbar pointer-events-auto flex h-10 min-w-0 flex-1 items-start gap-2 overflow-x-auto"
            style="--fade-left: {canScrollLeft ? '1.5rem' : '0px'}; --fade-right: {canScrollRight
                ? '1.5rem'
                : '0px'}"
            onscroll={updateScrollControls}
        >
            <div class="shrink-0">
                <BasemapQuickSwitch />
            </div>
            <div class="shrink-0">
                <OverlayQuickSwitch />
            </div>

            {#if !$treeFileView}
                <div class="horizontal flex shrink-0 flex-row gap-1">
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
    </div>
</div>

<style lang="postcss">
    @reference "../../../app.css";

    .tab-item {
        @apply rounded-md;
        @apply h-fit;
        @apply leading-none;
    }

    .horizontal {
        @apply h-10 items-start;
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
        height: 2.5rem;
    }

    .horizontal :global([data-slot='button'] > span) {
        width: auto;
    }

    .bottom-toolbar {
        overflow-y: hidden;
        white-space: nowrap;
        -webkit-overflow-scrolling: touch;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
        -ms-overflow-style: none;
        mask-image: linear-gradient(
            to right,
            transparent 0,
            black var(--fade-left, 0px),
            black calc(100% - var(--fade-right, 0px)),
            transparent 100%
        );
        -webkit-mask-image: linear-gradient(
            to right,
            transparent 0,
            black var(--fade-left, 0px),
            black calc(100% - var(--fade-right, 0px)),
            transparent 100%
        );
    }

    .bottom-toolbar::-webkit-scrollbar {
        display: none;
    }
</style>
