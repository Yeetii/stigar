<script lang="ts">
    import GPXLayers from '$lib/components/map/gpx-layer/GPXLayers.svelte';
    import ElevationProfile from '$lib/components/elevation-profile/ElevationProfile.svelte';
    import LibraryTree from '$lib/components/file-list/LibraryTree.svelte';
    import RootFileTabs from '$lib/components/file-list/RootFileTabs.svelte';
    import GPXStatistics from '$lib/components/GPXStatistics.svelte';
    import Map from '$lib/components/map/Map.svelte';
    import Menu from '$lib/components/Menu.svelte';
    import Toolbar from '$lib/components/toolbar/Toolbar.svelte';
    import { ChevronLeft, ChevronRight } from '@lucide/svelte';
    import StreetViewControl from '$lib/components/map/street-view-control/StreetViewControl.svelte';
    import LayerControl from '$lib/components/map/layer-control/LayerControl.svelte';
    import CoordinatesPopup from '$lib/components/map/CoordinatesPopup.svelte';
    import SavedPathsLayer from '$lib/components/map/saved-paths/SavedPathsLayer.svelte';
    import LibraryLocationsLayer from '$lib/components/map/library-locations/LibraryLocationsLayer.svelte';
    import StatsHuntersLayer from '$lib/components/map/statshunters/StatsHuntersLayer.svelte';
    import TrailsLayer from '$lib/components/map/trails/TrailsLayer.svelte';
    import PeaksLayer from '$lib/components/map/peaks-layer/PeaksLayer.svelte';
    import RacesLayer from '$lib/components/map/races/RacesLayer.svelte';
    import ProtectedAreasLayer from '$lib/components/map/protected-areas/ProtectedAreasLayer.svelte';
    import AdminBoundariesLayer from '$lib/components/map/admin-boundaries/AdminBoundariesLayer.svelte';
    import CurrentAreaStats from '$lib/components/map/admin-boundaries/CurrentAreaStats.svelte';
    import DebugOverlay from '$lib/components/map/DebugOverlay.svelte';
    import StatsPanel from '$lib/components/map/StatsPanel.svelte';
    import PeaksAuth from '$lib/components/map/peaks-layer/PeaksAuth.svelte';
    import PeaksPanel from '$lib/components/map/peaks-layer/PeaksPanel.svelte';
    import RacesPanel from '$lib/components/map/races/RacesPanel.svelte';
    import Resizer from '$lib/components/Resizer.svelte';
    import { Toaster } from '$lib/components/ui/sonner';
    import { ListRootItem } from '$lib/components/file-list/file-list';
    import { i18n } from '$lib/i18n.svelte';
    import { settings } from '$lib/logic/settings';
    import { loadFiles } from '$lib/logic/file-actions';
    import { selection } from '$lib/logic/selection';
    import { onDestroy, onMount } from 'svelte';
    import { page } from '$app/state';
    import { gpxStatistics, hoveredPoint, slicedGPXStatistics } from '$lib/logic/statistics';
    import { getURLForGoogleDriveFile } from '$lib/components/embedding/embedding';
    import { db } from '$lib/db';
    import { fileStateCollection } from '$lib/logic/file-state';

    const {
        treeFileView,
        elevationProfile,
        bottomPanelSize,
        rightPanelSize,
        additionalDatasets,
        elevationFill,
    } = settings;

    let bottomPanelWidth: number | undefined = $state();
    let hasSelectedFileOrRoute = $derived(
        $selection.hasAnyChildren(new ListRootItem(), true, ['waypoints'])
    );
    let showBottomPanel = $derived($elevationProfile && hasSelectedFileOrRoute);
    let bottomPanelOrientation = $derived(
        bottomPanelWidth && bottomPanelWidth >= 540 && showBottomPanel ? 'horizontal' : 'vertical'
    );

    onMount(async () => {
        settings.connectToDatabase(db);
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
        settings.disconnectFromDatabase();
        fileStateCollection.disconnectFromDatabase();
    });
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

<div class="fixed flex flex-row w-dvw h-dvh">
    <div class="flex flex-col grow h-full min-w-0">
        <div class="grow relative">
            <Menu />
            <div
                class="absolute top-0 bottom-0 left-0 z-20 flex flex-col justify-center pointer-events-none"
            >
                <Toolbar />
            </div>
            <Map class="h-full {$treeFileView ? 'tree-view' : 'horizontal'}" />
            <StreetViewControl />
            <LayerControl />
            <GPXLayers />
            <SavedPathsLayer />
            <LibraryLocationsLayer />
            <StatsHuntersLayer />
            <TrailsLayer />
            <ProtectedAreasLayer />
            <AdminBoundariesLayer />
            <CurrentAreaStats />
            <DebugOverlay />
            <PeaksLayer />
            <RacesLayer />
            <PeaksAuth />
            <StatsPanel />
            <PeaksPanel />
            <RacesPanel />
            <CoordinatesPopup />
            <Toaster richColors />
            <div class="pointer-events-none absolute bottom-[3px] left-0 z-30 w-full">
                <RootFileTabs />
            </div>
        </div>
        {#if showBottomPanel}
            <Resizer
                orientation="row"
                bind:after={$bottomPanelSize}
                minAfter={100}
                maxAfter={300}
            />
        {/if}
        {#if showBottomPanel}
            <div
                bind:offsetWidth={bottomPanelWidth}
                class="flex {bottomPanelOrientation == 'vertical'
                    ? 'flex-col'
                    : 'flex-row py-2'} gap-1 px-4"
                style={`height: ${$bottomPanelSize}px`}
            >
                <GPXStatistics
                    {gpxStatistics}
                    {slicedGPXStatistics}
                    orientation={bottomPanelOrientation == 'horizontal' ? 'vertical' : 'horizontal'}
                />
                <ElevationProfile
                    {gpxStatistics}
                    {slicedGPXStatistics}
                    {hoveredPoint}
                    {additionalDatasets}
                    {elevationFill}
                />
            </div>
        {/if}
    </div>
    <button
        type="button"
        class="absolute top-1/2 z-40 flex h-12 w-6 -translate-y-1/2 items-center justify-center border border-border/80 bg-background/95 text-muted-foreground shadow-sm backdrop-blur transition-[right,color,background-color,transform] hover:bg-accent hover:text-foreground {$treeFileView
            ? 'translate-x-0 rounded-l-md border-r-0'
            : 'translate-x-0 rounded-l-md border-r-0'}"
        style:right={$treeFileView ? `${$rightPanelSize}px` : '0px'}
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
        <Resizer orientation="col" bind:after={$rightPanelSize} minAfter={100} maxAfter={400} />
        <LibraryTree style="width: {$rightPanelSize}px" />
    {/if}
</div>

<style lang="postcss">
    @reference "tailwindcss";

    div :global(.toaster.group) {
        @apply absolute;
        @apply right-2;
        --offset: 50px !important;
    }
</style>
