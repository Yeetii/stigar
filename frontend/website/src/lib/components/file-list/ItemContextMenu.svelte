<script lang="ts">
    import * as ContextMenu from '$lib/components/ui/context-menu';
    import Shortcut from '$lib/components/Shortcut.svelte';
    import {
        Copy,
        Info,
        MapPin,
        Ungroup,
        Group,
        PaintBucket,
        Plus,
        Trash2,
        Eye,
        EyeOff,
        ClipboardCopy,
        ClipboardPaste,
        Maximize,
        Scissors,
        FileStack,
        FolderOpen,
        Heart,
        CircleOff,
        Check,
        Upload,
    } from '@lucide/svelte';
    import {
        ListFileItem,
        ListLevel,
        ListTrackItem,
        ListTrackSegmentItem,
        ListWaypointItem,
        type ListItem,
    } from './file-list';
    import { GPXTreeElement, type AnyGPXTreeElement, Waypoint } from 'gpx';
    import { i18n } from '$lib/i18n.svelte';
    import MetadataDialog from './metadata/MetadataDialog.svelte';
    import StyleDialog from './style/StyleDialog.svelte';
    import { selection, copied } from '$lib/logic/selection';
    import { fileActions, pasteSelection, syncFileToGarmin } from '$lib/logic/file-actions';
    import { allHidden } from '$lib/logic/hidden';
    import { boundsManager } from '$lib/logic/bounds';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { allowedPastes } from './sortable-file-list';
    import { librarySelection } from './library-selection';
    import {
        getFileIdFromRef,
        getFolderMoveTargets,
        getLocationName,
        isFileRef,
        library,
    } from '$lib/logic/library';
    import { activeSession, userProfile } from '$lib/stores/session-store';
    import type { Snippet } from 'svelte';

    const GARMIN_ALLOWED_USER_ID = '11908635';

    let {
        item,
        node: nodeProp,
        orientation = 'vertical',
        children,
    }: {
        item: ListItem;
        node?: GPXTreeElement<AnyGPXTreeElement> | Waypoint[] | Waypoint;
        orientation?: 'vertical' | 'horizontal';
        children?: Snippet;
    } = $props();

    // Derive node from item when not provided (e.g. when opened from the map)
    let node = $derived.by(
        (): GPXTreeElement<AnyGPXTreeElement> | Waypoint[] | Waypoint | undefined => {
            if (nodeProp !== undefined) return nodeProp;
            const file = fileStateCollection.getFile(item.getFileId());
            if (!file) return undefined;
            if (item instanceof ListFileItem) return file;
            if (item instanceof ListTrackItem) return file.trk[item.getTrackIndex()];
            if (item instanceof ListWaypointItem) return file.wpt[item.getWaypointIndex()];
            return undefined;
        }
    );

    let metadataDialogOpen = $state(false);
    let styleDialogOpen = $state(false);
    let metadataAnchorX = $state(0);
    let metadataAnchorY = $state(0);
    let styleAnchorX = $state(0);
    let styleAnchorY = $state(0);

    let singleSelection = $derived($selection.size === 1);

    let canExtract = $derived.by(() => {
        if (item instanceof ListFileItem) {
            const file = fileStateCollection.getFile(item.getFileId());
            return file ? file.getSegments().length > 1 : false;
        } else if (item instanceof ListTrackItem) {
            const file = fileStateCollection.getFile(item.getFileId());
            return file ? (file.trk[item.getTrackIndex()]?.getSegments().length ?? 0) > 1 : false;
        }
        return false;
    });

    let canMerge = $derived($selection.size > 1);

    let folderTargets = $derived(getFolderMoveTargets($library));
    let libraryLocations = $derived(
        Object.values($library.locations).sort((left, right) =>
            getLocationName(left).localeCompare(getLocationName(right))
        )
    );

    function deleteContextSelection() {
        if (
            item instanceof ListFileItem &&
            $librarySelection.selectedRefs.includes(`file:${item.getFileId()}`)
        ) {
            library.deleteRefs($librarySelection.selectedRefs);
            librarySelection.clear();
            selection.clear();
            return;
        }
        fileActions.deleteSelection();
    }

    async function syncToGarmin() {
        if (!(item instanceof ListFileItem)) {
            return;
        }
        await syncFileToGarmin(item.getFileId());
    }

    function shouldPreserveLibrarySelection() {
        return (
            item instanceof ListFileItem &&
            $librarySelection.selectedRefs.includes(`file:${item.getFileId()}`)
        );
    }

    function syncLibraryFileSelection() {
        if (!shouldPreserveLibrarySelection()) {
            return false;
        }

        const selectedFiles = $librarySelection.selectedRefs
            .filter(isFileRef)
            .map((ref) => new ListFileItem(getFileIdFromRef(ref)));
        if (selectedFiles.length === 0) {
            return false;
        }

        selection.set(selectedFiles);
        return true;
    }

    function prepareContextSelection() {
        if (!syncLibraryFileSelection() && !$selection.has(item)) {
            librarySelection.clear();
            selection.selectItem(item);
        }
    }
