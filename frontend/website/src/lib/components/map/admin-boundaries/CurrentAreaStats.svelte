<script lang="ts">
    import { onDestroy } from 'svelte';
    import { map } from '$lib/components/map/map';
    import { countryBoundariesData, regionBoundariesData } from './admin-boundaries';
    import { summitedPeaksData } from '$lib/components/map/peaks-layer/peaks-store';
    import { protectedAreasData } from '$lib/components/map/protected-areas/protected-areas';
    import { visitedProtectedAreas } from '$lib/components/map/protected-areas/protected-area-visits';
    import {
        buildProtectedAreaVisitCandidate,
        protectedAreaVisitMatches,
    } from '$lib/components/map/protected-areas/protected-area-poi-details';

    const SWITCH_ZOOM = 6;

    let zoom = $state(0);
    let center = $state<{ lng: number; lat: number } | null>(null);
    let mapInstance: maplibregl.Map | null = null;

    function updateFromMap() {
        if (!mapInstance) return;
        zoom = mapInstance.getZoom();
        const c = mapInstance.getCenter();
        center = { lng: c.lng, lat: c.lat };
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
        if (mapInstance) mapInstance.off('move', updateFromMap);
        unsubscribe();
    });

    const showRegion = $derived(zoom >= SWITCH_ZOOM);
    const sourceData = $derived(showRegion ? $regionBoundariesData : $countryBoundariesData);

    const containingFeature = $derived.by(() => {
        if (!center) return null;
        for (const feature of sourceData.features) {
            if (pointInFeature(center.lng, center.lat, feature)) return feature;
        }
        return null;
    });

    const name = $derived(
        (containingFeature?.properties as Record<string, unknown> | undefined)?.name as
            | string
            | undefined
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

        if (!containingFeature) return { byType, totals };

        for (const feature of $protectedAreasData.features) {
            const rep = representativePoint(feature);
            if (!rep) continue;
            if (!pointInFeature(rep[0], rep[1], containingFeature)) continue;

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
        if (!containingFeature) return 0;
        let count = 0;
        for (const peak of $summitedPeaksData.features) {
            if (peak.geometry.type !== 'Point') continue;
            const [lng, lat] = peak.geometry.coordinates;
            if (pointInFeature(lng, lat, containingFeature)) count++;
        }
        return count;
    });

    function pointInFeature(lng: number, lat: number, feature: GeoJSON.Feature): boolean {
        const geom = feature.geometry;
        if (geom.type === 'Polygon') {
            return pointInPolygon(lng, lat, geom.coordinates);
        }
        if (geom.type === 'MultiPolygon') {
            for (const polygon of geom.coordinates) {
                if (pointInPolygon(lng, lat, polygon)) return true;
            }
        }
        return false;
    }

    function pointInPolygon(lng: number, lat: number, rings: number[][][]): boolean {
        if (rings.length === 0) return false;
        if (!pointInRing(lng, lat, rings[0])) return false;
        for (let i = 1; i < rings.length; i++) {
            if (pointInRing(lng, lat, rings[i])) return false;
        }
        return true;
    }

    function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [xi, yi] = ring[i];
            const [xj, yj] = ring[j];
            const intersect =
                yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
            if (intersect) inside = !inside;
        }
        return inside;
    }
</script>

<div
    class="pointer-events-auto absolute top-2 left-2 z-40 rounded-md bg-background/90 text-foreground shadow-md backdrop-blur-sm px-3 py-2 text-xs min-w-40 max-w-64"
>
    <div class="text-[10px] uppercase tracking-wider text-muted-foreground">
        {showRegion ? 'Region' : 'Country'}
    </div>
    <div class="font-semibold truncate">{name ?? '—'}</div>
    {#if name}
        <div class="mt-1 flex justify-between gap-2 font-mono">
            <span class="text-muted-foreground">Summited</span>
            <span>{summitedPeaksInArea}</span>
        </div>
        <div class="mt-1 flex justify-between gap-2 font-mono">
            <span class="text-muted-foreground">Protected Areas</span>
            <span>{protectedAreaStats.totals.visited}/{protectedAreaStats.totals.total}</span>
        </div>
        <div class="mt-2 space-y-1 border-t border-border/60 pt-2">
            {#each PROTECTED_AREA_TYPES as areaType (areaType.key)}
                <div class="flex justify-between gap-2">
                    <span class="text-muted-foreground">{areaType.label}</span>
                    <span class="font-mono">
                        {protectedAreaStats.byType[areaType.key].visited}/{protectedAreaStats
                            .byType[areaType.key].total}
                    </span>
                </div>
            {/each}
        </div>
    {/if}
</div>
