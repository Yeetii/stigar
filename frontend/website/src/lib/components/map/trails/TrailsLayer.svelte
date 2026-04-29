<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import { visitedPathIds } from '$lib/stores/visited-paths';
    import { pathsData, loadPathsForBounds } from '$lib/components/map/paths-overlay/paths-overlay';
    import { TRAILS_MIN_FETCH_ZOOM } from '$lib/components/map/zoom-constants';

    const sourceId = 'trails';
    const lineLayerId = 'trails-line';
    const casingLayerId = 'trails-casing';
    const emptyData: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

    const { showPathsOverlay, showExploredTrails } = settings;

    let cachedData: GeoJSON.FeatureCollection = emptyData;
    let cachedPathsData: GeoJSON.FeatureCollection | null = null;
    let cachedVisitedPathIds: Set<string> | null = null;
    let cachedShowPathsOverlay: boolean | null = null;
    let cachedShowExploredTrails: boolean | null = null;
    let cachedVisible = false;
    let lastAppliedData: GeoJSON.FeatureCollection | null = null;

    function getVisibleData(): GeoJSON.FeatureCollection {
        const mapInstance = $map;
        const visible = !!(
            $showPathsOverlay &&
            mapInstance &&
            mapInstance.getZoom() >= TRAILS_MIN_FETCH_ZOOM
        );
        if (
            cachedPathsData === $pathsData &&
            cachedVisitedPathIds === $visitedPathIds &&
            cachedShowPathsOverlay === $showPathsOverlay &&
            cachedShowExploredTrails === $showExploredTrails &&
            cachedVisible === visible
        ) {
            return cachedData;
        }

        cachedPathsData = $pathsData;
        cachedVisitedPathIds = $visitedPathIds;
        cachedShowPathsOverlay = $showPathsOverlay;
        cachedShowExploredTrails = $showExploredTrails;
        cachedVisible = visible;

        if (!visible) {
            cachedData = emptyData;
            return cachedData;
        }

        const fc = $pathsData;
        const visited = $visitedPathIds;
        const showVisited = $showExploredTrails && visited.size > 0;

        if (!showVisited) {
            cachedData = fc;
            return cachedData;
        }

        cachedData = {
            ...fc,
            features: fc.features.map((feature) => {
                const id = String(feature.id ?? feature.properties?.osmId ?? '');
                const isVisited = id !== '' && visited.has(id);
                const properties = feature.properties ?? {};
                if (properties.visited === isVisited) {
                    return feature;
                }
                return {
                    ...feature,
                    properties: {
                        ...properties,
                        visited: isVisited,
                    },
                };
            }),
        };

        return cachedData;
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        const data = getVisibleData();
        const source = mapInstance.getSource(sourceId) as GeoJSONSource | undefined;
        if (source) {
            if (lastAppliedData !== data) {
                source.setData(data);
                lastAppliedData = data;
            }
        } else {
            mapInstance.addSource(sourceId, {
                type: 'geojson',
                data,
            });
            lastAppliedData = data;
        }

        if (!mapInstance.getLayer(casingLayerId)) {
            mapInstance.addLayer(
                {
                    id: casingLayerId,
                    type: 'line',
                    source: sourceId,
                    minzoom: TRAILS_MIN_FETCH_ZOOM,
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': [
                            'case',
                            ['==', ['get', 'visited'], true],
                            '#ffffff',
                            '#fffbeb',
                        ],
                        'line-width': ['case', ['==', ['get', 'visited'], true], 6, 4],
                        'line-opacity': ['case', ['==', ['get', 'visited'], true], 0.6, 0.8],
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
                    minzoom: TRAILS_MIN_FETCH_ZOOM,
                    layout: {
                        'line-cap': 'round',
                        'line-join': 'round',
                    },
                    paint: {
                        'line-color': [
                            'case',
                            ['==', ['get', 'visited'], true],
                            '#0d9488',
                            '#c2410c',
                        ],
                        'line-width': ['case', ['==', ['get', 'visited'], true], 4, 2.5],
                        'line-opacity': ['case', ['==', ['get', 'visited'], true], 0.85, 0.75],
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

        lastAppliedData = null;
    }

    function loadForCurrentViewport() {
        const mapInstance = $map;
        if (!mapInstance) return;

        const zoom = mapInstance.getZoom();
        if (zoom < TRAILS_MIN_FETCH_ZOOM) {
            ensureLayers();
            return;
        }

        const bounds = mapInstance.getBounds().toArray();
        loadPathsForBounds([bounds[0] as [number, number], bounds[1] as [number, number]]);
        ensureLayers();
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
        $showPathsOverlay;
        $showExploredTrails;
        $pathsData;
        $visitedPathIds;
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
