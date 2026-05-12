<script lang="ts">
    import { Button } from '$lib/components/ui/button';
    import RoutingProfileIcon from '$lib/components/RoutingProfileIcon.svelte';
    import ItemContextMenu from './ItemContextMenu.svelte';
    import { MapPin, Waypoints, Eye, EyeOff, Link2, Waves, TrainFront } from '@lucide/svelte';
    import { ListFileItem, ListLevel, ListWaypointItem, type ListItem } from './file-list';
    import { getContext } from 'svelte';
    import { GPXTreeElement, Track, type AnyGPXTreeElement, Waypoint, GPXFile } from 'gpx';
    import { resolveWaypointSymbol, symbols } from '$lib/assets/symbols';
    import { selection, copied, cut } from '$lib/logic/selection';
    import { fileActions } from '$lib/logic/file-actions';
    import { boundsManager } from '$lib/logic/bounds';
    import { gpxColors, gpxLayers } from '$lib/components/map/gpx-layer/gpx-layers';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { waypointPopup } from '$lib/components/map/gpx-layer/gpx-layer-popup';
    import { librarySelection } from '$lib/components/file-list/library-selection';
    import { getLinkedLocationsForFile, library } from '$lib/logic/library';
    import WithUnits from '$lib/components/WithUnits.svelte';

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

    let hidden = $derived(
        item.level === ListLevel.WAYPOINTS
            ? (node as GPXFile)._data.hiddenWpt
            : (node as GPXTreeElement<AnyGPXTreeElement> | Waypoint)._data.hidden
    );
    let isSelected = $derived($selection.has(item));
    let lastTouchTapAt = $state(0);
    let suppressNextClick = $state(false);
    let linkedLocationsCount = $derived(
        item instanceof ListFileItem
            ? getLinkedLocationsForFile($library, item.getFileId()).length
            : 0
    );

    const DOUBLE_TAP_THRESHOLD_MS = 350;

    function isWaterRouteActivity(activity: string | undefined) {
        return activity?.includes('water') ?? false;
    }

    function isRailRouteActivity(activity: string | undefined) {
        return activity?.includes('railway') ?? false;
    }

    function handleSelectClick(event: MouseEvent) {
        if (embedding || event.button !== 0) {
            return;
        }

        if (suppressNextClick) {
            suppressNextClick = false;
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

        const isSingleSelected = $selection.size === 1 && $selection.has(item);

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

    function handleTouchEnd(event: TouchEvent) {
        if (embedding || event.changedTouches.length !== 1) {
            lastTouchTapAt = 0;
            suppressNextClick = false;
            return;
        }

        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-collapsible-disclosure="true"]')) {
            lastTouchTapAt = 0;
            suppressNextClick = false;
            return;
        }

        if (target?.closest('[data-visibility-toggle="true"]')) {
            lastTouchTapAt = 0;
            suppressNextClick = false;
            return;
        }

        const now = performance.now();
        const isTouchDoubleTap = now - lastTouchTapAt <= DOUBLE_TAP_THRESHOLD_MS;
        lastTouchTapAt = now;

        if (isTouchDoubleTap && $selection.size === 1 && $selection.has(item)) {
            suppressNextClick = true;
            boundsManager.centerMapOnSelection();
        }
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<ItemContextMenu {item} {node} {orientation}>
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
        ontouchend={handleTouchEnd}
        oncontextmenu={handleContextMenu}
    >
        {#if item.level === ListLevel.FILE || item.level === ListLevel.TRACK}
            <div
                class="absolute {orientation === 'vertical'
                    ? 'top-0 bottom-0 right-0 w-1'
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
                    {#if isWaterRouteActivity(node._data.routeActivity)}
                        <Waves size="16" class="mx-1 shrink-0" />
                    {:else if isRailRouteActivity(node._data.routeActivity)}
                        <TrainFront size="16" class="mx-1 shrink-0" />
                    {:else if node.trk.length > 0}
                        <RoutingProfileIcon
                            profile={node._data.routeActivity}
                            size={16}
                            class="mx-1 shrink-0"
                        />
                    {:else}
                        <RoutingProfileIcon
                            profile={node._data.routeActivity}
                            size={16}
                            class="mx-1 shrink-0"
                        />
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
                    <span class="mx-1 shrink-0 text-sm leading-none">{resolvedSymbol.emoji}</span>
                {:else if resolvedSymbol?.key && symbols[resolvedSymbol.key].icon}
                    {@const SymbolIcon = symbols[resolvedSymbol.key].icon}
                    <SymbolIcon size="16" class="mx-1 shrink-0" />
                {:else}
                    <MapPin size="16" class="mx-1 shrink-0" />
                {/if}
            {/if}
            <span class="grow select-none truncate {orientation === 'vertical' ? 'last:mr-2' : ''}">
                {label}
            </span>
            {#if item instanceof ListFileItem && node instanceof GPXFile && node.trk.length > 0}
                {@const dist = node.getStatistics().global.distance.total}
                {#if dist > 0}
                    <span
                        class="hidden shrink-0 text-xs text-muted-foreground mr-1 tabular-nums sm:inline"
                    >
                        <WithUnits value={dist} type="distance" decimals={0} />
                    </span>
                {/if}
            {/if}
            {#if item instanceof ListFileItem && node instanceof GPXFile && node._data?.garminCourseId}
                <img
                    src="/garmin/garmin_logo_icon.svg"
                    alt="Garmin"
                    class="size-3.5 shrink-0 mr-1 opacity-60"
                />
            {/if}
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
                        ? 'mr-2'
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
                    class="shrink-0 ml-1 mr-2 pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 hover:text-foreground cursor-pointer"
                    onclick={toggleHidden}
                    onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && toggleHidden(e)}
                >
                    <Eye size="10" class="size-3.5" />
                </span>
            {/if}
        </span>
    </Button>
</ItemContextMenu>
