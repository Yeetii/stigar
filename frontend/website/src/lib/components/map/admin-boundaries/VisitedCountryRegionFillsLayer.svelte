<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import type { ExpressionSpecification } from 'maplibre-gl';
    import type maplibregl from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { settings } from '#lib/logic/settings.js';
    import { COUNTRY_MIN_FETCH_ZOOM } from '#lib/components/map/zoom-constants.js';
    import { countryBoundariesData, regionBoundariesData } from './admin-boundaries';

    const { showVisitedCountryRegionFills } = settings;

    /** GeoJSON sources are owned by `AdminBoundariesLayer.svelte`. */
    const VISITED_COUNTRY_SOURCE_ID = 'admin-boundaries-visited-countries';
    const VISITED_REGION_SOURCE_ID = 'admin-boundaries-visited-regions';
    const VISITED_COUNTRY_FILL_LAYER_ID = 'admin-boundaries-visited-countries-fill';
    const VISITED_REGION_FILL_LAYER_ID = 'admin-boundaries-visited-regions-fill';

    const visitedFillOpacityExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        0.25,
        5,
        0,
    ];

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

    function addVisitedFillLayers(mapInstance: maplibregl.Map) {
        if (!mapInstance.getSource('empty-source')) return;
        if (!mapInstance.getSource(VISITED_COUNTRY_SOURCE_ID)) return;

        if (!mapInstance.getLayer(VISITED_COUNTRY_FILL_LAYER_ID)) {
            mapInstance.addLayer(
                {
                    id: VISITED_COUNTRY_FILL_LAYER_ID,
                    type: 'fill',
                    source: VISITED_COUNTRY_SOURCE_ID,
                    // Country boundaries are only fetched from COUNTRY_MIN_FETCH_ZOOM
                    // up; below it the source is empty, so do not render the fill.
                    minzoom: COUNTRY_MIN_FETCH_ZOOM,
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
    }

    function syncVisibility(mapInstance: maplibregl.Map, show: boolean) {
        const vis = show ? 'visible' : 'none';
        if (mapInstance.getLayer(VISITED_COUNTRY_FILL_LAYER_ID)) {
            mapInstance.setLayoutProperty(VISITED_COUNTRY_FILL_LAYER_ID, 'visibility', vis);
        }
        if (mapInstance.getLayer(VISITED_REGION_FILL_LAYER_ID)) {
            mapInstance.setLayoutProperty(VISITED_REGION_FILL_LAYER_ID, 'visibility', vis);
        }
    }

    function onStyleLoad() {
        const m = get(map);
        if (!m) return;
        addVisitedFillLayers(m);
        syncVisibility(m, get(showVisitedCountryRegionFills));
    }

    let mapWithStyleListener: maplibregl.Map | null = null;

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapWithStyleListener && mapWithStyleListener !== mapInstance) {
            mapWithStyleListener.off('style.load', onStyleLoad);
            mapWithStyleListener = null;
        }
        if (mapInstance) {
            mapInstance.on('style.load', onStyleLoad);
            mapWithStyleListener = mapInstance;
            onStyleLoad();
        }
    });

    onDestroy(() => {
        if (mapWithStyleListener) {
            mapWithStyleListener.off('style.load', onStyleLoad);
            mapWithStyleListener = null;
        }
        const mapInstance = get(map);
        if (mapInstance) {
            for (const id of [VISITED_COUNTRY_FILL_LAYER_ID, VISITED_REGION_FILL_LAYER_ID]) {
                if (mapInstance.getLayer(id)) mapInstance.removeLayer(id);
            }
        }
        unsubscribe();
    });

    // Re-attach fill layers after admin sources are created or updated (not only on style.load).
    $effect(() => {
        $countryBoundariesData;
        $regionBoundariesData;
        const mapInst = $map;
        if (!mapInst) return;
        addVisitedFillLayers(mapInst);
        syncVisibility(mapInst, $showVisitedCountryRegionFills);
    });
</script>
