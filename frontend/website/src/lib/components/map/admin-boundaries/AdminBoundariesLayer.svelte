<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { ExpressionSpecification, GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import {
        countryBoundariesData,
        regionBoundariesData,
        loadAdminBoundariesForBounds,
        resetAdminBoundaries,
    } from './admin-boundaries';

    const COUNTRY_SOURCE_ID = 'admin-boundaries-countries';
    const REGION_SOURCE_ID = 'admin-boundaries-regions';
    const COUNTRY_LINE_LAYER_ID = 'admin-boundaries-countries-line';
    const REGION_LINE_LAYER_ID = 'admin-boundaries-regions-line';

    const COUNTRY_MIN_FETCH_ZOOM = 0;
    const REGION_MIN_FETCH_ZOOM = 6;

    // Countries: fully visible when zoomed out, fade out as we zoom past 5 → 7.
    const countryOpacityExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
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

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
            mapInstance.off('moveend', loadForCurrentViewport);
            [COUNTRY_LINE_LAYER_ID, REGION_LINE_LAYER_ID].forEach((id) => {
                if (mapInstance.getLayer(id)) mapInstance.removeLayer(id);
            });
            [COUNTRY_SOURCE_ID, REGION_SOURCE_ID].forEach((id) => {
                if (mapInstance.getSource(id)) mapInstance.removeSource(id);
            });
        }
        unsubscribe();
        resetAdminBoundaries();
    });
</script>
