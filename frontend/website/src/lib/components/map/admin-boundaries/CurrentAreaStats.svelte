<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import { map } from '$lib/components/map/map';
    import { countryBoundariesData, regionBoundariesData } from './admin-boundaries';
    import { pointInFeature } from '$lib/components/map/geo';
    import { summitedPeaksData } from '$lib/components/map/peaks-layer/peaks-store';
    import { protectedAreasData } from '$lib/components/map/protected-areas/protected-areas';
    import { visitedProtectedAreas } from '$lib/stores/visited-areas';
    import {
        buildProtectedAreaVisitCandidate,
        protectedAreaVisitMatches,
    } from '$lib/components/map/protected-areas/protected-area-poi-details';
    import { zoomToCoordinates } from '$lib/components/map/map-focus';
    import { WORLD_MAX_ZOOM, REGION_SWITCH_ZOOM } from '$lib/components/map/zoom-constants';

    let zoom = $state(0);
    let mapCenter = $state<{ lng: number; lat: number } | null>(null);
    let mapInstance: maplibregl.Map | null = null;

    function onZoomOrMove() {
        if (!mapInstance) return;
        zoom = mapInstance.getZoom();
        const center = mapInstance.getCenter();
        mapCenter = { lng: center.lng, lat: center.lat };
    }

    const unsubscribe = map.subscribe((m) => {
        if (mapInstance && mapInstance !== m) {
            mapInstance.off('moveend', onZoomOrMove);
        }
        mapInstance = m;
        if (m) {
            m.on('moveend', onZoomOrMove);
            onZoomOrMove();
        }
    });

    onDestroy(() => {
        if (mapInstance) {
            mapInstance.off('moveend', onZoomOrMove);
        }
        unsubscribe();
    });

    const showWorld = $derived(zoom <= WORLD_MAX_ZOOM);
    const showRegion = $derived(zoom >= REGION_SWITCH_ZOOM);
    const sourceData = $derived(showRegion ? $regionBoundariesData : $countryBoundariesData);

    const containingFeature = $derived.by(() => {
        if (showWorld || !mapCenter) return null;
        for (const feature of sourceData.features) {
            if (pointInFeature(mapCenter.lng, mapCenter.lat, feature)) return feature;
        }
        return null;
    });

    const showWorldStats = $derived(showWorld);
    const isCountryLevel = $derived(!showWorld && !showRegion && containingFeature != null);
    const hasTarget = $derived(showWorld || containingFeature != null);

    const name = $derived(
        showWorldStats
            ? 'World'
            : ((containingFeature?.properties as Record<string, unknown> | undefined)?.name as
                  | string
                  | undefined)
    );

    type ProtectedAreaTypeStats = { total: number; visited: number };
    const PROTECTED_AREA_TYPES = [
        { key: 'national_park', label: 'National parks' },
        { key: 'nature_reserve', label: 'Nature reserves' },
        { key: 'protected_area', label: 'Protected areas' },
    ] as const;

    const protectedAreaStats = $derived.by(() => {
        const byType: Record<string, ProtectedAreaTypeStats> = {};
        for (const { key } of PROTECTED_AREA_TYPES) byType[key] = { total: 0, visited: 0 };
        const totals = { total: 0, visited: 0 };

        if (!showWorldStats && !containingFeature) return { byType, totals };

        for (const feature of $protectedAreasData.features) {
            if (!showWorldStats) {
                const rep = representativePoint(feature);
                if (!rep) continue;
                if (!pointInFeature(rep[0], rep[1], containingFeature!)) continue;
            }

            const props = (feature.properties ?? {}) as Record<string, unknown>;
            const areaType =
                typeof props.areaType === 'string' ? (props.areaType as string) : 'protected_area';
            const bucket = byType[areaType] ?? byType.protected_area;

            const candidate = buildProtectedAreaVisitCandidate({
                areaId: feature.id != null ? String(feature.id) : undefined,
            });
            const visited = $visitedProtectedAreas.some((area) =>
                protectedAreaVisitMatches(area, candidate)
            );

            bucket.total++;
            totals.total++;
            if (visited) {
                bucket.visited++;
                totals.visited++;
            }
        }

        return { byType, totals };
    });

    function representativePoint(feature: GeoJSON.Feature): [number, number] | null {
        const geom = feature.geometry;
        if (geom.type === 'Polygon' && geom.coordinates[0]?.[0]) {
            const [lng, lat] = geom.coordinates[0][0];
            return [lng, lat];
        }
        if (geom.type === 'MultiPolygon' && geom.coordinates[0]?.[0]?.[0]) {
            const [lng, lat] = geom.coordinates[0][0][0];
            return [lng, lat];
        }
        return null;
    }

    const summitedPeaksInArea = $derived.by(() => {
        if (!showWorldStats && !containingFeature) return 0;
        let count = 0;
        for (const peak of $summitedPeaksData.features) {
            if (peak.geometry.type !== 'Point') continue;
            if (!showWorldStats) {
                const [lng, lat] = peak.geometry.coordinates;
                if (!pointInFeature(lng, lat, containingFeature!)) continue;
            }
            count++;
        }
        return count;
    });

    function fmt(n: number): string {
        if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
        if (n >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
        if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
        return String(n);
    }

    type TallestPeak = { id: string; name: string; elevation: number; lat: number; lng: number };

    function parseSingleAreaMetrics(props: Record<string, unknown>) {
        const totalPeaks =
            typeof props.totalPeaksWithin === 'number' ? props.totalPeaksWithin : null;
        const tallestRaw = props.tallestPeakWithin as Record<string, unknown> | null | undefined;
        const tallest: TallestPeak | null =
            tallestRaw &&
            typeof tallestRaw === 'object' &&
            typeof tallestRaw.name === 'string' &&
            typeof tallestRaw.elevation === 'number'
                ? {
                      id: String(tallestRaw.id ?? ''),
                      name: tallestRaw.name as string,
                      elevation: tallestRaw.elevation as number,
                      lat: Number(tallestRaw.lat),
                      lng: Number(tallestRaw.lng),
                  }
                : null;
        const paCounts = props.protectedAreaCounts as Record<string, number> | null | undefined;
        const totalProtectedAreas =
            paCounts && typeof paCounts === 'object'
                ? (paCounts.nationalParks ?? 0) +
                  (paCounts.natureReserves ?? 0) +
                  (paCounts.protectedAreas ?? 0)
                : null;
        return { totalPeaks, tallest, totalProtectedAreas, protectedAreaCounts: paCounts ?? null };
    }

    const areaMetrics = $derived.by(() => {
        if (!showWorldStats) {
            // If at country level, aggregate stats from all regions in that country
            if (isCountryLevel) {
                const countryCode = (
                    containingFeature?.properties as Record<string, unknown> | undefined
                )?.countryCode as string | undefined;
                if (!countryCode) {
                    return parseSingleAreaMetrics(
                        (containingFeature?.properties ?? {}) as Record<string, unknown>
                    );
                }

                let totalPeaks = 0;
                let hasPeaks = false;
                let tallest: TallestPeak | null = null;
                let nationalParks = 0;
                let natureReserves = 0;
                let protectedAreas = 0;
                let hasPaCounts = false;

                for (const feature of $regionBoundariesData.features) {
                    const props = (feature.properties ?? {}) as Record<string, unknown>;
                    if (props.isPointer) continue;
                    if (props.countryCode !== countryCode) continue;

                    if (typeof props.totalPeaksWithin === 'number') {
                        totalPeaks += props.totalPeaksWithin;
                        hasPeaks = true;
                    }
                    const tallestRaw = props.tallestPeakWithin as
                        | Record<string, unknown>
                        | null
                        | undefined;
                    if (
                        tallestRaw &&
                        typeof tallestRaw === 'object' &&
                        typeof tallestRaw.name === 'string' &&
                        typeof tallestRaw.elevation === 'number' &&
                        (tallest === null || (tallestRaw.elevation as number) > tallest.elevation)
                    ) {
                        tallest = {
                            id: String(tallestRaw.id ?? ''),
                            name: tallestRaw.name as string,
                            elevation: tallestRaw.elevation as number,
                            lat: Number(tallestRaw.lat),
                            lng: Number(tallestRaw.lng),
                        };
                    }
                    const paCounts = props.protectedAreaCounts as
                        | Record<string, number>
                        | null
                        | undefined;
                    if (paCounts && typeof paCounts === 'object') {
                        nationalParks += paCounts.nationalParks ?? 0;
                        natureReserves += paCounts.natureReserves ?? 0;
                        protectedAreas += paCounts.protectedAreas ?? 0;
                        hasPaCounts = true;
                    }
                }

                const protectedAreaCounts = hasPaCounts
                    ? { nationalParks, natureReserves, protectedAreas }
                    : null;
                const totalProtectedAreas = hasPaCounts
                    ? nationalParks + natureReserves + protectedAreas
                    : null;

                return {
                    totalPeaks: hasPeaks ? totalPeaks : null,
                    tallest,
                    totalProtectedAreas,
                    protectedAreaCounts,
                };
            }

            // For regions or other non-world cases, use containing feature's own data
            return parseSingleAreaMetrics(
                (containingFeature?.properties ?? {}) as Record<string, unknown>
            );
        }

        // Sum metadata across all country features for world stats
        let totalPeaks = 0;
        let hasPeaks = false;
        let tallest: TallestPeak | null = null;
        let nationalParks = 0;
        let natureReserves = 0;
        let protectedAreas = 0;
        let hasPaCounts = false;

        for (const feature of $countryBoundariesData.features) {
            const props = (feature.properties ?? {}) as Record<string, unknown>;
            if (props.isPointer) continue;
            if (typeof props.totalPeaksWithin === 'number') {
                totalPeaks += props.totalPeaksWithin;
                hasPeaks = true;
            }
            const tallestRaw = props.tallestPeakWithin as
                | Record<string, unknown>
                | null
                | undefined;
            if (
                tallestRaw &&
                typeof tallestRaw === 'object' &&
                typeof tallestRaw.name === 'string' &&
                typeof tallestRaw.elevation === 'number' &&
                (tallest === null || (tallestRaw.elevation as number) > tallest.elevation)
            ) {
                tallest = {
                    id: String(tallestRaw.id ?? ''),
                    name: tallestRaw.name as string,
                    elevation: tallestRaw.elevation as number,
                    lat: Number(tallestRaw.lat),
                    lng: Number(tallestRaw.lng),
                };
            }
            const paCounts = props.protectedAreaCounts as Record<string, number> | null | undefined;
            if (paCounts && typeof paCounts === 'object') {
                nationalParks += paCounts.nationalParks ?? 0;
                natureReserves += paCounts.natureReserves ?? 0;
                protectedAreas += paCounts.protectedAreas ?? 0;
                hasPaCounts = true;
            }
        }

        const protectedAreaCounts = hasPaCounts
            ? { nationalParks, natureReserves, protectedAreas }
            : null;
        const totalProtectedAreas = hasPaCounts
            ? nationalParks + natureReserves + protectedAreas
            : null;

        return {
            totalPeaks: hasPeaks ? totalPeaks : null,
            tallest,
            totalProtectedAreas,
            protectedAreaCounts,
        };
    });

    const tallestPeakSummited = $derived.by(() => {
        const peakId = areaMetrics.tallest?.id.split(':')[1];
        if (!peakId) return false;
        const match = $summitedPeaksData.features.find(
            (f) => f.id != null && String(f.id) === peakId
        );
        return match != null;
    });

    function zoomToTallestPeak() {
        const peak = areaMetrics.tallest;
        if (!peak) return;
        const mapInstance = get(map);
        if (!mapInstance) return;
        zoomToCoordinates(mapInstance, [[peak.lng, peak.lat]]);
    }
</script>

{#if hasTarget}
    <div
        class="hidden sm:block pointer-events-auto absolute top-2 left-2 z-40 rounded-md bg-background/90 text-foreground shadow-md backdrop-blur-sm px-3 py-2 text-xs min-w-40 max-w-64"
    >
        <div class="text-[10px] uppercase tracking-wider text-muted-foreground">
            {showWorldStats ? 'World' : showRegion ? 'Region' : 'Country'}
        </div>
        <div class="font-semibold truncate">{name ?? '—'}</div>
        {#if name}
            <div class="mt-1 flex justify-between gap-2 font-mono">
                <span class="text-muted-foreground">Peaks</span>
                <span>
                    {fmt(summitedPeaksInArea)}{#if areaMetrics.totalPeaks != null}/{fmt(
                            areaMetrics.totalPeaks
                        )}{/if}
                </span>
            </div>
            {#if areaMetrics.tallest}
                <button
                    type="button"
                    class="mt-0.5 flex w-full items-center justify-between gap-2 rounded font-mono text-left transition-colors hover:bg-accent/40"
                    onclick={zoomToTallestPeak}
                >
                    <span class="text-muted-foreground">Tallest</span>
                    <span class="shrink-0 inline-flex items-center gap-1">
                        {#if tallestPeakSummited}<span class="text-[10px] leading-none">🚩</span
                            >{/if}{fmt(areaMetrics.tallest.elevation)}&nbsp;m
                    </span>
                </button>
            {/if}
            <div class="mt-1 flex justify-between gap-2 font-mono">
                <span class="text-muted-foreground">Protected areas</span>
                <span>
                    {fmt(
                        protectedAreaStats.totals.visited
                    )}{#if areaMetrics.totalProtectedAreas != null}/{fmt(
                            areaMetrics.totalProtectedAreas
                        )}{/if}
                </span>
            </div>
            <div class="mt-2 space-y-1 border-t border-border/60 pt-2">
                {#each PROTECTED_AREA_TYPES as areaType (areaType.key)}
                    {@const countKey =
                        areaType.key === 'national_park'
                            ? 'nationalParks'
                            : areaType.key === 'nature_reserve'
                              ? 'natureReserves'
                              : 'protectedAreas'}
                    {@const metaTotal = areaMetrics.protectedAreaCounts
                        ? (areaMetrics.protectedAreaCounts[countKey] ?? null)
                        : null}
                    <div class="flex justify-between gap-2">
                        <span class="text-muted-foreground">{areaType.label}</span>
                        <span class="font-mono">
                            {fmt(
                                protectedAreaStats.byType[areaType.key].visited
                            )}{#if metaTotal != null}/{fmt(metaTotal)}{/if}
                        </span>
                    </div>
                {/each}
            </div>
        {/if}
    </div>
{/if}
