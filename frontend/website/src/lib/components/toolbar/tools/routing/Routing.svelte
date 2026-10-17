<script lang="ts">
    import * as Select from '#lib/components/ui/select/index.js';
    import { Switch } from '#lib/components/ui/switch/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import ButtonWithTooltip from '#lib/components/ButtonWithTooltip.svelte';
    import Tooltip from '#lib/components/Tooltip.svelte';
    import Shortcut from '#lib/components/Shortcut.svelte';
    import {
        Check,
        Ban,
        ArrowRightLeft,
        House,
        RouteOff,
        Repeat,
        Shuffle,
        SquareArrowUpLeft,
        SquareArrowOutDownRight,
        Undo2,
        Redo2,
    } from '@lucide/svelte';
    import {
        formatRoutingProfileLabel,
        getRoutingProfileIcon,
        routingProfileOptions,
    } from '#lib/components/toolbar/tools/routing/routing-profile-metadata.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import {
        ListFileItem,
        ListRootItem,
        ListTrackItem,
        ListTrackSegmentItem,
    } from '#lib/components/file-list/file-list.js';
    import { onDestroy, onMount } from 'svelte';
    import { Track, TrackPoint, TrackSegment } from 'gpx';
    import { settings } from '#lib/logic/settings.js';
    import { map } from '#lib/components/map/map.js';
    import { fileActionManager } from '#lib/logic/file-action-manager.js';
    import { fileStateCollection, GPXFileStateCollectionObserver } from '#lib/logic/file-state.js';
    import { selection } from '#lib/logic/selection.js';
    import { fileActions, getFileIds, newGPXFile } from '#lib/logic/file-actions.js';
    import { mapCursor, MapCursorState } from '#lib/logic/map-cursor.js';
    import { RoutingControls, routingControls } from './routing-controls';
    import AutoRouteDialog from './AutoRouteDialog.svelte';
    import { routingProfiles } from './routing';

    const canUndo = fileActionManager.canUndo;
    const canRedo = fileActionManager.canRedo;

    let {
        minimized = $bindable(false),
        minimizable = true,
        popup = undefined,
        popupElement = undefined,
        class: className = '',
    }: {
        minimized?: boolean;
        minimizable?: boolean;
        popup?: maplibregl.Popup;
        popupElement?: HTMLDivElement;
        class?: string;
    } = $props();

    const { privateRoads, routing, routingProfile, elevationFill } = settings;

    let widestRoutingProfileLabel = $derived.by(() => {
        const labels = routingProfileOptions.map((profile) =>
            formatRoutingProfileLabel(profile, i18n._)
        );
        labels.push('Manual');

        return labels.reduce(
            (widest, label) => (label.length > widest.length ? label : widest),
            ''
        );
    });

    $effect(() => {
        if ($routing && $elevationFill === undefined) {
            elevationFill.set('surface');
        }
    });

    $effect(() => {
        if (!$routing) {
            return;
        }

        const selected = selection.getOrderedSelection(false);
        const fileIds = new Set(selected.map((item) => item.getFileId()));
        fileIds.forEach((fileId) => {
            const file = fileStateCollection.getFile(fileId);
            if (!file) {
                return;
            }

            const currentActivity = file._data?.routeActivity;
            if (currentActivity === $routingProfile) {
                return;
            }

            fileActionManager.applyToFile(fileId, (draftFile) => {
                draftFile._data = draftFile._data || {};
                draftFile._data.routeActivity = $routingProfile;
            });
        });
    });

    let fileStateCollectionObserver: GPXFileStateCollectionObserver;
    let autoRouteOpen = $state(false);

    let validSelection = $derived(
        $selection.hasAnyChildren(new ListRootItem(), true, ['waypoints'])
    );

    let autoRouteStart = $derived.by(() => {
        $selection;

        const selected = selection.getOrderedSelection(false);
        const item = selected[selected.length - 1];
        if (!item) {
            return undefined;
        }

        const file = fileStateCollection.getFile(item.getFileId());
        if (!file) {
            return undefined;
        }

        if (item instanceof ListFileItem) {
            return file.trk[0]?.trkseg[0]?.trkpt[0]?.getCoordinates();
        }
        if (item instanceof ListTrackItem) {
            return file.trk[item.getTrackIndex()]?.trkseg[0]?.trkpt[0]?.getCoordinates();
        }
        if (item instanceof ListTrackSegmentItem) {
            return file.trk[item.getTrackIndex()]?.trkseg[
                item.getSegmentIndex()
            ]?.trkpt[0]?.getCoordinates();
        }
    });
    let canAutoRoute = $derived(
        $routing && routingProfiles[$routingProfile]?.engine === 'graphhopper'
    );

    function routeBackToStart() {
        const selected = selection.getOrderedSelection();
        if (selected.length > 0) {
            const firstFileId = selected[0].getFileId();
            const firstFile = fileStateCollection.getFile(firstFileId);
            if (firstFile) {
                let start = (() => {
                    if (selected[0] instanceof ListFileItem) {
                        return firstFile.trk[0]?.trkseg[0]?.trkpt[0];
                    } else if (selected[0] instanceof ListTrackItem) {
                        return firstFile.trk[selected[0].getTrackIndex()]?.trkseg[0]?.trkpt[0];
                    } else if (selected[0] instanceof ListTrackSegmentItem) {
                        return firstFile.trk[selected[0].getTrackIndex()]?.trkseg[
                            selected[0].getSegmentIndex()
                        ]?.trkpt[0];
                    }
                })();

                if (start !== undefined) {
                    const lastFileId = selected[selected.length - 1].getFileId();
                    routingControls
                        .get(lastFileId)
                        ?.appendAnchorWithCoordinates(start.getCoordinates());
                }
            }
        }
    }

    function appendToSelectedRoute(point: TrackPoint) {
        const selected = selection.getOrderedSelection(false);
        const target = selected[selected.length - 1];
        if (
            !target ||
            !(
                target instanceof ListFileItem ||
                target instanceof ListTrackItem ||
                target instanceof ListTrackSegmentItem
            )
        ) {
            return false;
        }

        const controls = routingControls.get(target.getFileId());
        if (controls) {
            void controls.appendAnchorWithCoordinates(point.getCoordinates());
            return true;
        }

        fileActionManager.applyToFile(target.getFileId(), (file) => {
            const anchorPoint = point.clone();
            anchorPoint._data.anchor = true;
            anchorPoint._data.zoom = 0;

            let trackIndex = file.trk.length > 0 ? file.trk.length - 1 : 0;
            if (target instanceof ListTrackItem || target instanceof ListTrackSegmentItem) {
                trackIndex = target.getTrackIndex();
            }

            let segmentIndex =
                file.trk.length > 0 && file.trk[trackIndex].trkseg.length > 0
                    ? file.trk[trackIndex].trkseg.length - 1
                    : 0;
            if (target instanceof ListTrackSegmentItem) {
                segmentIndex = target.getSegmentIndex();
            }

            if (file.trk.length === 0) {
                const track = new Track();
                const segment = new TrackSegment();
                segment.replaceTrackPoints(0, 0, [anchorPoint]);
                track.replaceTrackSegments(0, 0, [segment]);
                file.replaceTracks(0, 0, [track]);
                return;
            }

            if (file.trk[trackIndex].trkseg.length === 0) {
                const segment = new TrackSegment();
                segment.replaceTrackPoints(0, 0, [anchorPoint]);
                file.replaceTrackSegments(trackIndex, 0, 0, [segment]);
                return;
            }

            const segment = file.trk[trackIndex].trkseg[segmentIndex];
            file.replaceTrackPoints(
                trackIndex,
                segmentIndex,
                segment.trkpt.length,
                segment.trkpt.length - 1,
                [anchorPoint]
            );
        });

        selection.selectItem(target);
        return true;
    }

    function createFileWithPoint(e: any) {
        if ((e.originalEvent as any).__mapLayerHandled) {
            return;
        }

        const point = new TrackPoint({
            attributes: {
                lat: e.lngLat.lat,
                lon: e.lngLat.lng,
            },
        });

        const selected = selection.getOrderedSelection(false);
        const target = selected[selected.length - 1];
        if (
            target &&
            (target instanceof ListFileItem ||
                target instanceof ListTrackItem ||
                target instanceof ListTrackSegmentItem)
        ) {
            if (!routingControls.get(target.getFileId())) {
                (e.originalEvent as any).__mapLayerHandled = true;
                appendToSelectedRoute(point);
            }
            return;
        }

        if ($selection.size !== 0) {
            return;
        }

        // Mark as handled so the empty-click deselection handler doesn't interfere
        (e.originalEvent as any).__mapLayerHandled = true;

        point._data.anchor = true;
        point._data.zoom = 0;

        let file = newGPXFile();
        file._data.routeActivity = $routingProfile;
        file.replaceTrackPoints(0, 0, 0, 0, [point]);
        file._data.id = getFileIds(1)[0];
        fileActions.add(file);
        selection.selectFileWhenLoaded(file._data.id);
    }

    onMount(() => {
        if ($map && popup && popupElement) {
            fileStateCollectionObserver = new GPXFileStateCollectionObserver(
                (newFiles) => {
                    newFiles.forEach((fileState, fileId) => {
                        routingControls.set(
                            fileId,
                            new RoutingControls(fileId, fileState, popup, popupElement)
                        );
                    });
                },
                (fileId) => {
                    const controls = routingControls.get(fileId);
                    if (controls) {
                        controls.destroy();
                        routingControls.delete(fileId);
                    }
                },
                () => {
                    routingControls.forEach((controls) => controls.destroy());
                    routingControls.clear();
                }
            );

            mapCursor.notify(MapCursorState.TOOL_WITH_CROSSHAIR, true);
            $map.on('click', createFileWithPoint);
        }
    });

    onDestroy(() => {
        if ($map) {
            if (fileStateCollectionObserver) {
                fileStateCollectionObserver.destroy();
            }

            mapCursor.notify(MapCursorState.TOOL_WITH_CROSSHAIR, false);
            $map.off('click', createFileWithPoint);
        }
    });
