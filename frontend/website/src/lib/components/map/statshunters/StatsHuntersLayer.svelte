<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import {
        loadStatsHuntersTiles,
        resetStatsHuntersTiles,
        statsHuntersData,
    } from './statshunters';

    const sourceId = 'statshunters-tiles';
    const allFillLayerId = 'statshunters-tiles-fill';
    const allLineLayerId = 'statshunters-tiles-line';
    const squareFillLayerId = 'statshunters-square-fill';
    const squareLineLayerId = 'statshunters-square-line';
    const clusterFillLayerId = 'statshunters-cluster-fill';
    const clusterLineLayerId = 'statshunters-cluster-line';

    const { showStatshuntersTiles, statshuntersApiKey } = settings;

    function getVisibleData(): GeoJSON.FeatureCollection {
        return $showStatshuntersTiles
            ? $statsHuntersData
            : { type: 'FeatureCollection', features: [] };
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        const data = getVisibleData();
        const source = mapInstance.getSource(sourceId) as GeoJSONSource | undefined;
        if (source) {
            source.setData(data);
        } else {
            mapInstance.addSource(sourceId, {
                type: 'geojson',
                data,
            });
        }

        if (!mapInstance.getLayer(allFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: allFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'kind'], 'all'],
                    paint: {
                        'fill-color': '#f59e0b',
                        'fill-opacity': 0.1,
                        'fill-antialias': false,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(allLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: allLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'kind'], 'all-outline'],
                    paint: {
                        'line-color': '#d97706',
                        'line-width': 1,
                        'line-opacity': 0.35,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(squareFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: squareFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'kind'], 'square'],
                    paint: {
                        'fill-color': '#2563eb',
                        'fill-opacity': 0.17,
                        'fill-antialias': false,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(squareLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: squareLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'kind'], 'square-border'],
                    paint: {
                        'line-color': '#1d4ed8',
                        'line-width': 2,
                        'line-opacity': 0.8,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(clusterFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: clusterFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'kind'], 'cluster'],
                    paint: {
                        'fill-color': '#16a34a',
                        'fill-opacity': 0.15,
                        'fill-antialias': false,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(clusterLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: clusterLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'kind'], 'cluster-outline'],
                    paint: {
                        'line-color': '#15803d',
                        'line-width': 1,
                        'line-opacity': 0.35,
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
            clusterLineLayerId,
            clusterFillLayerId,
            squareLineLayerId,
            squareFillLayerId,
            allLineLayerId,
            allFillLayerId,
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
            ensureLayers();
        }
    });

    $effect(() => {
        const enabled = $showStatshuntersTiles;
        const apiKey = $statshuntersApiKey;

        if (enabled && apiKey.trim().length > 0) {
            void loadStatsHuntersTiles(apiKey);
        } else {
            resetStatsHuntersTiles();
        }
    });

    $effect(() => {
        $showStatshuntersTiles;
        $statsHuntersData;
        ensureLayers();
    });

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
        }
        unsubscribe();
        cleanup();
    });
</script>
