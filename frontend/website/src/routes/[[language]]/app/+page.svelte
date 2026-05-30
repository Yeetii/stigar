<script lang="ts">
    import GPXLayers from '$lib/components/map/gpx-layer/GPXLayers.svelte';
    import BoxSelect from '$lib/components/map/BoxSelect.svelte';
    import CleanAreaSelection from '$lib/components/map/CleanAreaSelection.svelte';
    import VisitedHighwaysAreaSelection from '$lib/components/map/VisitedHighwaysAreaSelection.svelte';
    import ElevationProfile from '$lib/components/elevation-profile/ElevationProfile.svelte';
    import LibraryTree from '$lib/components/file-list/LibraryTree.svelte';
    import RootFileTabs from '$lib/components/file-list/RootFileTabs.svelte';
    import GPXStatistics from '$lib/components/GPXStatistics.svelte';
    import Map from '$lib/components/map/Map.svelte';
    import Menu from '$lib/components/Menu.svelte';
    import Toolbar from '$lib/components/toolbar/Toolbar.svelte';
    import { ChevronLeft, ChevronRight } from '@lucide/svelte';
    import StreetViewControl from '$lib/components/map/street-view-control/StreetViewControl.svelte';
    import OverpassLayerInit from '$lib/components/map/layer-control/OverpassLayerInit.svelte';
    import CoordinatesPopup from '$lib/components/map/CoordinatesPopup.svelte';
    import MapItemContextMenu from '$lib/components/file-list/MapItemContextMenu.svelte';
    import MapLocationContextMenu from '$lib/components/map/library-locations/MapLocationContextMenu.svelte';
    import SavedPathsLayer from '$lib/components/map/saved-paths/SavedPathsLayer.svelte';
    import LibraryLocationsLayer from '$lib/components/map/library-locations/LibraryLocationsLayer.svelte';
    import StatsHuntersLayer from '$lib/components/map/statshunters/StatsHuntersLayer.svelte';
    import TrailsLayer from '$lib/components/map/trails/TrailsLayer.svelte';
    import PeaksLayer from '$lib/components/map/peaks-layer/PeaksLayer.svelte';
    import RacesLayer from '$lib/components/map/races/RacesLayer.svelte';
    import ProtectedAreasLayer from '$lib/components/map/protected-areas/ProtectedAreasLayer.svelte';
    import AdminBoundariesLayer from '$lib/components/map/admin-boundaries/AdminBoundariesLayer.svelte';
    import VisitedCountryRegionFillsLayer from '$lib/components/map/admin-boundaries/VisitedCountryRegionFillsLayer.svelte';
    import CurrentAreaStats from '$lib/components/map/admin-boundaries/CurrentAreaStats.svelte';
    import StatsPanel from '$lib/components/map/StatsPanel.svelte';
    import StravaAttribution from '$lib/components/map/StravaAttribution.svelte';
    import StravaAuth from '$lib/components/map/peaks-layer/StravaAuth.svelte';
    import GarminButton from '$lib/components/map/peaks-layer/GarminButton.svelte';
    import PeaksPanel from '$lib/components/map/peaks-layer/PeaksPanel.svelte';
    import FeatureSearch from '$lib/components/map/FeatureSearch.svelte';
    import WeatherStationsLayer from '$lib/components/map/weather/WeatherStationsLayer.svelte';
    import WebcamsLayer from '$lib/components/map/weather/WebcamsLayer.svelte';
    import WeatherRadarLayer from '$lib/components/map/weather/WeatherRadarLayer.svelte';
    import Resizer from '$lib/components/Resizer.svelte';
    import { Toaster } from '$lib/components/ui/sonner';
    import { ListRootItem } from '$lib/components/file-list/file-list';
    import { i18n } from '$lib/i18n.svelte';
    import { settings } from '$lib/logic/settings';
    import { fileActions, loadFiles } from '$lib/logic/file-actions';
    import { selection } from '$lib/logic/selection';
    import { librarySelection } from '$lib/components/file-list/library-selection';
    import { onDestroy, onMount } from 'svelte';
    import { page } from '$app/state';
    import { gpxStatistics, hoveredPoint, slicedGPXStatistics } from '$lib/logic/statistics';
    import {
        activeRaceProfile,
        addElevationToActiveRaceProfile,
    } from '$lib/components/map/races/races-store';
    import { getURLForGoogleDriveFile } from '$lib/components/embedding/embedding';
    import { db } from '$lib/db';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { map } from '$lib/components/map/map';
    import { initOverlayController } from '$lib/components/map/overlay-controller';
    import { currentTool, Tool } from '$lib/components/toolbar/tools';
    import type maplibregl from 'maplibre-gl';
    import { derived } from 'svelte/store';

    const {
        treeFileView,
        elevationProfile,
        bottomPanelSize,
        rightPanelSize,
        additionalDatasets,
        elevationFill,
        activeOverlayPackages,
    } = settings;

    let bottomPanelWidth: number | undefined = $state();
    let mapInstance: maplibregl.Map | null = $state(null);
    let viewportWidth = $state(0);
    let touchStartX = $state<number | null>(null);
    let touchStartY = $state<number | null>(null);
    let touchGestureArmed = $state(false);
    let mapWasDragged = $state(false);
    // DEV: set to a number (e.g. 34) to simulate iPhone safe-area-inset-bottom without a real device.
    const DEV_SAFE_AREA_INSET_OVERRIDE: number | null = null;
    let measuredBottomSafeAreaInset = $state(0);
    let bottomSafeAreaInset = $derived(DEV_SAFE_AREA_INSET_OVERRIDE ?? measuredBottomSafeAreaInset);
    let teardownOverlayController: (() => void) | undefined;
    const SWIPE_THRESHOLD_PX = 64;
    const SWIPE_DIRECTION_RATIO = 1.2;
    const MOBILE_ELEVATION_OVERLAY_HEIGHT = 40;
    const MOBILE_ELEVATION_CONTENT_HEIGHT = 70;
    // Keep the floating mobile menu slightly lifted even without a safe-area inset.
    const MOBILE_MENU_BOTTOM_GAP_PX = 6;
    // Default bottom offset that keeps map controls clear of the mobile bottom toolbar.
    const MOBILE_CONTROL_DEFAULT_OFFSET_PX = 42;
    // Pull controls a touch upward from the raw inset so they sit inside the curved safe area.
    const MOBILE_SAFE_AREA_ADJUSTMENT_PX = 4;
    const MOBILE_TREE_PANEL_MAX_WIDTH = 220;
    const selectedElevationStatistics = derived(
        [gpxStatistics, activeRaceProfile],
        ([$gpxStatistics, $activeRaceProfile]) => $activeRaceProfile?.statistics ?? $gpxStatistics
    );
    let hasSelectedFileOrRoute = $derived(
        $selection.hasAnyChildren(new ListRootItem(), true, ['waypoints'])
    );
    let effectiveRightPanelSize = $derived(
        viewportWidth > 0 && viewportWidth < 640
            ? Math.min($rightPanelSize, MOBILE_TREE_PANEL_MAX_WIDTH)
            : $rightPanelSize
    );
    let showBottomPanel = $derived(
        $elevationProfile && (hasSelectedFileOrRoute || $activeRaceProfile != null)
    );
    let bottomPanelOrientation = $derived(
        bottomPanelWidth && bottomPanelWidth >= 540 && showBottomPanel ? 'horizontal' : 'vertical'
    );
    let effectiveBottomPanelSize = $derived(
        bottomPanelOrientation === 'vertical'
            ? Math.min($bottomPanelSize, MOBILE_ELEVATION_CONTENT_HEIGHT) +
                  MOBILE_ELEVATION_OVERLAY_HEIGHT
            : $bottomPanelSize
    );
    let bottomPanelStyle = $derived(`height: ${effectiveBottomPanelSize}px`);
    let rootFileTabsBottom = $derived(
        showBottomPanel
            ? `${MOBILE_MENU_BOTTOM_GAP_PX}px`
            : `max(${MOBILE_MENU_BOTTOM_GAP_PX}px, ${bottomSafeAreaInset}px)`
    );
    let mobileControlsBottom = $derived(
        showBottomPanel
            ? `${effectiveBottomPanelSize}px`
            : `${
                  bottomSafeAreaInset > 0
                      ? Math.max(
                            MOBILE_MENU_BOTTOM_GAP_PX,
                            bottomSafeAreaInset - MOBILE_SAFE_AREA_ADJUSTMENT_PX
                        )
                      : MOBILE_CONTROL_DEFAULT_OFFSET_PX
              }px`
    );
    let lastActiveRaceProfileKey = $state<string | null>(null);

    $effect(() => {
        const activeRaceProfileKey = $activeRaceProfile?.key ?? null;
        if (activeRaceProfileKey === lastActiveRaceProfileKey) {
            return;
        }

        lastActiveRaceProfileKey = activeRaceProfileKey;
        slicedGPXStatistics.set(undefined);
        hoveredPoint.set(null);
    });

    function measureBottomSafeAreaInset() {
        viewportWidth = window.innerWidth;
        if (DEV_SAFE_AREA_INSET_OVERRIDE !== null) {
            measuredBottomSafeAreaInset = DEV_SAFE_AREA_INSET_OVERRIDE;
            return;
        }
        const probe = document.createElement('div');
        probe.style.position = 'absolute';
        probe.style.visibility = 'hidden';
        probe.style.pointerEvents = 'none';
        probe.style.paddingBottom = 'env(safe-area-inset-bottom)';
        document.body.appendChild(probe);
        const measuredInset = Number.parseFloat(getComputedStyle(probe).paddingBottom);
        measuredBottomSafeAreaInset = Number.isFinite(measuredInset) ? measuredInset : 0;
        probe.remove();
    }

    onMount(async () => {
        measureBottomSafeAreaInset();
        window.addEventListener('resize', measureBottomSafeAreaInset);
        settings.connectToDatabase(db);
        teardownOverlayController = initOverlayController();
        fileStateCollection.connectToDatabase(db).then(() => {
            let files: string[] = JSON.parse(page.url.searchParams.get('files') || '[]');
            let ids: string[] = JSON.parse(page.url.searchParams.get('ids') || '[]');
            let urls: string[] = files.concat(ids.map(getURLForGoogleDriveFile));

            if (urls.length > 0) {
                let downloads: Promise<File | null>[] = [];
                urls.forEach((url) => {
                    downloads.push(
                        fetch(url)
                            .then((response) => response.blob())
                            .then((blob) => new File([blob], url.split('/').pop() ?? ''))
                    );
                });

                Promise.all(downloads).then((files) => {
                    loadFiles(files.filter((file) => file !== null));
                });
            }
        });
    });

    onDestroy(() => {
        window.removeEventListener('resize', measureBottomSafeAreaInset);
        teardownOverlayController?.();
        settings.disconnectFromDatabase();
        fileStateCollection.disconnectFromDatabase();
    });

    const onMapDragStart = () => {
        mapWasDragged = true;
    };

    const onMapDragEnd = () => {
        window.setTimeout(() => {
            mapWasDragged = false;
        }, 0);
    };

    const onMapClick = (e: maplibregl.MapMouseEvent) => {
        const originalEvent = e.originalEvent as {
            __mapLayerHandled?: boolean;
            __mapPopupHandled?: boolean;
        };
        window.setTimeout(() => {
            if (mapWasDragged) return;
            const ev = e.originalEvent as MouseEvent;
            if (originalEvent.__mapLayerHandled || originalEvent.__mapPopupHandled) return;
            if (ev.shiftKey || ev.ctrlKey || ev.metaKey) return;

            const hasSelection = $selection.size > 0 || $librarySelection.selectedRefs.length > 0;
            if (hasSelection) {
                selection.clear();
                librarySelection.clear();
                return;
            }

            if ($treeFileView) {
                treeFileView.set(false);
            }
        }, 0);
    };

    $effect(() => {
        const unsubscribe = map.subscribe((nextMap) => {
            if (mapInstance === nextMap) return;
            if (mapInstance) {
                mapInstance.off('dragstart', onMapDragStart);
                mapInstance.off('dragend', onMapDragEnd);
                mapInstance.off('click', onMapClick);
            }
            mapInstance = nextMap;
            if (nextMap) {
                nextMap.on('dragstart', onMapDragStart);
                nextMap.on('dragend', onMapDragEnd);
                nextMap.on('click', onMapClick);
            }
        });

        return () => {
            unsubscribe();
            if (mapInstance) {
                mapInstance.off('dragstart', onMapDragStart);
                mapInstance.off('dragend', onMapDragEnd);
                mapInstance.off('click', onMapClick);
                mapInstance = null;
            }
        };
    });

    $effect(() => {
        const bottomPadding = showBottomPanel ? effectiveBottomPanelSize : 0;
        const rightPadding = $treeFileView ? effectiveRightPanelSize : 0;

        if (!mapInstance) return;

        const newPadding = { bottom: bottomPadding, top: 0, left: 0, right: rightPadding };
        const oldPadding = mapInstance.getPadding();

        if (
            (oldPadding.bottom ?? 0) === newPadding.bottom &&
            (oldPadding.right ?? 0) === newPadding.right
        )
            return;

        // Capture mapInstance to avoid null checks in callback
        const currentMapInstance = mapInstance;

        // Defer map update to next frame to avoid blocking UI
        requestAnimationFrame(() => {
            const container = currentMapInstance.getContainer();
            const newCenterPx: [number, number] = [
                (container.clientWidth + newPadding.left - newPadding.right) / 2,
                (container.clientHeight + newPadding.top - newPadding.bottom) / 2,
            ];
            const visibleCenter = currentMapInstance.unproject(newCenterPx);
            currentMapInstance.jumpTo({ center: visibleCenter, padding: newPadding });
        });
    });

    function handleTouchStart(event: TouchEvent) {
        if (event.touches.length !== 1) return;
        const touch = event.touches[0];
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        const panelLeftEdge = viewportWidth - effectiveRightPanelSize;
        const canCloseFromPanel = $treeFileView && touch.clientX >= panelLeftEdge;
        touchGestureArmed = canCloseFromPanel;
    }

    function handleTouchEnd(event: TouchEvent) {
        if (!touchGestureArmed || touchStartX === null || touchStartY === null) {
            touchGestureArmed = false;
            touchStartX = null;
            touchStartY = null;
            return;
        }
        if (event.changedTouches.length === 0) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - touchStartX;
        const dy = touch.clientY - touchStartY;
        const mostlyHorizontal = Math.abs(dx) > Math.abs(dy) * SWIPE_DIRECTION_RATIO;

        if (mostlyHorizontal) {
            if ($treeFileView && dx >= SWIPE_THRESHOLD_PX) {
                treeFileView.set(false);
            }
        }

        touchGestureArmed = false;
        touchStartX = null;
        touchStartY = null;
    }
