<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import {
        countryBoundariesData,
        regionBoundariesData,
        loadAdminBoundariesForBounds,
        resetAdminBoundaries,
    } from './admin-boundaries';
    import {
        visitedRegions,
        visitedCountries,
        loadVisitedRegions,
        loadVisitedCountries,
    } from '$lib/stores/visited-areas';
    import { activeSession } from '$lib/stores/session-store';
    import {
        COUNTRY_MIN_FETCH_ZOOM,
        REGION_MIN_FETCH_ZOOM,
    } from '$lib/components/map/zoom-constants';

    const COUNTRY_SOURCE_ID = 'admin-boundaries-countries';
    const REGION_SOURCE_ID = 'admin-boundaries-regions';
    const VISITED_COUNTRY_SOURCE_ID = 'admin-boundaries-visited-countries';
    const VISITED_REGION_SOURCE_ID = 'admin-boundaries-visited-regions';

    // --- Visited-country data (API-driven, matched by ID against country boundaries) ---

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
        const countries = get(countryBoundariesData).features;
        const visitedAlpha2Codes = new Set(
            get(visitedCountries).map((c) =>
                c.areaId.startsWith('country:') ? c.areaId.slice('country:'.length) : c.areaId
            )
        );
        const matched = countries.filter((f) => {
            const props = f.properties as Record<string, unknown> | null;
            const alpha2 =
                props?.countryCode ?? props?.['isO3166-1:alpha2'] ?? props?.['ISO3166-1'];
            return typeof alpha2 === 'string' && visitedAlpha2Codes.has(alpha2);
        });
        visitedCountryData = { type: 'FeatureCollection', features: matched };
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
            void loadVisitedCountries();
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
        $visitedCountries;
        scheduleVisitedCountryUpdate();
    });

    $effect(() => {
        $regionBoundariesData;
        $visitedRegions;
        scheduleVisitedRegionUpdate();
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
