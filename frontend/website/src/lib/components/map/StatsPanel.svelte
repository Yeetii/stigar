<script lang="ts">
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { db } from '#lib/db.js';
    import { map } from '#lib/components/map/map.js';
    import { focusPeakFeature, zoomToGeometry } from '#lib/components/map/map-focus.js';
    import CustomControl from '#lib/components/map/custom-control/CustomControl.svelte';
    import ButtonWithTooltip from '#lib/components/ButtonWithTooltip.svelte';
    import { BarChart2 } from '@lucide/svelte';
    import { settings } from '#lib/logic/settings.js';
    import type { OverlayPackageId } from '#lib/logic/settings.js';
    import { activeSession } from '#lib/stores/session-store.js';
    import { get } from 'svelte/store';
    import { idsMatch } from '#lib/components/map/id-matching.js';
    import { exploredTrailsData, loadExploredTrails } from './explored-trails/explored-trails';
    import {
        loadSummitStats,
        peaksData,
        selectedPeakGroupIds,
        summitStats,
        summitStatsLoading,
        summitedPeaksData,
    } from './peaks-layer/peaks-store';
    import { protectedAreasData } from './protected-areas/protected-areas';
    import {
        loadVisitedRegions,
        loadVisitedProtectedAreas,
        visitedProtectedAreas,
        visitedProtectedAreasLoading,
        visitedRegions,
        visitedRegionsLoading,
    } from '#lib/stores/visited-areas.js';
    import {
        getVisitedPathName,
        getVisitedPathSummary,
        loadVisitedPaths,
        type VisitedPath,
        visitedPaths,
        visitedPathsLoading,
    } from '#lib/stores/visited-path-stats.js';

    let open = $state(false);
    let showAllProtectedAreas = $state(false);

    const summitBuckets = $derived.by(() =>
        ($summitStats?.totalPeaksClimbedCategorized ?? []).map((count, index) => ({
            label: index === 0 ? '<1000 m' : `>=${index * 1000} m`,
            count,
        }))
    );

    const areaStats = $derived.by(() => {
        const stats = {
            total: $visitedProtectedAreas.length,
            nationalParks: 0,
            natureReserves: 0,
        };

        for (const area of $visitedProtectedAreas) {
            if (area.areaType === 'national_park') {
                stats.nationalParks += 1;
            } else if (area.areaType === 'nature_reserve') {
                stats.natureReserves += 1;
            }
        }

        return stats;
    });

    const visibleProtectedAreas = $derived.by(() => {
        return showAllProtectedAreas ? $visitedProtectedAreas : $visitedProtectedAreas.slice(0, 10);
    });

    const topVisitedPaths = $derived.by(() => {
        return $visitedPaths.slice(0, 12);
    });

    $effect(() => {
        if (!open) {
            showAllProtectedAreas = false;
        }

        if (!open || !$activeSession) {
            return;
        }

        void loadSummitStats();
        void loadVisitedProtectedAreas();
        void loadVisitedRegions();
        void loadVisitedPaths();
    });

    function getAreaTypeLabel(areaType: string) {
        switch (areaType) {
            case 'national_park':
                return 'National park';
            case 'nature_reserve':
                return 'Nature reserve';
            default:
                return 'Protected area';
        }
    }

    function formatDate(dateString: string) {
        const date = new Date(dateString);
        return Number.isNaN(date.valueOf()) ? dateString : date.toLocaleDateString();
    }

    function getPathVisitCount(path: VisitedPath) {
        return path.timesVisited;
    }

    function getPathLastVisited(path: VisitedPath) {
        const lastVisited = path.last ?? path.first;
        return lastVisited ? formatDate(lastVisited) : null;
    }

    const { showPeaks, showProtectedAreas, activeOverlayPackages } = settings;
    const { showExploredTrails } = settings;

    const activePackages = $derived<OverlayPackageId[]>($activeOverlayPackages ?? []);
    const hasOverlays = $derived(activePackages.length > 0);
    function showSection(...ids: OverlayPackageId[]) {
        return !hasOverlays || ids.some((id) => activePackages.includes(id));
    }

    function findPeakFeature(peakId: string) {
        return [...get(summitedPeaksData).features, ...get(peaksData).features].find(
            (candidate) =>
                idsMatch(candidate.id, peakId) ||
                idsMatch(candidate.properties?.id, peakId) ||
                idsMatch(candidate.properties?.osmId, peakId)
        );
    }

    async function findPeakFeatureFromDb(peakId: string) {
        const direct = await db.peaksdata.get(peakId);
        if (direct?.feature) {
            return direct.feature;
        }

        const entries = await db.peaksdata.toArray();
        const match = entries.find(
            (entry) =>
                idsMatch(entry.id, peakId) ||
                idsMatch(entry.feature.properties?.id, peakId) ||
                idsMatch(entry.feature.properties?.osmId, peakId)
        );
        return match?.feature;
    }

    function findExploredTrailFeature(osmId: string) {
        return get(exploredTrailsData).features.find(
            (candidate) =>
                idsMatch(candidate.id, osmId) ||
                idsMatch(candidate.properties?.id, osmId) ||
                idsMatch(candidate.properties?.osmId, osmId)
        );
    }

    function findProtectedAreaFeature(areaId: string) {
        return get(protectedAreasData).features.find(
            (candidate) =>
                idsMatch(candidate.id, areaId) ||
                idsMatch(candidate.properties?.id, areaId) ||
                idsMatch(candidate.properties?.osmId, areaId)
        );
    }

    async function focusPeak(peakId: string) {
        showPeaks.set(true);

        let feature = findPeakFeature(peakId);
        if (!feature) {
            feature = await findPeakFeatureFromDb(peakId);
        }

        const mapInstance = get(map);
        if (!mapInstance) {
            return;
        }

        if (!feature) {
            return;
        }

        if (focusPeakFeature(mapInstance, feature)) {
            open = false;
        }
    }

    async function focusPath(osmId: string) {
        showExploredTrails.set(true);

        let feature = findExploredTrailFeature(osmId);
        if (!feature) {
            await loadExploredTrails();
            feature = findExploredTrailFeature(osmId);
        }

        const mapInstance = get(map);
        if (!mapInstance) {
            return;
        }

        if (!feature) {
            return;
        }

        const didZoom = zoomToGeometry(mapInstance, feature.geometry);
        if (didZoom) {
            open = false;
        }
    }

    function focusProtectedArea(areaId: string) {
        showProtectedAreas.set(true);

        const feature = findProtectedAreaFeature(areaId);
        if (!feature) {
            return;
        }

        const mapInstance = get(map);
        if (!mapInstance) {
            return;
        }

        const didZoom = zoomToGeometry(mapInstance, feature.geometry);
        if (didZoom) {
            open = false;
        }
    }