</script>

<div class="fixed mt-[100%] -z-10 text-transparent">
    <h1>{i18n._('metadata.home_title')} — {i18n._('metadata.app_title')}</h1>
    <p>{i18n._('metadata.description')}</p>
    <h2>{i18n._('toolbar.routing.tooltip')}</h2>
    <p>{i18n._('toolbar.routing.help_no_file')}</p>
    <p>{i18n._('toolbar.routing.help')}</p>
    <h3>{i18n._('toolbar.routing.reverse.button')}</h3>
    <p>{i18n._('toolbar.routing.reverse.tooltip')}</p>
    <h3>{i18n._('toolbar.routing.route_back_to_start.button')}</h3>
    <p>{i18n._('toolbar.routing.route_back_to_start.tooltip')}</p>
    <h3>{i18n._('toolbar.routing.round_trip.button')}</h3>
    <p>{i18n._('toolbar.routing.round_trip.tooltip')}</p>
    <h3>{i18n._('toolbar.routing.start_loop_here')}</h3>
    <h2>{i18n._('toolbar.scissors.tooltip')}</h2>
    <p>{i18n._('toolbar.scissors.help')}</p>
    <h2>{i18n._('toolbar.time.tooltip')}</h2>
    <p>{i18n._('toolbar.time.help')}</p>
    <h2>{i18n._('toolbar.merge.tooltip')}</h2>
    <h3>{i18n._('toolbar.merge.merge_traces')}</h3>
    <p>{i18n._('toolbar.merge.help_merge_traces')}</p>
    <h3>{i18n._('toolbar.merge.merge_contents')}</h3>
    <p>{i18n._('toolbar.merge.help_merge_contents')}</p>
    <h2>{i18n._('toolbar.elevation.button')}</h2>
    <p>{i18n._('toolbar.elevation.help')}</p>
    <h2>{i18n._('toolbar.waypoint.tooltip')}</h2>
    <p>{i18n._('toolbar.waypoint.help')}</p>
    <h2>{i18n._('toolbar.reduce.tooltip')}</h2>
    <p>{i18n._('toolbar.reduce.help')}</p>
    <h2>{i18n._('toolbar.clean.tooltip')}</h2>
    <p>{i18n._('toolbar.clean.help')}</p>
    <h2>
        {i18n._('gpx.files')}, {i18n._('gpx.tracks')}, {i18n._('gpx.segments')}, {i18n._(
            'gpx.waypoints'
        )}
    </h2>
