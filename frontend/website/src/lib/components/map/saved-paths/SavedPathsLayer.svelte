<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { library } from '$lib/logic/library';

    const sourceId = 'library-saved-paths';
    const casingLayerId = 'library-saved-paths-casing';
    const favoriteLayerId = 'library-saved-paths-favorite';
    const avoidLayerId = 'library-saved-paths-avoid';

    function getFeatureCollection(): GeoJSON.FeatureCollection {
        return {
            type: 'FeatureCollection',
            features: Object.values($library.savedPaths)
                .filter((path) => !path.hidden)
                .map((path) => ({
                    type: 'Feature',
                    geometry: path.geometry,
                    properties: {
                        id: path.id,
                        mode: path.mode,
                        name: path.name,
                    },
                })),
        };
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        const data = getFeatureCollection();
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
                        'line-join': 'round',
                        'line-cap': 'round',
                    },
                    paint: {
                        'line-color': 'rgba(255,255,255,0.85)',
                        'line-width': 7,
                        'line-opacity': 0.85,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(favoriteLayerId)) {
            mapInstance.addLayer(
                {
                    id: favoriteLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'mode'], 'favorite'],
                    layout: {
                        'line-join': 'round',
                        'line-cap': 'round',
                    },
                    paint: {
                        'line-color': '#16a34a',
                        'line-width': 4,
                        'line-opacity': 0.95,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(avoidLayerId)) {
            mapInstance.addLayer(
                {
                    id: avoidLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'mode'], 'avoid'],
                    layout: {
                        'line-join': 'round',
                        'line-cap': 'round',
                    },
                    paint: {
                        'line-color': '#dc2626',
                        'line-width': 4,
                        'line-opacity': 0.95,
                        'line-dasharray': [2, 1.4],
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

        [avoidLayerId, favoriteLayerId, casingLayerId].forEach((layerId) => {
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