</script>

{#snippet profileIcon(size: number)}
    {@const ProfileIcon = getRoutingProfileIcon($routingProfile)}
    <ProfileIcon {size} />
{/snippet}

{#snippet profileOptionIcon(profile: string, size: number)}
    {@const ProfileIcon = getRoutingProfileIcon(profile)}
    <ProfileIcon {size} />
{/snippet}

{#if minimizable && minimized}
    <div class="-m-1.5 -mb-2">
        <Button variant="ghost" size="icon-sm" class="size-6" onclick={() => (minimized = false)}>
            <SquareArrowOutDownRight size="18" class="size-4.5" />
        </Button>
    </div>
{:else}
    <div class="flex flex-col gap-1.5 {className ?? ''}">
        <div class="flex flex-row items-center gap-2">
            <Select.Root type="single" bind:value={$routingProfile}>
                <Select.Trigger
                    size="sm"
                    class="h-7 px-1.5 text-xs gap-1 grow min-w-0"
                    disabled={!$routing}
                >
                    {#if $routing}
                        {@render profileIcon(14)}
                    {:else}
                        <RouteOff size="14" />
                    {/if}
                    <span class="grid min-w-0 flex-1 text-left">
                        <span class="invisible col-start-1 row-start-1 truncate" aria-hidden="true">
                            {widestRoutingProfileLabel}
                        </span>
                        <span class="col-start-1 row-start-1 truncate"
                            >{$routing
                                ? formatRoutingProfileLabel($routingProfile, i18n._)
                                : 'Manual'}</span
                        >
                    </span>
                </Select.Trigger>
                <Select.Content>
                    {#each routingProfileOptions as profile}
                        <Select.Item value={profile}>
                            <span class="inline-flex items-center gap-2">
                                {@render profileOptionIcon(profile, 14)}
                                <span>{formatRoutingProfileLabel(profile, i18n._)}</span>
                            </span>
                        </Select.Item>
                    {/each}
                </Select.Content>
            </Select.Root>
            <Tooltip label={i18n._('toolbar.routing.use_routing_tooltip')}>
                <Switch bind:checked={$routing} />
                {#snippet extra()}
                    <Shortcut key="F5" />
                {/snippet}
            </Tooltip>
            <Tooltip
                label={$privateRoads
                    ? i18n._(
                          'toolbar.routing.allow_private_disable_tooltip',
                          'Disable routing through private roads'
                      )
                    : i18n._(
                          'toolbar.routing.allow_private_enable_tooltip',
                          'Enable routing through private roads'
                      )}
            >
                <div class="flex items-center gap-1">
                    <span
                        class="relative inline-flex size-4 items-center justify-center"
                        aria-hidden="true"
                    >
                        <Ban size="14" class="text-destructive stroke-[2.5]" />
                        {#if $privateRoads}
                            <span
                                class="absolute -right-1 -top-1 inline-flex size-3.5 items-center justify-center rounded-full bg-white/95 shadow-[0_0_4px_rgba(255,255,255,0.95)]"
                            >
                                <Check size="15" class="text-emerald-600 stroke-[3.75]" />
                            </span>
                        {/if}
                    </span>
                    <Switch
                        bind:checked={$privateRoads}
                        disabled={!$routing}
                        aria-label={i18n._('toolbar.routing.allow_private')}
                    />
                </div>
            </Tooltip>
        </div>
        <div class="flex flex-row flex-wrap gap-1">
            <ButtonWithTooltip
                label={i18n._('menu.undo')}
                variant="outline"
                class="size-7 p-0"
                disabled={!$canUndo}
                onclick={() => fileActionManager.undo()}
            >
                <Undo2 size="14" />
            </ButtonWithTooltip>
            <ButtonWithTooltip
                label={i18n._('menu.redo')}
                variant="outline"
                class="size-7 p-0"
                disabled={!$canRedo}
                onclick={() => fileActionManager.redo()}
            >
                <Redo2 size="14" />
            </ButtonWithTooltip>
            <ButtonWithTooltip
                label={i18n._('toolbar.routing.reverse.tooltip')}
                variant="outline"
                class="size-7 p-0"
                disabled={!validSelection}
                onclick={fileActions.reverseSelection}
            >
                <ArrowRightLeft size="14" />
            </ButtonWithTooltip>
            <ButtonWithTooltip
                label={i18n._('toolbar.routing.route_back_to_start.tooltip')}
                variant="outline"
                class="size-7 p-0"
                disabled={!validSelection}
                onclick={routeBackToStart}
            >
                <House size="14" />
            </ButtonWithTooltip>
            <ButtonWithTooltip
                label={i18n._('toolbar.routing.round_trip.tooltip')}
                variant="outline"
                class="size-7 p-0"
                disabled={!validSelection}
                onclick={fileActions.createRoundTripForSelection}
            >
                <Repeat size="14" />
            </ButtonWithTooltip>
            <ButtonWithTooltip
                label="Auto loop"
                variant="outline"
                class="size-7 p-0"
                disabled={!canAutoRoute}
                onclick={() => (autoRouteOpen = true)}
            >
                <Shuffle size="14" />
            </ButtonWithTooltip>
            {#if minimizable}
                <Button variant="ghost" class="size-7 p-0" onclick={() => (minimized = true)}>
                    <SquareArrowUpLeft size="14" />
                </Button>
            {/if}
        </div>
    </div>
{/if}

<AutoRouteDialog bind:open={autoRouteOpen} start={autoRouteStart} />
