<script lang="ts">
    import { Button } from '$lib/components/ui/button';
    import * as ContextMenu from '$lib/components/ui/context-menu';
    import Shortcut from '$lib/components/Shortcut.svelte';
    import {
        Copy,
        Info,
        MapPin,
        PaintBucket,
        Plus,
        Trash2,
        Waypoints,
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
        Link2,
        Bike,
        Footprints,
        Waves,
        TrainFront,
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
    import { getContext } from 'svelte';
    import {
        GPXTreeElement,
        Track,
        type AnyGPXTreeElement,
        Waypoint,
        GPXFile,
        buildGPX,
    } from 'gpx';
    import { i18n } from '$lib/i18n.svelte';
    import MetadataDialog from '$lib/components/file-list/metadata/MetadataDialog.svelte';
    import { editMetadata } from '$lib/components/file-list/metadata/utils.svelte';
    import StyleDialog from '$lib/components/file-list/style/StyleDialog.svelte';
    import { editStyle } from '$lib/components/file-list/style/utils.svelte';
    import { resolveWaypointSymbol, symbols } from '$lib/assets/symbols';
    import { selection, copied, cut } from '$lib/logic/selection';
    import { fileActions, pasteSelection } from '$lib/logic/file-actions';
    import { allHidden } from '$lib/logic/hidden';
    import { boundsManager } from '$lib/logic/bounds';
    import { gpxColors, gpxLayers } from '$lib/components/map/gpx-layer/gpx-layers';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { waypointPopup } from '$lib/components/map/gpx-layer/gpx-layer-popup';
    import { allowedPastes } from './sortable-file-list';
    import { librarySelection } from '$lib/components/file-list/library-selection';
    import {
        getFolderMoveTargets,
        getLinkedLocationsForFile,
        getLocationName,
        library,
        buildFileForExport,
    } from '$lib/logic/library';
    import { routeActivityToStravaType } from '$lib/logic/strava-routes';
    import { activeSession } from '$lib/stores/session-store';
    import { config } from '$lib/config';
    import { toast } from 'svelte-sonner';

    let {
        node,
        item,
        label,
    }: {
        node: GPXTreeElement<AnyGPXTreeElement> | Waypoint[] | Waypoint;
        item: ListItem;
        label: string | undefined;
    } = $props();

    let orientation = getContext<'vertical' | 'horizontal'>('orientation');
    let embedding = getContext<boolean>('embedding');

    let singleSelection = $derived($selection.size === 1);

    let nodeColors: string[] = $derived.by(() => {
        let colors: string[] = [];
        if (node) {
            if (node instanceof GPXFile) {
                let defaultColor = $gpxColors.get(item.getFileId());
                let style = node.getStyle(defaultColor);
                colors = style.color;
            } else if (node instanceof Track) {
                let style = node.getStyle();
                if (
                    style &&
                    style['gpx_style:color'] &&
                    !colors.includes(style['gpx_style:color'])
                ) {
                    colors.push(style['gpx_style:color']);
                }
                if (colors.length === 0) {
                    let defaultColor = $gpxColors.get(item.getFileId());
                    if (defaultColor) {
                        colors.push(defaultColor);
                    }
                }
            }
        }
        return colors;
    });

    let resolvedSymbol = $derived(
        node instanceof Waypoint ? resolveWaypointSymbol(node.sym) : undefined
    );

    let openEditMetadata: boolean = $derived(
        editMetadata.current && singleSelection && $selection.has(item)
    );
    let openEditStyle: boolean = $derived(
        editStyle.current &&
            $selection.has(item) &&
            $selection.getSelected().findIndex((i) => i.getFullId() === item.getFullId()) === 0
    );

    let folderTargets = $derived(getFolderMoveTargets($library));
    let libraryLocations = $derived(
        Object.values($library.locations).sort((left, right) =>
            getLocationName(left).localeCompare(getLocationName(right))
        )
    );

    let hidden = $derived(
        item.level === ListLevel.WAYPOINTS
            ? (node as GPXFile)._data.hiddenWpt
            : (node as GPXTreeElement<AnyGPXTreeElement> | Waypoint)._data.hidden
    );
    let isSelected = $derived($selection.has(item));
    let linkedLocationsCount = $derived(
        item instanceof ListFileItem
            ? getLinkedLocationsForFile($library, item.getFileId()).length
            : 0
    );

    function getRouteActivityIcon(activity: string | undefined) {
        if (!activity) {
            return null;
        }

        if (activity === 'foot') {
            return Footprints;
        }

        if (activity === 'water') {
            return Waves;
        }

        if (activity === 'railway') {
            return TrainFront;
        }

        return Bike;
    }

    function handleSelectClick(event: MouseEvent) {
        if (embedding || event.button !== 0) {
            return;
        }

        if (
            (event as MouseEvent & { __collapsibleDisclosureHandled?: boolean })
                .__collapsibleDisclosureHandled
        ) {
            return;
        }

        if ((event.target as HTMLElement | null)?.closest('[data-collapsible-disclosure="true"]')) {
            return;
        }

        if ((event.target as HTMLElement | null)?.closest('[data-visibility-toggle="true"]')) {
            return;
        }

        if ((event as MouseEvent & { __libraryTreeHandled?: boolean }).__libraryTreeHandled) {
            return;
        }

        const isSingleSelected = singleSelection && $selection.has(item);

        if (event.ctrlKey || event.metaKey) {
            librarySelection.clear();
            selection.addSelectItem(item);
            return;
        }

        if (isSingleSelected) {
            if (event.detail >= 2) {
                return; // double-click: keep selected so ondblclick can center
            }
            librarySelection.clear();
            selection.clear();
            return;
        }

        librarySelection.clear();
        selection.selectItem(item);
    }

    function toggleHidden(event: MouseEvent | KeyboardEvent) {
        event.stopPropagation();
        fileActions.setHiddenToItem(item, !hidden);
    }

    function handleContextMenu(event: MouseEvent) {
        if (embedding || event.ctrlKey || event.metaKey) {
            return;
        }

        if (!$selection.has(item)) {
            librarySelection.clear();
            selection.selectItem(item);
        }
    }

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

    async function syncToStrava() {
        if (!(item instanceof ListFileItem)) {
            return;
        }

        const fileId = item.getFileId();
        const file = fileStateCollection.getFile(fileId);
        if (!file) {
            return;
        }

        const name = file.metadata.name ?? 'Route';
        const exportFile = buildFileForExport(fileId, file);
        const gpxString = buildGPX(exportFile, []);

        const routeActivity = file._data?.routeActivity as string | undefined;
        const { type, subType } = routeActivityToStravaType(routeActivity);
        const safeName = name.replace(/[/\\?%*:|"<>]/g, '-');

        try {
            const url = new URL(`${config.apiUrl}strava/routes`);
            url.searchParams.set('name', name);
            url.searchParams.set('type', String(type));
            url.searchParams.set('subType', String(subType));
            url.searchParams.set('filename', `${safeName}.gpx`);

            const response = await fetch(url.toString(), {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: gpxString,
            });

            if (!response.ok) {
                throw new Error(`Server returned ${response.status}`);
            }

            toast.success(`"${name}" synced to Strava`);
        } catch (e) {
            toast.error(`Failed to sync "${name}" to Strava`);
            console.error('Failed to sync route to Strava:', e);
        }
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<ContextMenu.Root
    onOpenChange={(open) => {
        if (open && !$selection.has(item)) {
            librarySelection.clear();
            if (!$selection.has(item)) {
                selection.selectItem(item);
            }
        }
    }}
>
    <ContextMenu.Trigger class="grow truncate">
        <Button
            variant="ghost"
            data-list-item-full-id={item.getFullId()}
            class="group relative w-full p-0 overflow-hidden focus-visible:ring-0 focus-visible:ring-offset-0 {orientation ===
            'vertical'
                ? 'h-fit'
                : 'h-9 px-1.5 shadow-md'} pointer-events-auto {isSelected
                ? orientation === 'vertical'
                    ? 'bg-[var(--selection)]'
                    : 'bg-background'
                : ''}"
            onclick={handleSelectClick}
            ondblclick={() => boundsManager.centerMapOnSelection()}
            oncontextmenu={handleContextMenu}
        >
            {#if item instanceof ListFileItem || item instanceof ListTrackItem}
                <MetadataDialog bind:open={openEditMetadata} {node} {item} />
                <StyleDialog bind:open={openEditStyle} {item} />
            {/if}
            {#if item.level === ListLevel.FILE || item.level === ListLevel.TRACK}
                <div
                    class="absolute {orientation === 'vertical'
                        ? 'top-0 bottom-0 right-1 w-1'
                        : 'top-0 h-1 left-0 right-0'}"
                    style="background:linear-gradient(to {orientation === 'vertical'
                        ? 'bottom'
                        : 'right'},{nodeColors
                        .map(
                            (c, i) =>
                                `${c} ${Math.floor((100 * i) / nodeColors.length)}% ${Math.floor((100 * (i + 1)) / nodeColors.length)}%`
                        )
                        .join(',')})"
                ></div>
            {/if}
            <span
                class="w-full text-left truncate py-1 flex flex-row items-center {hidden
                    ? 'text-muted-foreground'
                    : ''} {$cut && $copied?.some((i) => i.getFullId() === item.getFullId())
                    ? 'text-muted-foreground'
                    : ''}"
                oncontextmenu={(e) => {
                    if (embedding) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                    }
                    if (e.ctrlKey) {
                        // Add to selection instead of opening context menu
                        e.preventDefault();
                        e.stopPropagation();
                        $selection.toggle(item);
                        $selection = $selection;
                    }
                }}
                onmouseenter={() => {
                    if (item instanceof ListWaypointItem) {
                        let layer = gpxLayers.getLayer(item.getFileId());
                        let file = fileStateCollection.getFile(item.getFileId());
                        if (layer && file) {
                            let waypoint = file.wpt[item.getWaypointIndex()];
                            if (waypoint && !waypoint._data.hidden) {
                                waypointPopup?.setItem({
                                    item: waypoint,
                                    fileId: item.getFileId(),
                                });
                            }
                        }
                    }
                }}
                onmouseleave={() => {
                    if (item instanceof ListWaypointItem) {
                        let layer = gpxLayers.getLayer(item.getFileId());
                        if (layer) {
                            waypointPopup?.setItem(null);
                        }
                    }
                }}
            >
                {#if item instanceof ListFileItem && node instanceof GPXFile}
                    {#if node._data?.routeActivity}
                        {@const RouteIcon = getRouteActivityIcon(node._data.routeActivity)}
                        {#if RouteIcon}
                            <RouteIcon size="16" class="mx-1 shrink-0" />
                        {:else if node.trk.length > 0}
                            <Waypoints size="16" class="mx-1 shrink-0" />
                        {:else if node.wpt.length > 0}
                            <MapPin size="16" class="mx-1 shrink-0" />
                        {/if}
                    {:else if node.trk.length > 0}
                        <Waypoints size="16" class="mx-1 shrink-0" />
                    {:else if node.wpt.length > 0}
                        <MapPin size="16" class="mx-1 shrink-0" />
                    {/if}
                {:else if item.level === ListLevel.SEGMENT}
                    <Waypoints size="16" class="mx-1 shrink-0" />
                {:else if item.level === ListLevel.WAYPOINT}
                    {#if resolvedSymbol?.emoji}
                        <span class="mx-1 shrink-0 text-sm leading-none"
                            >{resolvedSymbol.emoji}</span
                        >
                    {:else if resolvedSymbol?.key && symbols[resolvedSymbol.key].icon}
                        {@const SymbolIcon = symbols[resolvedSymbol.key].icon}
                        <SymbolIcon size="16" class="mx-1 shrink-0" />
                    {:else}
                        <MapPin size="16" class="mx-1 shrink-0" />
                    {/if}
                {/if}
                <span
                    class="grow select-none truncate {orientation === 'vertical'
                        ? 'last:mr-2'
                        : ''}"
                >
                    {label}
                </span>
                {#if item instanceof ListFileItem && linkedLocationsCount > 0}
                    <span class="inline-flex items-center gap-1 text-xs text-muted-foreground mr-1">
                        <Link2 size="12" class="shrink-0" />
                        {linkedLocationsCount}
                    </span>
                {/if}
                {#if hidden}
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <span
                        role="button"
                        tabindex="0"
                        data-visibility-toggle="true"
                        class="shrink-0 ml-1 {orientation === 'vertical'
                            ? 'mr-3'
                            : 'mt-0.5'} hover:text-foreground cursor-pointer"
                        onclick={toggleHidden}
                        onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleHidden(e)}
                    >
                        <EyeOff size="10" class="size-3.5" />
                    </span>
                {:else if orientation === 'vertical'}
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <span
                        role="button"
                        tabindex="0"
                        data-visibility-toggle="true"
                        class="shrink-0 ml-1 mr-3 opacity-0 group-hover:opacity-100 hover:text-foreground cursor-pointer"
                        onclick={toggleHidden}
                        onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleHidden(e)}
                    >
                        <Eye size="10" class="size-3.5" />
                    </span>
                {/if}
            </span>
        </Button>
    </ContextMenu.Trigger>
    <ContextMenu.Content>
        {#if item instanceof ListFileItem || item instanceof ListTrackItem}
            <ContextMenu.Item
                disabled={!singleSelection}
                onclick={() => (editMetadata.current = true)}
            >
                <Info size="16" />
                {i18n._('menu.metadata.button')}
                <Shortcut key="I" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item onclick={() => (editStyle.current = true)}>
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
        {#if orientation === 'vertical'}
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
        {#if item instanceof ListFileItem && $activeSession}
            <ContextMenu.Item onclick={() => void syncToStrava()}>
                <Upload size="16" />
                Sync to Strava
            </ContextMenu.Item>
        {/if}
        {#if item.level !== ListLevel.WAYPOINTS}
            <ContextMenu.Item onclick={() => selection.selectAll()}>
                <FileStack size="16" />
                {i18n._('menu.select_all')}
                <Shortcut key="A" ctrl={true} />
            </ContextMenu.Item>
        {/if}
        <ContextMenu.Item onclick={() => boundsManager.centerMapOnSelection()}>
            <Maximize size="16" />
            {i18n._('menu.center')}
            <Shortcut key="⏎" ctrl={true} />
        </ContextMenu.Item>
        <ContextMenu.Separator />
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
