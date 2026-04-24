<script lang="ts">
    import { onMount, setContext, tick } from 'svelte';
    import { ChevronLeft, ChevronRight } from '@lucide/svelte';
    import BasemapQuickSwitch from '$lib/components/map/BasemapQuickSwitch.svelte';
    import OverlayQuickSwitch from '$lib/components/map/OverlayQuickSwitch.svelte';
    import OverlayControls from '$lib/components/map/OverlayControls.svelte';
    import FileListNodeStore from '$lib/components/file-list/FileListNodeStore.svelte';
    import { Button } from '$lib/components/ui/button';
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
    let hasOverflow = $state(false);

    const rootFiles = $derived.by(() =>
        getChildren($library, null)
            .filter((refId): refId is `file:${string}` => isFileRef(refId))
            .map((refId) => getFileIdFromRef(refId))
            .filter((fileId) => ($fileStateCollection.get(fileId)?.file?.trk.length ?? 0) > 0)
            .map((fileId) => ({ fileId, file: $fileStateCollection.get(fileId) }))
            .filter((entry) => entry.file !== undefined)
    );

    function updateScrollControls() {
        if (!toolbarElement) {
            canScrollLeft = false;
            canScrollRight = false;
            hasOverflow = false;
            return;
        }

        const maxScrollLeft = Math.max(0, toolbarElement.scrollWidth - toolbarElement.clientWidth);
        hasOverflow = maxScrollLeft > 1;
        canScrollLeft = toolbarElement.scrollLeft > 1;
        canScrollRight = toolbarElement.scrollLeft < maxScrollLeft - 1;
    }

    function scrollToolbar(direction: -1 | 1) {
        if (!toolbarElement) return;

        const maxScrollLeft = Math.max(0, toolbarElement.scrollWidth - toolbarElement.clientWidth);
        const scrollStep = toolbarElement.clientWidth * 0.8;
        const targetScrollLeft = toolbarElement.scrollLeft + direction * scrollStep;
        const scrollTargets = Array.from(toolbarElement.querySelectorAll<HTMLElement>('.tab-item'))
            .map((element) => element.offsetLeft)
            .filter((offsetLeft) => offsetLeft >= 0 && offsetLeft <= maxScrollLeft);
        const nextScrollLeft =
            direction > 0
                ? (scrollTargets.find((offsetLeft) => offsetLeft >= targetScrollLeft) ??
                  maxScrollLeft)
                : (scrollTargets.findLast((offsetLeft) => offsetLeft <= targetScrollLeft) ?? 0);

        toolbarElement.scrollTo({
            left: nextScrollLeft,
            behavior: 'smooth',
        });
    }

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
    <div class="px-0.5">
        <OverlayControls />
    </div>
    <div class="flex w-full max-w-full items-start">
        <div
            bind:this={toolbarElement}
            class="bottom-toolbar pointer-events-auto flex h-10 min-w-0 flex-1 items-start gap-2 overflow-x-auto"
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
        {#if hasOverflow}
            <div
                class="pointer-events-auto ml-4 flex h-10 w-[5.75rem] shrink-0 items-start justify-end gap-1 border-l border-border/70 bg-background/95 pl-3"
            >
                {#if canScrollLeft}
                    <Button
                        variant="outline"
                        size="icon-sm"
                        class="size-10 bg-background/95 shadow-sm"
                        aria-label="Scroll toolbar left"
                        title="Scroll toolbar left"
                        onclick={() => scrollToolbar(-1)}
                    >
                        <ChevronLeft size="18" />
                    </Button>
                {:else}
                    <div class="size-10" aria-hidden="true"></div>
                {/if}
                {#if canScrollRight}
                    <Button
                        variant="outline"
                        size="icon-sm"
                        class="size-10 bg-background/95 shadow-sm"
                        aria-label="Scroll toolbar right"
                        title="Scroll toolbar right"
                        onclick={() => scrollToolbar(1)}
                    >
                        <ChevronRight size="18" />
                    </Button>
                {/if}
            </div>
        {/if}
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
    }

    .bottom-toolbar::-webkit-scrollbar {
        display: none;
    }
</style>
