<script lang="ts">
    import ElevationProfile from '#lib/components/elevation-profile/ElevationProfile.svelte';
    import GPXStatistics from '#lib/components/GPXStatistics.svelte';
    import Resizer from '#lib/components/Resizer.svelte';
    import {
        ListFileItem,
        ListRootItem,
        ListTrackItem,
        ListTrackSegmentItem,
    } from '#lib/components/file-list/file-list.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import { settings } from '#lib/logic/settings.js';
    import { fileActions } from '#lib/logic/file-actions.js';
    import { selection } from '#lib/logic/selection.js';
    import { gpxStatistics, hoveredPoint, slicedGPXStatistics } from '#lib/logic/statistics.js';
    import {
        activeRaceProfile,
        addElevationToActiveRaceProfile,
    } from '#lib/components/map/races/races-store.js';
    import { get } from 'svelte/store';
    import { derived } from 'svelte/store';

    const MOBILE_ELEVATION_OVERLAY_HEIGHT = 40;
    const MOBILE_ELEVATION_CONTENT_HEIGHT = 70;

    const { elevationProfile, bottomPanelSize, additionalDatasets, elevationFill } = settings;

    let {
        showBottomPanel = $bindable(false),
        effectiveBottomPanelSize = $bindable(0),
    }: {
        showBottomPanel?: boolean;
        effectiveBottomPanelSize?: number;
    } = $props();

    let bottomPanelWidth: number | undefined = $state();
    let lastActiveRaceProfileKey = $state<string | null>(null);

    const selectedElevationStatistics = derived(
        [gpxStatistics, activeRaceProfile],
        ([$gpxStatistics, $activeRaceProfile]) => $activeRaceProfile?.statistics ?? $gpxStatistics
    );

    let hasSelectedFileOrRoute = $derived(
        $selection.hasAnyChildren(new ListRootItem(), true, ['waypoints'])
    );

    let bottomPanelOrientation = $derived(
        bottomPanelWidth && bottomPanelWidth >= 540 && showBottomPanel ? 'horizontal' : 'vertical'
    );

    let bottomPanelStyle = $derived(`height: ${effectiveBottomPanelSize}px`);

    let onRequestElevation = $derived(
        $activeRaceProfile ? addElevationToActiveRaceProfile : fileActions.addElevationToSelection
    );
    let onRecalculateSurface = $derived(
        $activeRaceProfile ? undefined : fileActions.recalculateSurfaceToSelection
    );

    let elevationProfileTitle = $derived.by(() => {
        if ($activeRaceProfile) {
            return $activeRaceProfile.name;
        }

        const selectedItems = $selection.getSelected();
        if (selectedItems.length !== 1) {
            return undefined;
        }

        const selectedItem = selectedItems[0];
        const file = fileStateCollection.getFile(selectedItem.getFileId());
        if (!file) {
            return undefined;
        }

        if (selectedItem instanceof ListFileItem) {
            return file.metadata.name ?? 'Route';
        }

        if (selectedItem instanceof ListTrackItem) {
            return selectedItem.getTrackIndex() === 0
                ? (file.trk[selectedItem.getTrackIndex()]?.name ?? file.metadata.name ?? 'Route')
                : `${file.trk[selectedItem.getTrackIndex()]?.name ?? file.metadata.name ?? 'Route'} (${selectedItem.getTrackIndex() + 1})`;
        }

        if (selectedItem instanceof ListTrackSegmentItem) {
            const trackName =
                file.trk[selectedItem.getTrackIndex()]?.name ?? file.metadata.name ?? 'Route';

            return get(settings.treeFileView)
                ? `${trackName} (${selectedItem.getSegmentIndex() + 1})`
                : trackName;
        }

        return file.metadata.name ?? 'Route';
    });

    $effect(() => {
        showBottomPanel = !!(
            $elevationProfile &&
            (hasSelectedFileOrRoute || $activeRaceProfile != null)
        );
    });

    $effect(() => {
        effectiveBottomPanelSize =
            bottomPanelOrientation === 'vertical'
                ? Math.min($bottomPanelSize, MOBILE_ELEVATION_CONTENT_HEIGHT) +
                  MOBILE_ELEVATION_OVERLAY_HEIGHT
                : $bottomPanelSize;
    });

    $effect(() => {
        const activeRaceProfileKey = $activeRaceProfile?.key ?? null;
        if (activeRaceProfileKey === lastActiveRaceProfileKey) return;
        lastActiveRaceProfileKey = activeRaceProfileKey;
        slicedGPXStatistics.set(undefined);
        hoveredPoint.set(null);
    });
</script>

{#if showBottomPanel}
    <div
        class="absolute bottom-0 left-0 z-20 flex flex-col bg-background/95"
        style:right="var(--right-panel-width, 0px)"
    >
        <Resizer orientation="row" bind:after={$bottomPanelSize} minAfter={100} maxAfter={300} />
        <div
            bind:offsetWidth={bottomPanelWidth}
            class="flex {bottomPanelOrientation == 'vertical'
                ? 'flex-col'
                : 'flex-row pt-2'} gap-1 pl-2"
            style={bottomPanelStyle}
        >
            {#snippet statsTopOverlay()}
                <GPXStatistics
                    gpxStatistics={selectedElevationStatistics}
                    {slicedGPXStatistics}
                    orientation="horizontal"
                    summaryOnly={true}
                    class="rounded-md bg-background/85 px-2 py-0.5 sm:px-3 sm:py-1 shadow-sm backdrop-blur-sm"
                />
            {/snippet}

            {#if bottomPanelOrientation == 'horizontal'}
                <GPXStatistics
                    gpxStatistics={selectedElevationStatistics}
                    {slicedGPXStatistics}
                    orientation="vertical"
                />
            {/if}
            <ElevationProfile
                gpxStatistics={selectedElevationStatistics}
                {slicedGPXStatistics}
                {hoveredPoint}
                {additionalDatasets}
                {elevationFill}
                title={elevationProfileTitle}
                {onRequestElevation}
                {onRecalculateSurface}
                topOverlay={bottomPanelOrientation !== 'horizontal' ? statsTopOverlay : undefined}
            />
        </div>
    </div>
{/if}
