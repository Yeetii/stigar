<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import { pathsData, loadPathsForBounds, resetPaths } from './paths-overlay';

    const sourceId = 'paths-overlay';
    const lineLayerId = 'paths-overlay-line';
    const casingLayerId = 'paths-overlay-casing';

    const MIN_FETCH_ZOOM = 9;

    const { showPathsOverlay } = settings;

    function getVisibleData(): GeoJSON.FeatureCollection {
        return $showPathsOverlay ? $pathsData : { type: 'FeatureCollection', features: [] };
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
                    minzoom: MIN_FETCH_ZOOM,
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': '#ffffff',
                        'line-width': 4,
                        'line-opacity': 0.4,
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
                    minzoom: MIN_FETCH_ZOOM,
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': '#94a3b8',
                        'line-width': 2,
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

        [lineLayerId, casingLayerId].forEach((layerId) => {
            if (mapInstance.getLayer(layerId)) {
                mapInstance.removeLayer(layerId);
            }
        });

        if (mapInstance.getSource(sourceId)) {
            mapInstance.removeSource(sourceId);
        }
    }

    function loadForCurrentViewport() {
        const mapInstance = $map;
        if (!mapInstance || !$showPathsOverlay) return;

        const zoom = mapInstance.getZoom();
        if (zoom < MIN_FETCH_ZOOM) return;

        const bounds = mapInstance.getBounds().toArray();
        loadPathsForBounds([bounds[0] as [number, number], bounds[1] as [number, number]]);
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
        const enabled = $showPathsOverlay;
        if (enabled) {
            loadForCurrentViewport();
        } else {
            resetPaths();
        }
    });

    $effect(() => {
        // Re-run ensureLayers when overlay is toggled or data updates
        $showPathsOverlay;
        $pathsData;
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
        resetPaths();
    });
</script>
