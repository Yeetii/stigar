<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import type { ExpressionSpecification, GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import {
        countryBoundariesData,
        regionBoundariesData,
        loadAdminBoundariesForBounds,
        loadAdminBoundariesForPoint,
        resetAdminBoundaries,
        visitedFillEnabled,
    } from './admin-boundaries';
    import { pointInFeature } from '$lib/components/map/geo';
    import { summitedPeaksData } from '$lib/components/map/peaks-layer/peaks-store';
    import { protectedAreasData } from '$lib/components/map/protected-areas/protected-areas';
    import {
        visitedProtectedAreas,
        visitedRegions,
        loadVisitedRegions,
    } from '$lib/components/map/protected-areas/protected-area-visits';
    import { activeSession } from '$lib/stores/session-store';
    import { pathsData } from '$lib/components/map/paths-overlay/paths-overlay';
    import { visitedPathIds } from '$lib/stores/visited-paths';
    import {
        COUNTRY_MIN_FETCH_ZOOM,
        REGION_MIN_FETCH_ZOOM,
    } from '$lib/components/map/zoom-constants';

    const COUNTRY_SOURCE_ID = 'admin-boundaries-countries';
    const REGION_SOURCE_ID = 'admin-boundaries-regions';
    const VISITED_COUNTRY_SOURCE_ID = 'admin-boundaries-visited-countries';
    const VISITED_REGION_SOURCE_ID = 'admin-boundaries-visited-regions';
    const REGION_LINE_LAYER_ID = 'admin-boundaries-regions-line';
    const VISITED_COUNTRY_FILL_LAYER_ID = 'admin-boundaries-visited-countries-fill';
    const VISITED_REGION_FILL_LAYER_ID = 'admin-boundaries-visited-regions-fill';

    // Regions: invisible when zoomed out, fade in between 4 → 6, then stay.
    const regionOpacityExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        0,
        6,
        0.85,
    ];

    const regionLineWidthExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        0.4,
        8,
        1.2,
        12,
        1.6,
    ];

    // Visited-country fill: visible at low zoom, fades out by zoom 5.
    const visitedFillOpacityExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        0.25,
        5,
        0,
    ];

    // Visited-region fill: fades in zoom 4→5, holds through 6, fades out by 7.
    const visitedRegionFillOpacityExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        0,
        5,
        0.25,
        6,
        0.25,
        7,
        0,
    ];

    // --- Incremental visited-country computation (debounced) ---

    const visitedCountryIds = new Set<string>();
    const visitedCountryFeatures: GeoJSON.Feature[] = [];
    // Items that already matched a country — never recheck
    const resolvedPeakIds = new Set<string | number | undefined>();
    const resolvedAreaIds = new Set<string>();
    const resolvedPathIds = new Set<string>();
    // Items checked against current country set but not matched — recheck when countries change
    const unresolvedPeakIds = new Set<string | number | undefined>();
    const unresolvedAreaIds = new Set<string>();
    const unresolvedPathIds = new Set<string>();
    let lastCountryCount = 0;
    let visitedCountryData: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: [],
    };
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let regionDebounceTimer: ReturnType<typeof setTimeout> | undefined;
    let sourceUpdateTimer: ReturnType<typeof setTimeout> | undefined;

    // --- Visited-region data (API-driven, matched by ID against region boundaries) ---

    let visitedRegionData: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: [],
    };
    const unresolvedRegionCountryIds = new Set<string>();
    const resolvedRegionCountryIds = new Set<string>();

    function findCountryForPoint(
        lng: number,
        lat: number,
        countries: GeoJSON.Feature[]
    ): GeoJSON.Feature | null {
        for (const country of countries) {
            if (visitedCountryIds.has(String(country.id))) continue;
            if (pointInFeature(lng, lat, country)) return country;
        }
        return null;
    }

    function markVisited(country: GeoJSON.Feature) {
        const cid = String(country.id);
        if (visitedCountryIds.has(cid)) return;
        visitedCountryIds.add(cid);
        visitedCountryFeatures.push(country);
    }

    function updateVisitedCountriesIncremental() {
        const countries = get(countryBoundariesData).features;
        if (countries.length === 0) return false;

        // When new countries arrive, previously-unresolved items need rechecking
        const countriesChanged = countries.length !== lastCountryCount;
        lastCountryCount = countries.length;
        if (countriesChanged) {
            unresolvedPeakIds.clear();
            unresolvedAreaIds.clear();
            unresolvedPathIds.clear();
            unresolvedRegionCountryIds.clear();
        }

        const peaks = get(summitedPeaksData).features;
        const visitedAreasList = get(visitedProtectedAreas);
        const visitedAreaIdSet = new Set(visitedAreasList.map((a) => a.areaId));
        const areas = get(protectedAreasData).features;
        const visitedPaths = get(visitedPathIds);
        const paths = get(pathsData).features;
        const regionsList = get(visitedRegions);

        let changed = false;

        // Use visited regions' countryId for quick country matching
        const regions = get(regionBoundariesData).features;
        for (const region of regionsList) {
            const countryId = region.countryId;
            if (!countryId) continue;
            if (resolvedRegionCountryIds.has(countryId)) continue;
            if (unresolvedRegionCountryIds.has(countryId)) continue;
            const country = countries.find((c) => String(c.id) === countryId);
            if (country) {
                resolvedRegionCountryIds.add(countryId);
                markVisited(country);
                changed = true;
            } else {
                unresolvedRegionCountryIds.add(countryId);
                // Trigger loading the country tile using the region's geometry
                const regionFeature = regions.find((f) => String(f.id) === region.areaId);
                const pt = regionFeature ? representativePoint(regionFeature.geometry) : null;
                if (pt) {
                    loadAdminBoundariesForPoint(2, pt[0], pt[1]);
                }
            }
        }

        for (const peak of peaks) {
            if (resolvedPeakIds.has(peak.id)) continue;
            if (unresolvedPeakIds.has(peak.id)) continue;
            if (peak.geometry.type !== 'Point') continue;
            const [lng, lat] = peak.geometry.coordinates;
            const country = findCountryForPoint(lng, lat, countries);
            if (country) {
                resolvedPeakIds.add(peak.id);
                markVisited(country);
                changed = true;
            } else {
                unresolvedPeakIds.add(peak.id);
            }
        }

        for (const area of areas) {
            const areaId = area.id != null ? String(area.id) : null;
            if (!areaId || !visitedAreaIdSet.has(areaId)) continue;
            if (resolvedAreaIds.has(areaId)) continue;
            if (unresolvedAreaIds.has(areaId)) continue;
            const geom = area.geometry;
            let rep: [number, number] | null = null;
            if (geom.type === 'Polygon' && geom.coordinates[0]?.[0]) {
                rep = [geom.coordinates[0][0][0], geom.coordinates[0][0][1]];
            } else if (geom.type === 'MultiPolygon' && geom.coordinates[0]?.[0]?.[0]) {
                rep = [geom.coordinates[0][0][0][0], geom.coordinates[0][0][0][1]];
            }
            if (!rep) continue;
            const country = findCountryForPoint(rep[0], rep[1], countries);
            if (country) {
                resolvedAreaIds.add(areaId);
                markVisited(country);
                changed = true;
            } else {
                unresolvedAreaIds.add(areaId);
            }
        }

        for (const path of paths) {
            const pathId = path.id != null ? String(path.id) : null;
            if (!pathId || !visitedPaths.has(pathId)) continue;
            if (resolvedPathIds.has(pathId)) continue;
            if (unresolvedPathIds.has(pathId)) continue;
            const centroid = lineStringCentroid(path.geometry);
            if (!centroid) continue;
            const country = findCountryForPoint(centroid[0], centroid[1], countries);
            if (country) {
                resolvedPathIds.add(pathId);
                markVisited(country);
                changed = true;
            } else {
                unresolvedPathIds.add(pathId);
            }
        }

        return changed;
    }

    function representativePoint(geom: GeoJSON.Geometry): [number, number] | null {
        if (geom.type === 'Polygon' && geom.coordinates[0]?.[0]) {
            return [geom.coordinates[0][0][0], geom.coordinates[0][0][1]];
        }
        if (geom.type === 'MultiPolygon' && geom.coordinates[0]?.[0]?.[0]) {
            return [geom.coordinates[0][0][0][0], geom.coordinates[0][0][0][1]];
        }
        return null;
    }

    function lineStringCentroid(geom: GeoJSON.Geometry): [number, number] | null {
        let coords: number[][];
        if (geom.type === 'LineString') {
            coords = geom.coordinates;
        } else if (geom.type === 'MultiLineString') {
            coords = geom.coordinates.flat();
        } else {
            return null;
        }
        if (coords.length === 0) return null;
        let sumLng = 0,
            sumLat = 0;
        for (const [lng, lat] of coords) {
            sumLng += lng;
            sumLat += lat;
        }
        return [sumLng / coords.length, sumLat / coords.length];
    }

    function flushVisitedRegions() {
        const regions = get(regionBoundariesData).features;
        const visitedRegionIds = new Set(get(visitedRegions).map((r) => r.areaId));
        const matched = regions.filter((f) => f.id != null && visitedRegionIds.has(String(f.id)));
        visitedRegionData = { type: 'FeatureCollection', features: matched };
        const mapInstance = get(map);
        if (!mapInstance) return;
        ensureLayers();
        const source = mapInstance.getSource(VISITED_REGION_SOURCE_ID) as GeoJSONSource | undefined;
        if (source) {
            source.setData(visitedRegionData);
        }
    }

    function flushVisitedCountries() {
        const changed = updateVisitedCountriesIncremental();
        if (!changed) return;
        visitedCountryData = { type: 'FeatureCollection', features: [...visitedCountryFeatures] };
        const mapInstance = get(map);
        if (!mapInstance) return;
        ensureLayers();
        const source = mapInstance.getSource(VISITED_COUNTRY_SOURCE_ID) as
            | GeoJSONSource
            | undefined;
        if (source) {
            source.setData(visitedCountryData);
        }
    }

    function scheduleVisitedCountryUpdate() {
        if (debounceTimer != null) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(flushVisitedCountries, 300);
    }

    function scheduleVisitedRegionUpdate() {
        if (regionDebounceTimer != null) clearTimeout(regionDebounceTimer);
        regionDebounceTimer = setTimeout(flushVisitedRegions, 300);
    }

    function scheduleSourceUpdate() {
        if (sourceUpdateTimer != null) clearTimeout(sourceUpdateTimer);
        sourceUpdateTimer = setTimeout(flushSourceData, 200);
    }

    function flushSourceData() {
        const mapInstance = get(map);
        if (!mapInstance) return;
        const countrySource = mapInstance.getSource(COUNTRY_SOURCE_ID) as GeoJSONSource | undefined;
        if (countrySource) countrySource.setData(get(countryBoundariesData));
        const regionSource = mapInstance.getSource(REGION_SOURCE_ID) as GeoJSONSource | undefined;
        if (regionSource) regionSource.setData(get(regionBoundariesData));
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) return;

        if (!mapInstance.getSource(COUNTRY_SOURCE_ID)) {
            mapInstance.addSource(COUNTRY_SOURCE_ID, {
                type: 'geojson',
                data: $countryBoundariesData,
            });
        }

        if (!mapInstance.getSource(REGION_SOURCE_ID)) {
            mapInstance.addSource(REGION_SOURCE_ID, {
                type: 'geojson',
                data: $regionBoundariesData,
            });
        }

        if (!mapInstance.getSource(VISITED_COUNTRY_SOURCE_ID)) {
            mapInstance.addSource(VISITED_COUNTRY_SOURCE_ID, {
                type: 'geojson',
                data: visitedCountryData,
            });
        }

        if (!mapInstance.getSource(VISITED_REGION_SOURCE_ID)) {
            mapInstance.addSource(VISITED_REGION_SOURCE_ID, {
                type: 'geojson',
                data: visitedRegionData,
            });
        }

        if (!mapInstance.getLayer(VISITED_COUNTRY_FILL_LAYER_ID)) {
            mapInstance.addLayer(
                {
                    id: VISITED_COUNTRY_FILL_LAYER_ID,
                    type: 'fill',
                    source: VISITED_COUNTRY_SOURCE_ID,
                    paint: {
                        'fill-color': '#22c55e',
                        'fill-opacity': visitedFillOpacityExpression,
                    },
                },
                ANCHOR_LAYER_KEY.overlays
            );
        }

        if (!mapInstance.getLayer(VISITED_REGION_FILL_LAYER_ID)) {
            mapInstance.addLayer(
                {
                    id: VISITED_REGION_FILL_LAYER_ID,
                    type: 'fill',
                    source: VISITED_REGION_SOURCE_ID,
                    paint: {
                        'fill-color': '#22c55e',
                        'fill-opacity': visitedRegionFillOpacityExpression,
                    },
                },
                ANCHOR_LAYER_KEY.overlays
            );
        }

        if (!mapInstance.getLayer(REGION_LINE_LAYER_ID)) {
            mapInstance.addLayer(
                {
                    id: REGION_LINE_LAYER_ID,
                    type: 'line',
                    source: REGION_SOURCE_ID,
                    paint: {
                        'line-color': '#78716c',
                        'line-width': regionLineWidthExpression,
                        'line-opacity': regionOpacityExpression,
                        'line-dasharray': [2, 2],
                    },
                },
                ANCHOR_LAYER_KEY.overlays
            );
        }
    }

    function loadForCurrentViewport() {
        const mapInstance = $map;
        if (!mapInstance) return;

        const zoom = mapInstance.getZoom();
        const bounds = mapInstance.getBounds().toArray();
        const tileBounds: [[number, number], [number, number]] = [bounds[0], bounds[1]];

        if (zoom >= COUNTRY_MIN_FETCH_ZOOM) {
            loadAdminBoundariesForBounds(2, tileBounds);
        }
        if (zoom >= REGION_MIN_FETCH_ZOOM) {
            loadAdminBoundariesForBounds(4, tileBounds);
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            mapInstance.on('style.load', ensureLayers);
            mapInstance.on('moveend', loadForCurrentViewport);
            ensureLayers();
            loadForCurrentViewport();
        }
    });

    $effect(() => {
        if ($activeSession) {
            void loadVisitedRegions();
        }
    });

    $effect(() => {
        $countryBoundariesData;
        $regionBoundariesData;
        ensureLayers();
        scheduleSourceUpdate();
    });

    $effect(() => {
        $countryBoundariesData;
        $summitedPeaksData;
        $protectedAreasData;
        $visitedProtectedAreas;
        $pathsData;
        $visitedPathIds;
        $visitedRegions;
        scheduleVisitedCountryUpdate();
    });

    $effect(() => {
        $regionBoundariesData;
        $visitedRegions;
        scheduleVisitedRegionUpdate();
    });

    $effect(() => {
        const mapInst = $map;
        if (!mapInst) return;
        const vis = $visitedFillEnabled ? 'visible' : 'none';
        if (mapInst.getLayer(VISITED_COUNTRY_FILL_LAYER_ID)) {
            mapInst.setLayoutProperty(VISITED_COUNTRY_FILL_LAYER_ID, 'visibility', vis);
        }
        if (mapInst.getLayer(VISITED_REGION_FILL_LAYER_ID)) {
            mapInst.setLayoutProperty(VISITED_REGION_FILL_LAYER_ID, 'visibility', vis);
        }
    });

    onDestroy(() => {
        if (debounceTimer != null) clearTimeout(debounceTimer);
        if (regionDebounceTimer != null) clearTimeout(regionDebounceTimer);
        if (sourceUpdateTimer != null) clearTimeout(sourceUpdateTimer);
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
            mapInstance.off('moveend', loadForCurrentViewport);
            [
                VISITED_COUNTRY_FILL_LAYER_ID,
                VISITED_REGION_FILL_LAYER_ID,
                REGION_LINE_LAYER_ID,
            ].forEach((id) => {
                if (mapInstance.getLayer(id)) mapInstance.removeLayer(id);
            });
            [
                COUNTRY_SOURCE_ID,
                REGION_SOURCE_ID,
                VISITED_COUNTRY_SOURCE_ID,
                VISITED_REGION_SOURCE_ID,
            ].forEach((id) => {
                if (mapInstance.getSource(id)) mapInstance.removeSource(id);
            });
        }
        unsubscribe();
        resetAdminBoundaries();
    });
</script>
