<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { settings } from '#lib/logic/settings.js';
    import { exploredTrailsData, loadExploredTrails, resetExploredTrails } from './explored-trails';

    const sourceId = 'explored-trails';
    const lineLayerId = 'explored-trails-line';
    const casingLayerId = 'explored-trails-casing';

    const { showExploredTrails } = settings;

    function getVisibleData(): GeoJSON.FeatureCollection {
        return $showExploredTrails
            ? $exploredTrailsData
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

        if (!mapInstance.getLayer(casingLayerId)) {
            mapInstance.addLayer(
                {
                    id: casingLayerId,
                    type: 'line',
                    source: sourceId,
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': '#ffffff',
                        'line-width': 6,
                        'line-opacity': 0.6,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(lineLayerId)) {
            mapInstance.addLayer(
                {
                    id: lineLayerId,
                    type: 'line',
                    source: sourceId,
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': '#0d9488',
                        'line-width': 4,
                        'line-opacity': 0.85,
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

        [lineLayerId, casingLayerId].forEach((layerId) => {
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
        const enabled = $showExploredTrails;
        if (enabled) {
            void loadExploredTrails();
        } else {
            resetExploredTrails();
        }
    });

    $effect(() => {
        $showExploredTrails;
        $exploredTrailsData;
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