</div>

<svelte:window
    ontouchstart={handleTouchStart}
    ontouchend={handleTouchEnd}
    ontouchcancel={() => {
        touchGestureArmed = false;
        touchStartX = null;
        touchStartY = null;
    }}
/>

<div
    class="fixed flex flex-row w-dvw h-dvh"
    style:--right-panel-width="{$treeFileView ? effectiveRightPanelSize : 0}px"
    style:--bottom-panel-height="{showBottomPanel ? effectiveBottomPanelSize : 0}px"
    style:--mobile-controls-bottom={mobileControlsBottom}
    style:--map-controls-lift={$activeOverlayPackages?.length ? '36px' : '0px'}
>
    <div class="grow h-full min-w-0 relative">
        <div class="absolute inset-0">
            <Menu />
            <div
                class="absolute top-0 bottom-0 left-0 z-20 flex flex-col justify-start pt-12 sm:pt-100 pointer-events-none"
            >
                <Toolbar />
            </div>
            <Map class="h-full {$treeFileView ? 'tree-view' : 'horizontal'}" />
            <FeatureSearch />
            <StreetViewControl />
            <GPXLayers />
            <BoxSelect />
            {#if $currentTool === Tool.CLEAN}
                <CleanAreaSelection />
            {/if}
            {#if $currentTool === Tool.VISITED_HIGHWAYS_STATS}
                <VisitedHighwaysAreaSelection />
            {/if}
            <SavedPathsLayer />
            <LibraryLocationsLayer />
            <AdminBoundariesLayer />
            <CurrentAreaStats />
            <StravaAuth />
            <GarminButton />
            <StatsPanel />
            <StravaAttribution />
            {#if $activeOverlayPackages?.includes('statshunters')}
                <StatsHuntersLayer />
            {/if}
            {#if $activeOverlayPackages?.includes('trails')}
                <TrailsLayer />
            {/if}
            {#if $activeOverlayPackages?.includes('poi')}
                <OverpassLayerInit />
            {/if}
            {#if $activeOverlayPackages?.includes('visited')}
                <VisitedCountryRegionFillsLayer />
            {/if}
            {#if $activeOverlayPackages?.includes('peaks-parks')}
                <PeaksLayer />
                <ProtectedAreasLayer />
                <PeaksPanel />
            {/if}
            {#if $activeOverlayPackages?.includes('races')}
                <RacesLayer />
            {/if}
            {#if $activeOverlayPackages?.includes('weather')}
                <WeatherStationsLayer />
                <WebcamsLayer />
                <WeatherRadarLayer />
            {/if}
            <CoordinatesPopup />
            <MapItemContextMenu />
            <MapLocationContextMenu />
            <Toaster richColors />
            <div
                class="pointer-events-none absolute left-0 z-30 w-full"
                style:bottom={rootFileTabsBottom}
                style:margin-bottom={showBottomPanel ? `${effectiveBottomPanelSize}px` : '0px'}
            >
                <RootFileTabs />
            </div>
        </div>
        {#if showBottomPanel}
            <div
                class="absolute bottom-0 left-0 z-20 flex flex-col bg-background/95"
                style:right="var(--right-panel-width, 0px)"
            >
                <Resizer
                    orientation="row"
                    bind:after={$bottomPanelSize}
                    minAfter={100}
                    maxAfter={300}
                />
                <div
                    bind:offsetWidth={bottomPanelWidth}
                    class="flex {bottomPanelOrientation == 'vertical'
                        ? 'flex-col'
                        : 'flex-row pt-2'} gap-1 pl-2"
                    style={bottomPanelStyle}
                >
                    {#if bottomPanelOrientation == 'horizontal'}
                        <GPXStatistics
                            gpxStatistics={selectedElevationStatistics}
                            {slicedGPXStatistics}
                            orientation="vertical"
                        />
                        <ElevationProfile
                            gpxStatistics={selectedElevationStatistics}
                            {slicedGPXStatistics}
                            {hoveredPoint}
                            {additionalDatasets}
                            {elevationFill}
                            onRequestElevation={$activeRaceProfile
                                ? addElevationToActiveRaceProfile
                                : fileActions.addElevationToSelection}
                            onRecalculateSurface={$activeRaceProfile
                                ? undefined
                                : fileActions.recalculateSurfaceToSelection}
                        />
                    {:else}
                        <ElevationProfile
                            gpxStatistics={selectedElevationStatistics}
                            {slicedGPXStatistics}
                            {hoveredPoint}
                            {additionalDatasets}
                            {elevationFill}
                            onRequestElevation={$activeRaceProfile
                                ? addElevationToActiveRaceProfile
                                : fileActions.addElevationToSelection}
                            onRecalculateSurface={$activeRaceProfile
                                ? undefined
                                : fileActions.recalculateSurfaceToSelection}
                        >
                            {#snippet topOverlay()}
                                <GPXStatistics
                                    gpxStatistics={selectedElevationStatistics}
                                    {slicedGPXStatistics}
                                    orientation="horizontal"
                                    summaryOnly={true}
                                    class="rounded-md bg-background/85 px-2 py-0.5 sm:px-3 sm:py-1 shadow-sm backdrop-blur-sm"
                                />
                            {/snippet}
                        </ElevationProfile>
                    {/if}
                </div>
            </div>
        {/if}
        <button
            type="button"
            class="absolute top-1/2 z-40 flex h-12 w-6 -translate-y-1/2 items-center justify-center border border-border/80 bg-background/95 text-muted-foreground shadow-sm backdrop-blur will-change-transform hover:bg-accent hover:text-foreground {$treeFileView
                ? 'translate-x-0 rounded-l-md border-r-0'
                : 'translate-x-0 rounded-l-md border-r-0'}"
            style:right={$treeFileView ? `${effectiveRightPanelSize}px` : '0px'}
            aria-label={$treeFileView
                ? `${i18n._('menu.hide')} ${i18n._('menu.tree_file_view')}`
                : i18n._('menu.tree_file_view')}
            title={$treeFileView
                ? `${i18n._('menu.hide')} ${i18n._('menu.tree_file_view')}`
                : i18n._('menu.tree_file_view')}
            onclick={() => treeFileView.set(!$treeFileView)}
        >
            {#if $treeFileView}
                <ChevronRight size="14" />
            {:else}
                <ChevronLeft size="14" />
            {/if}
        </button>
        {#if $treeFileView}
            <div
                class="absolute top-0 right-0 z-30 h-full pointer-events-auto opacity-100"
                style="width: {effectiveRightPanelSize}px;"
            >
                <LibraryTree class="h-full bg-background" style="width: 100%;" />
            </div>
        {/if}
    </div>
</div>

<style lang="postcss">
    @reference "tailwindcss";

    div :global(.toaster.group) {
        @apply absolute;
        @apply right-2;
        --offset: 50px !important;
    }
</style>
