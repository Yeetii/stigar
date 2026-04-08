<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import {
        canLoadProtectedAreas,
        loadProtectedAreasForBounds,
        protectedAreasData,
        resetProtectedAreas,
    } from './protected-areas';

    const sourceId = 'protected-areas';
    const protectedAreaFillLayerId = 'protected-areas-fill';
    const protectedAreaLineLayerId = 'protected-areas-line';
    const natureReserveFillLayerId = 'protected-areas-nature-reserve-fill';
    const natureReserveLineLayerId = 'protected-areas-nature-reserve-line';
    const nationalParkFillLayerId = 'protected-areas-national-park-fill';
    const nationalParkLineLayerId = 'protected-areas-national-park-line';

    const showProtectedAreas = settings[
        'showProtectedAreas' as keyof typeof settings
    ] as typeof settings.showPeaks;

    function getVisibleData(): GeoJSON.FeatureCollection {
        return $showProtectedAreas
            ? $protectedAreasData
            : { type: 'FeatureCollection', features: [] };
    }

    function loadForCurrentViewport() {
        const mapInstance = $map;
        if (!mapInstance || !$showProtectedAreas || !canLoadProtectedAreas(mapInstance.getZoom())) {
            return;
        }

        const bounds = mapInstance.getBounds().toArray();
        loadProtectedAreasForBounds([bounds[0], bounds[1]]);
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        const source = mapInstance.getSource(sourceId) as GeoJSONSource | undefined;
        if (source) {
            source.setData(getVisibleData());
        } else {
            mapInstance.addSource(sourceId, {
                type: 'geojson',
                data: getVisibleData(),
            });
        }

        if (!mapInstance.getLayer(protectedAreaFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: protectedAreaFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'protected_area'],
                    paint: {
                        'fill-color': '#84cc16',
                        'fill-opacity': 0.1,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(protectedAreaLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: protectedAreaLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'protected_area'],
                    paint: {
                        'line-color': '#65a30d',
                        'line-width': 1,
                        'line-opacity': 0.5,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(natureReserveFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: natureReserveFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'nature_reserve'],
                    paint: {
                        'fill-color': '#0f766e',
                        'fill-opacity': 0.12,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(natureReserveLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: natureReserveLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'nature_reserve'],
                    paint: {
                        'line-color': '#0f766e',
                        'line-width': 1.2,
                        'line-opacity': 0.65,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(nationalParkFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: nationalParkFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'national_park'],
                    paint: {
                        'fill-color': '#15803d',
                        'fill-opacity': 0.15,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(nationalParkLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: nationalParkLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'national_park'],
                    paint: {
                        'line-color': '#166534',
                        'line-width': 1.4,
                        'line-opacity': 0.7,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }
    }

    function cleanup() {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        [
            nationalParkLineLayerId,
            nationalParkFillLayerId,
            natureReserveLineLayerId,
            natureReserveFillLayerId,
            protectedAreaLineLayerId,
            protectedAreaFillLayerId,
        ].forEach((layerId) => {
            if (mapInstance.getLayer(layerId)) {
                mapInstance.removeLayer(layerId);
            }
        });

        if (mapInstance.getSource(sourceId)) {
            mapInstance.removeSource(sourceId);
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
        if ($showProtectedAreas) {
            loadForCurrentViewport();
        } else {
            resetProtectedAreas();
        }
    });

    $effect(() => {
        $showProtectedAreas;
        $protectedAreasData;
        ensureLayers();
    });

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
            mapInstance.off('moveend', loadForCurrentViewport);
        }

        unsubscribe();
        cleanup();
    });
</script>