</script>

{#if $activeSession}
    <CustomControl class="w-[29px] h-[29px] shrink-0">
        <ButtonWithTooltip
            variant="ghost"
            class="w-full h-full"
            side="left"
            label="Stats"
            onclick={() => (open = true)}
        >
            <BarChart2 size="18" />
        </ButtonWithTooltip>
    </CustomControl>
{/if}

<Dialog.Root bind:open>
    <Dialog.Trigger class="hidden" />
    <Dialog.Portal>
        <Dialog.Content
            class="fixed left-[50%] top-[50%] z-50 flex max-h-[85vh] w-[min(92vw,44rem)] translate-x-[-50%] translate-y-[-50%] flex-col gap-4 rounded-md border bg-background p-4 shadow-lg"
        >
            <Dialog.Header>
                <Dialog.Title>Stats</Dialog.Title>
                <Dialog.Description>
                    Review your summit totals, most visited peaks, and protected area visits.
                </Dialog.Description>
            </Dialog.Header>

            {#if !$activeSession}
                <p class="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                    Connect Strava to view personal statistics.
                </p>
            {:else}
                <div class="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pr-1">
                    {#if showSection('peaks-parks')}
                        <section class="flex flex-col gap-3 rounded-md border p-3">
                            <div>
                                <h3 class="font-semibold">Summit stats</h3>
                                <p class="text-sm text-muted-foreground">
                                    Your connected Strava peak summary.
                                </p>
                            </div>

                            {#if $summitStatsLoading && !$summitStats}
                                <p class="text-sm text-muted-foreground">Loading summit stats...</p>
                            {:else if $summitStats}
                                <div class="flex flex-col gap-4 text-sm">
                                    <div class="grid gap-3 sm:grid-cols-2">
                                        <div class="rounded-md bg-secondary p-3">
                                            <p
                                                class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                            >
                                                Total climbed
                                            </p>
                                            <p class="mt-1 text-2xl font-semibold">
                                                {$summitStats.totalPeaksClimbed}
                                            </p>
                                        </div>
                                        <div class="rounded-md bg-secondary p-3">
                                            <p
                                                class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                            >
                                                Peak groups selected
                                            </p>
                                            <p class="mt-1 text-2xl font-semibold">
                                                {$selectedPeakGroupIds.length}
                                            </p>
                                        </div>
                                    </div>

                                    <div>
                                        <h4 class="font-medium">Most visited peaks</h4>
                                        {#if $summitStats.mostVisitedPeaks.length === 0}
                                            <p class="mt-2 text-muted-foreground">
                                                No summit data yet.
                                            </p>
                                        {:else}
                                            <ol class="mt-2 flex flex-col gap-2">
                                                {#each $summitStats.mostVisitedPeaks as peak, index (peak.id)}
                                                    <li>
                                                        <button
                                                            type="button"
                                                            class="flex w-full items-baseline justify-between gap-3 rounded-md bg-secondary/60 px-3 py-2 text-left transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                            onclick={() => void focusPeak(peak.id)}
                                                        >
                                                            <span>{index + 1}. {peak.name}</span>
                                                            <span
                                                                class="shrink-0 text-muted-foreground"
                                                            >
                                                                {peak.elevation} m · {peak.count}x
                                                            </span>
                                                        </button>
                                                    </li>
                                                {/each}
                                            </ol>
                                        {/if}
                                    </div>

                                    <div>
                                        <h4 class="font-medium">Elevation bands</h4>
                                        <div class="mt-2 grid gap-2 sm:grid-cols-2">
                                            {#each summitBuckets as bucket (bucket.label)}
                                                <div
                                                    class="flex items-center justify-between rounded-md border px-3 py-2"
                                                >
                                                    <span>{bucket.label}</span>
                                                    <span class="font-medium">{bucket.count}</span>
                                                </div>
                                            {/each}
                                        </div>
                                    </div>
                                </div>
                            {:else}
                                <p class="text-sm text-muted-foreground">
                                    No summit stats available.
                                </p>
                            {/if}
                        </section>
                    {/if}

                    {#if showSection('peaks-parks', 'visited')}
                        <section class="flex flex-col gap-3 rounded-md border p-3">
                            <div>
                                <h3 class="font-semibold">Visited protected areas</h3>
                                <p class="text-sm text-muted-foreground">
                                    Areas intersected by your imported Strava activity routes.
                                </p>
                            </div>

                            {#if $visitedProtectedAreasLoading && $visitedProtectedAreas.length === 0}
                                <p class="text-sm text-muted-foreground">
                                    Loading protected areas...
                                </p>
                            {:else}
                                <div class="grid gap-3 sm:grid-cols-3">
                                    <div class="rounded-md bg-secondary p-3">
                                        <p
                                            class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                        >
                                            Total areas
                                        </p>
                                        <p class="mt-1 text-2xl font-semibold">{areaStats.total}</p>
                                    </div>
                                    <div class="rounded-md bg-secondary p-3">
                                        <p
                                            class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                        >
                                            National parks
                                        </p>
                                        <p class="mt-1 text-2xl font-semibold">
                                            {areaStats.nationalParks}
                                        </p>
                                    </div>
                                    <div class="rounded-md bg-secondary p-3">
                                        <p
                                            class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                        >
                                            Nature reserves
                                        </p>
                                        <p class="mt-1 text-2xl font-semibold">
                                            {areaStats.natureReserves}
                                        </p>
                                    </div>
                                </div>

                                {#if $visitedProtectedAreas.length === 0}
                                    <p class="text-sm text-muted-foreground">
                                        No protected area visits have been matched yet.
                                    </p>
                                {:else}
                                    <ol class="flex flex-col gap-2 text-sm">
                                        {#each visibleProtectedAreas as area (area.areaId)}
                                            <li>
                                                <button
                                                    type="button"
                                                    class="w-full rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                    onclick={() => focusProtectedArea(area.areaId)}
                                                >
                                                    <div
                                                        class="flex items-start justify-between gap-3"
                                                    >
                                                        <div class="min-w-0">
                                                            <p class="truncate font-medium">
                                                                {area.name}
                                                            </p>
                                                            <p class="text-muted-foreground">
                                                                {getAreaTypeLabel(area.areaType)}
                                                            </p>
                                                        </div>
                                                        <span
                                                            class="shrink-0 text-muted-foreground"
                                                        >
                                                            {area.timesVisited}x
                                                        </span>
                                                    </div>
                                                    {#if area.dates.length > 0}
                                                        <p
                                                            class="mt-1 text-xs text-muted-foreground"
                                                        >
                                                            First: {formatDate(area.dates[0])}
                                                            {#if area.dates.length > 1}
                                                                {' · '}Last: {formatDate(
                                                                    area.dates[
                                                                        area.dates.length - 1
                                                                    ]
                                                                )}
                                                            {/if}
                                                        </p>
                                                    {/if}
                                                </button>
                                            </li>
                                        {/each}
                                    </ol>

                                    {#if $visitedProtectedAreas.length > 10 && !showAllProtectedAreas}
                                        <Button
                                            variant="outline"
                                            class="self-start"
                                            onclick={() => {
                                                showAllProtectedAreas = true;
                                            }}
                                        >
                                            Show more
                                        </Button>
                                    {/if}
                                {/if}
                            {/if}
                        </section>
                    {/if}

                    {#if showSection('visited')}
                        <section class="flex flex-col gap-3 rounded-md border p-3">
                            <div>
                                <h3 class="font-semibold">Visited regions</h3>
                                <p class="text-sm text-muted-foreground">
                                    Administrative regions intersected by your activities.
                                </p>
                            </div>

                            {#if $visitedRegionsLoading && $visitedRegions.length === 0}
                                <p class="text-sm text-muted-foreground">
                                    Loading visited regions...
                                </p>
                            {:else}
                                <div class="grid gap-3 sm:grid-cols-2">
                                    <div class="rounded-md bg-secondary p-3">
                                        <p
                                            class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                        >
                                            Total regions
                                        </p>
                                        <p class="mt-1 text-2xl font-semibold">
                                            {$visitedRegions.length}
                                        </p>
                                    </div>
                                </div>

                                {#if $visitedRegions.length === 0}
                                    <p class="text-sm text-muted-foreground">
                                        No region visits have been matched yet.
                                    </p>
                                {:else}
                                    <ol class="flex flex-col gap-2 text-sm">
                                        {#each $visitedRegions.slice(0, 12) as region (region.areaId)}
                                            <li>
                                                <div
                                                    class="w-full rounded-md border px-3 py-2 text-left"
                                                >
                                                    <div
                                                        class="flex items-start justify-between gap-3"
                                                    >
                                                        <div class="min-w-0">
                                                            <p class="truncate font-medium">
                                                                {region.name}
                                                            </p>
                                                        </div>
                                                        <span
                                                            class="shrink-0 text-muted-foreground"
                                                        >
                                                            {region.timesVisited}x
                                                        </span>
                                                    </div>
                                                    {#if region.dates.length > 0}
                                                        <p
                                                            class="mt-1 text-xs text-muted-foreground"
                                                        >
                                                            First: {formatDate(region.dates[0])}
                                                            {#if region.dates.length > 1}
                                                                {' · '}Last: {formatDate(
                                                                    region.dates[
                                                                        region.dates.length - 1
                                                                    ]
                                                                )}
                                                            {/if}
                                                        </p>
                                                    {/if}
                                                </div>
                                            </li>
                                        {/each}
                                    </ol>
                                {/if}
                            {/if}
                        </section>
                    {/if}

                    {#if showSection('trails')}
                        <section class="flex flex-col gap-3 rounded-md border p-3">
                            <div>
                                <h3 class="font-semibold">Visited paths</h3>
                                <p class="text-sm text-muted-foreground">
                                    Stored path segments your activities have intersected.
                                </p>
                            </div>

                            {#if $visitedPathsLoading && $visitedPaths.length === 0}
                                <p class="text-sm text-muted-foreground">
                                    Loading visited paths...
                                </p>
                            {:else}
                                <div class="grid gap-3 sm:grid-cols-2">
                                    <div class="rounded-md bg-secondary p-3">
                                        <p
                                            class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                        >
                                            Total paths
                                        </p>
                                        <p class="mt-1 text-2xl font-semibold">
                                            {$visitedPaths.length}
                                        </p>
                                    </div>
                                    <div class="rounded-md bg-secondary p-3">
                                        <p
                                            class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                        >
                                            Most visits
                                        </p>
                                        <p class="mt-1 text-2xl font-semibold">
                                            {topVisitedPaths.length > 0
                                                ? getPathVisitCount(topVisitedPaths[0])
                                                : 0}
                                        </p>
                                    </div>
                                </div>

                                {#if topVisitedPaths.length === 0}
                                    <p class="text-sm text-muted-foreground">
                                        No path visits have been matched yet.
                                    </p>
                                {:else}
                                    <ol class="flex flex-col gap-2 text-sm">
                                        {#each topVisitedPaths as path, index (path.osmId ?? index)}
                                            <li>
                                                <button
                                                    type="button"
                                                    class="w-full rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                    onclick={() => focusPath(path.osmId)}
                                                >
                                                    <div
                                                        class="flex items-start justify-between gap-3"
                                                    >
                                                        <div class="min-w-0">
                                                            <p class="truncate font-medium">
                                                                {getVisitedPathName(path)}
                                                            </p>
                                                            {#if getVisitedPathSummary(path)}
                                                                <p class="text-muted-foreground">
                                                                    {getVisitedPathSummary(path)}
                                                                </p>
                                                            {/if}
                                                        </div>
                                                        <span
                                                            class="shrink-0 text-muted-foreground"
                                                        >
                                                            {getPathVisitCount(path)}x
                                                        </span>
                                                    </div>
                                                    {#if getPathLastVisited(path)}
                                                        <p
                                                            class="mt-1 text-xs text-muted-foreground"
                                                        >
                                                            Last visited: {getPathLastVisited(path)}
                                                        </p>
                                                    {/if}
                                                </button>
                                            </li>
                                        {/each}
                                    </ol>
                                {/if}
                            {/if}
                        </section>
                    {/if}
                </div>
            {/if}

            <Dialog.Footer>
                <Button variant="outline" onclick={() => (open = false)}>Close</Button>
            </Dialog.Footer>
        </Dialog.Content>
    </Dialog.Portal>
</Dialog.Root>