</script>

<ContextMenu.Root
    onOpenChange={(open) => {
        if (open) {
            prepareContextSelection();
        }
    }}
>
    <ContextMenu.Trigger class="grow truncate select-none">
        {@render children?.()}
    </ContextMenu.Trigger>
    <ContextMenu.Content>
        {#if item instanceof ListFileItem || item instanceof ListTrackItem}
            {#if singleSelection}
                <ContextMenu.Item
                    onclick={(e) => {
                        metadataAnchorX = e.clientX;
                        metadataAnchorY = e.clientY;
                        metadataDialogOpen = true;
                    }}
                >
                    <Info size="16" />
                    {i18n._('menu.metadata.button')}
                    <Shortcut key="I" ctrl={true} />
                </ContextMenu.Item>
            {/if}
            <ContextMenu.Item
                onclick={(e) => {
                    styleAnchorX = e.clientX;
                    styleAnchorY = e.clientY;
                    styleDialogOpen = true;
                }}
            >
                <PaintBucket size="16" />
                {i18n._('menu.style.button')}
            </ContextMenu.Item>
        {/if}
        <ContextMenu.Item
            onclick={() => {
                if ($allHidden) {
                    fileActions.setHiddenToSelection(false);
                } else {
                    fileActions.setHiddenToSelection(true);
                }
            }}
        >
            {#if $allHidden}
                <Eye size="16" />
                {i18n._('menu.unhide')}
            {:else}
                <EyeOff size="16" />
                {i18n._('menu.hide')}
            {/if}
            <Shortcut key="H" ctrl={true} />
        </ContextMenu.Item>
        <ContextMenu.Separator />
        {#if orientation === 'vertical' && singleSelection}
            {#if item instanceof ListFileItem}
                <ContextMenu.Item onclick={() => fileActions.addNewTrack(item.getFileId())}>
                    <Plus size="16" />
                    {i18n._('menu.new_track')}
                </ContextMenu.Item>
                <ContextMenu.Separator />
            {:else if item instanceof ListTrackItem}
                <ContextMenu.Item
                    onclick={() =>
                        fileActions.addNewSegment(item.getFileId(), item.getTrackIndex())}
                >
                    <Plus size="16" />
                    {i18n._('menu.new_segment')}
                </ContextMenu.Item>
                <ContextMenu.Separator />
            {/if}
        {/if}
        {#if item instanceof ListFileItem || item instanceof ListTrackItem}
            {#if canExtract}
                <ContextMenu.Item onclick={fileActions.extractSelection}>
                    <Ungroup size="16" />
                    {i18n._('toolbar.extract.button')}
                </ContextMenu.Item>
            {/if}
            {#if canMerge}
                <ContextMenu.Item onclick={() => fileActions.mergeSelection(true, false)}>
                    <Group size="16" />
                    {i18n._('toolbar.merge.merge_selection')}
                </ContextMenu.Item>
            {/if}
        {/if}
        {#if item instanceof ListFileItem}
            <ContextMenu.Sub>
                <ContextMenu.SubTrigger>
                    <FolderOpen size="16" />
                    Move to folder
                </ContextMenu.SubTrigger>
                <ContextMenu.SubContent>
                    <ContextMenu.Item
                        onclick={() => library.moveFileToFolder(item.getFileId(), null)}
                    >
                        Library root
                    </ContextMenu.Item>
                    {#each folderTargets as target (target.id)}
                        <ContextMenu.Item
                            onclick={() => library.moveFileToFolder(item.getFileId(), target.id)}
                        >
                            {target.name}
                        </ContextMenu.Item>
                    {/each}
                </ContextMenu.SubContent>
            </ContextMenu.Sub>
        {/if}
        {#if item instanceof ListFileItem || item instanceof ListTrackItem || item instanceof ListTrackSegmentItem}
            <ContextMenu.Sub>
                <ContextMenu.SubTrigger>
                    <Heart size="16" />
                    Save path to library
                </ContextMenu.SubTrigger>
                <ContextMenu.SubContent>
                    <ContextMenu.Item
                        onclick={() => library.createSavedPathFromItem(item, 'favorite')}
                    >
                        <Heart size="16" />
                        Favorite path
                    </ContextMenu.Item>
                    <ContextMenu.Item
                        onclick={() => library.createSavedPathFromItem(item, 'avoid')}
                    >
                        <CircleOff size="16" />
                        Avoid path
                    </ContextMenu.Item>
                </ContextMenu.SubContent>
            </ContextMenu.Sub>
            <ContextMenu.Sub>
                <ContextMenu.SubTrigger>
                    <MapPin size="16" />
                    Link library POI
                </ContextMenu.SubTrigger>
                <ContextMenu.SubContent>
                    {#if libraryLocations.length === 0}
                        <ContextMenu.Item disabled={true}>No library POIs yet</ContextMenu.Item>
                    {:else}
                        {#each libraryLocations as location (location.id)}
                            <ContextMenu.Item
                                onclick={() =>
                                    library.toggleLocationFileLink(location.id, item.getFileId())}
                            >
                                {#if location.linkedFileIds.includes(item.getFileId())}
                                    <Check size="16" />
                                {:else}
                                    <MapPin size="16" />
                                {/if}
                                {getLocationName(location)}
                            </ContextMenu.Item>
                        {/each}
                    {/if}
                </ContextMenu.SubContent>
            </ContextMenu.Sub>
        {/if}
        {#if item instanceof ListWaypointItem}
            <ContextMenu.Item onclick={() => library.createLocationFromWaypoint(item)}>
                <MapPin size="16" />
                Extract to library
            </ContextMenu.Item>
        {/if}
        {#if item instanceof ListFileItem && $activeSession && $userProfile?.userId === GARMIN_ALLOWED_USER_ID}
            <ContextMenu.Item onclick={() => void syncToGarmin()}>
                <Upload size="16" />
                Sync to Garmin
                <Shortcut key="G" ctrl={true} />
            </ContextMenu.Item>
        {/if}
        {#if singleSelection}
            <ContextMenu.Item onclick={() => boundsManager.centerMapOnSelection()}>
                <Maximize size="16" />
                {i18n._('menu.center')}
                <Shortcut key="⏎" ctrl={true} />
            </ContextMenu.Item>
        {/if}
        <ContextMenu.Separator />
        {#if item.level !== ListLevel.WAYPOINTS}
            <ContextMenu.Item onclick={() => selection.selectAll()}>
                <FileStack size="16" />
                {i18n._('menu.select_all')}
                <Shortcut key="A" ctrl={true} />
            </ContextMenu.Item>
        {/if}
        <ContextMenu.Item onclick={fileActions.duplicateSelection}>
            <Copy size="16" />
            {i18n._('menu.duplicate')}
            <Shortcut key="D" ctrl={true} />
        </ContextMenu.Item>
        {#if orientation === 'vertical'}
            <ContextMenu.Item onclick={() => selection.copySelection()}>
                <ClipboardCopy size="16" />
                {i18n._('menu.copy')}
                <Shortcut key="C" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item onclick={() => selection.cutSelection()}>
                <Scissors size="16" />
                {i18n._('menu.cut')}
                <Shortcut key="X" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item
                disabled={$copied === undefined ||
                    $copied.length === 0 ||
                    !allowedPastes[$copied[0].level].includes(item.level)}
                onclick={pasteSelection}
            >
                <ClipboardPaste size="16" />
                {i18n._('menu.paste')}
                <Shortcut key="V" ctrl={true} />
            </ContextMenu.Item>
        {/if}
        <ContextMenu.Separator />
        <ContextMenu.Item onclick={deleteContextSelection}>
            <Trash2 size="16" />
            {i18n._('menu.delete')}
            <Shortcut key="⌫" ctrl={true} />
        </ContextMenu.Item>
    </ContextMenu.Content>
</ContextMenu.Root>
{#if (item instanceof ListFileItem || item instanceof ListTrackItem) && node}
    <MetadataDialog
        bind:open={metadataDialogOpen}
        {node}
        {item}
        anchorX={metadataAnchorX}
        anchorY={metadataAnchorY}
    />
    <StyleDialog bind:open={styleDialogOpen} {item} anchorX={styleAnchorX} anchorY={styleAnchorY} />
{/if}
