<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import { map } from '$lib/components/map/map';
    import { countryBoundariesData, regionBoundariesData } from './admin-boundaries';
    import { pointInFeature } from '$lib/components/map/geo';
    import { summitedPeaksData } from '$lib/components/map/peaks-layer/peaks-store';
    import { protectedAreasData } from '$lib/components/map/protected-areas/protected-areas';
    import { visitedProtectedAreas } from '$lib/components/map/protected-areas/protected-area-visits';
    import {
        buildProtectedAreaVisitCandidate,
        protectedAreaVisitMatches,
    } from '$lib/components/map/protected-areas/protected-area-poi-details';
    import { zoomToCoordinates } from '$lib/components/map/map-focus';
    import { WORLD_MAX_ZOOM, REGION_SWITCH_ZOOM } from '$lib/components/map/zoom-constants';

    let zoom = $state(0);
    let center = $state<{ lng: number; lat: number } | null>(null);
    let mapInstance: maplibregl.Map | null = null;
    let moveEndTimer: ReturnType<typeof setTimeout> | undefined;

    function updateFromMap() {
        if (!mapInstance) return;
        zoom = mapInstance.getZoom();
        if (moveEndTimer != null) clearTimeout(moveEndTimer);
        moveEndTimer = setTimeout(() => {
            if (!mapInstance) return;
            const c = mapInstance.getCenter();
            center = { lng: c.lng, lat: c.lat };
        }, 150);
    }

    const unsubscribe = map.subscribe((m) => {
        if (mapInstance && mapInstance !== m) {
            mapInstance.off('move', updateFromMap);
        }
        mapInstance = m;
        if (m) {
            m.on('move', updateFromMap);
            updateFromMap();
        }
    });

    onDestroy(() => {
        if (moveEndTimer != null) clearTimeout(moveEndTimer);
        if (mapInstance) mapInstance.off('move', updateFromMap);
        unsubscribe();
    });

    const showWorld = $derived(zoom <= WORLD_MAX_ZOOM);
    const showRegion = $derived(zoom >= REGION_SWITCH_ZOOM);
    const sourceData = $derived(showRegion ? $regionBoundariesData : $countryBoundariesData);

    const containingFeature = $derived.by(() => {
        if (showWorld || !center) return null;
        for (const feature of sourceData.features) {
            if (pointInFeature(center.lng, center.lat, feature)) return feature;
        }
        return null;
    });

    const name = $derived(
        showWorld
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

        if (!showWorld && !containingFeature) return { byType, totals };

        for (const feature of $protectedAreasData.features) {
            if (!showWorld) {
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
        if (!showWorld && !containingFeature) return 0;
        let count = 0;
        for (const peak of $summitedPeaksData.features) {
            if (peak.geometry.type !== 'Point') continue;
            if (!showWorld) {
                const [lng, lat] = peak.geometry.coordinates;
                if (!pointInFeature(lng, lat, containingFeature!)) continue;
            }
            count++;
        }
        return count;
    });

    type TallestPeak = { id: string; name: string; elevation: number; lat: number; lng: number };

    const areaMetrics = $derived.by(() => {
        const props = (containingFeature?.properties ?? {}) as Record<string, unknown>;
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
    });

    function zoomToTallestPeak() {
        const peak = areaMetrics.tallest;
        if (!peak) return;
        const mapInstance = get(map);
        if (!mapInstance) return;
        zoomToCoordinates(mapInstance, [[peak.lng, peak.lat]]);
    }
</script>

<div
    class="pointer-events-auto absolute top-2 left-2 z-40 rounded-md bg-background/90 text-foreground shadow-md backdrop-blur-sm px-3 py-2 text-xs min-w-40 max-w-64"
>
    <div class="text-[10px] uppercase tracking-wider text-muted-foreground">
        {showWorld ? 'World' : showRegion ? 'Region' : 'Country'}
    </div>
    <div class="font-semibold truncate">{name ?? '—'}</div>
    {#if name}
        <div class="mt-1 flex justify-between gap-2 font-mono">
            <span class="text-muted-foreground">Peaks</span>
            <span>
                {summitedPeaksInArea}{#if !showWorld && areaMetrics.totalPeaks != null}/{areaMetrics.totalPeaks}{/if}
            </span>
        </div>
        {#if !showWorld && areaMetrics.tallest}
            <button
                type="button"
                class="mt-0.5 flex w-full items-baseline justify-between gap-2 rounded px-1 -mx-1 font-mono text-left transition-colors hover:bg-accent/40"
                onclick={zoomToTallestPeak}
            >
                <span class="text-muted-foreground truncate">Tallest</span>
                <span class="shrink-0 truncate max-w-[60%] text-right">
                    {areaMetrics.tallest.name} ({areaMetrics.tallest.elevation}&nbsp;m)
                </span>
            </button>
        {/if}
        <div class="mt-1 flex justify-between gap-2 font-mono">
            <span class="text-muted-foreground">Protected areas</span>
            <span>
                {protectedAreaStats.totals
                    .visited}{#if !showWorld && areaMetrics.totalProtectedAreas != null}/{areaMetrics.totalProtectedAreas}{/if}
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
                {@const metaTotal =
                    !showWorld && areaMetrics.protectedAreaCounts
                        ? (areaMetrics.protectedAreaCounts[countKey] ?? null)
                        : null}
                <div class="flex justify-between gap-2">
                    <span class="text-muted-foreground">{areaType.label}</span>
                    <span class="font-mono">
                        {protectedAreaStats.byType[areaType.key]
                            .visited}{#if metaTotal != null}/{metaTotal}{/if}
                    </span>
                </div>
            {/each}
        </div>
    {/if}
</div>
