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
        resetAdminBoundaries,
        pointInFeature,
    } from './admin-boundaries';
    import { summitedPeaksData } from '$lib/components/map/peaks-layer/peaks-store';
    import { protectedAreasData } from '$lib/components/map/protected-areas/protected-areas';
    import { visitedProtectedAreas } from '$lib/components/map/protected-areas/protected-area-visits';

    const COUNTRY_SOURCE_ID = 'admin-boundaries-countries';
    const REGION_SOURCE_ID = 'admin-boundaries-regions';
    const VISITED_COUNTRY_SOURCE_ID = 'admin-boundaries-visited-countries';
    const COUNTRY_LINE_LAYER_ID = 'admin-boundaries-countries-line';
    const REGION_LINE_LAYER_ID = 'admin-boundaries-regions-line';
    const VISITED_COUNTRY_FILL_LAYER_ID = 'admin-boundaries-visited-countries-fill';

    const COUNTRY_MIN_FETCH_ZOOM = 0;
    const REGION_MIN_FETCH_ZOOM = 6;

    // Countries: invisible at zoom ≤ 4, fade in from 4 → 5, fade out from 5 → 7.
    const countryOpacityExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        0,
        5,
        0.9,
        7,
        0,
    ];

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

    const countryLineWidthExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        0,
        0.6,
        5,
        1.4,
        8,
        2,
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

    // --- Incremental visited-country computation (debounced) ---

    const visitedCountryIds = new Set<string>();
    const visitedCountryFeatures: GeoJSON.Feature[] = [];
    const checkedPeakIds = new Set<string | number | undefined>();
    const checkedAreaIds = new Set<string>();
    let visitedCountryData: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: [],
    };
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;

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

        const peaks = get(summitedPeaksData).features;
        const visitedAreasList = get(visitedProtectedAreas);
        const visitedAreaIdSet = new Set(visitedAreasList.map((a) => a.areaId));
        const areas = get(protectedAreasData).features;

        let changed = false;

        // Only check peaks we haven't checked yet
        for (const peak of peaks) {
            if (checkedPeakIds.has(peak.id)) continue;
            checkedPeakIds.add(peak.id);
            if (peak.geometry.type !== 'Point') continue;
            const [lng, lat] = peak.geometry.coordinates;
            const country = findCountryForPoint(lng, lat, countries);
            if (country) {
                markVisited(country);
                changed = true;
            }
        }

        // Only check visited protected areas we haven't checked yet
        for (const area of areas) {
            const areaId = area.id != null ? String(area.id) : null;
            if (!areaId || !visitedAreaIdSet.has(areaId)) continue;
            if (checkedAreaIds.has(areaId)) continue;
            checkedAreaIds.add(areaId);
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
                markVisited(country);
                changed = true;
            }
        }

        return changed;
    }

    function flushVisitedCountries() {
        const changed = updateVisitedCountriesIncremental();
        if (!changed) return;
        visitedCountryData = { type: 'FeatureCollection', features: [...visitedCountryFeatures] };
        const mapInstance = get(map);
        if (!mapInstance) return;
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

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) return;

        const countrySource = mapInstance.getSource(COUNTRY_SOURCE_ID) as GeoJSONSource | undefined;
        if (countrySource) {
            countrySource.setData($countryBoundariesData);
        } else {
            mapInstance.addSource(COUNTRY_SOURCE_ID, {
                type: 'geojson',
                data: $countryBoundariesData,
            });
        }

        const regionSource = mapInstance.getSource(REGION_SOURCE_ID) as GeoJSONSource | undefined;
        if (regionSource) {
            regionSource.setData($regionBoundariesData);
        } else {
            mapInstance.addSource(REGION_SOURCE_ID, {
                type: 'geojson',
                data: $regionBoundariesData,
            });
        }

        const visitedSource = mapInstance.getSource(VISITED_COUNTRY_SOURCE_ID) as
            | GeoJSONSource
            | undefined;
        if (visitedSource) {
            visitedSource.setData(visitedCountryData);
        } else {
            mapInstance.addSource(VISITED_COUNTRY_SOURCE_ID, {
                type: 'geojson',
                data: visitedCountryData,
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

        if (!mapInstance.getLayer(COUNTRY_LINE_LAYER_ID)) {
            mapInstance.addLayer(
                {
                    id: COUNTRY_LINE_LAYER_ID,
                    type: 'line',
                    source: COUNTRY_SOURCE_ID,
                    paint: {
                        'line-color': '#57534e',
                        'line-width': countryLineWidthExpression,
                        'line-opacity': countryOpacityExpression,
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
        $countryBoundariesData;
        $regionBoundariesData;
        ensureLayers();
    });

    $effect(() => {
        $countryBoundariesData;
        $summitedPeaksData;
        $protectedAreasData;
        $visitedProtectedAreas;
        scheduleVisitedCountryUpdate();
    });

    onDestroy(() => {
        if (debounceTimer != null) clearTimeout(debounceTimer);
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
            mapInstance.off('moveend', loadForCurrentViewport);
            [VISITED_COUNTRY_FILL_LAYER_ID, COUNTRY_LINE_LAYER_ID, REGION_LINE_LAYER_ID].forEach(
                (id) => {
                    if (mapInstance.getLayer(id)) mapInstance.removeLayer(id);
                }
            );
            [COUNTRY_SOURCE_ID, REGION_SOURCE_ID, VISITED_COUNTRY_SOURCE_ID].forEach((id) => {
                if (mapInstance.getSource(id)) mapInstance.removeSource(id);
            });
        }
        unsubscribe();
        resetAdminBoundaries();
    });
</script>
