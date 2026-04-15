<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import { config } from '$lib/config';
    import { activeSession } from '$lib/stores/session-store';
    import {
        pathsData,
        loadPathsForBounds,
        resetPaths,
    } from '$lib/components/map/paths-overlay/paths-overlay';

    const sourceId = 'trails';
    const lineLayerId = 'trails-line';
    const casingLayerId = 'trails-casing';

    const MIN_FETCH_ZOOM = 9;

    const { showPathsOverlay, showExploredTrails } = settings;

    // Visited path IDs fetched from /visitedPaths
    let visitedIds = new Set<string>();
    let visitedLoaded = false;
    let visitedLoading = false;

    async function loadVisitedIds() {
        if (visitedLoaded || visitedLoading || !$activeSession) return;
        visitedLoading = true;
        try {
            const response = await fetch(`${config.apiUrl}visitedPaths`, {
                credentials: 'include',
            });
            if (response.status === 401) {
                activeSession.set(false);
                visitedIds = new Set();
                return;
            }
            if (!response.ok) return;
            const data: Array<{ pathId: string }> = await response.json();
            visitedIds = new Set(data.map((d) => d.pathId));
            visitedLoaded = true;
            updateSource();
        } catch {
            // ignore — trails still render as unvisited
        } finally {
            visitedLoading = false;
        }
    }

    function resetVisited() {
        visitedIds = new Set();
        visitedLoaded = false;
        visitedLoading = false;
    }

    /** Stamp the `visited` property in-place on all features and push to the map source. */
    function updateSource() {
        const mapInstance = $map;
        if (!mapInstance) return;

        const source = mapInstance.getSource(sourceId) as GeoJSONSource | undefined;
        if (!source) return;

        const fc = getVisibleData();
        source.setData(fc);
    }

    function getVisibleData(): GeoJSON.FeatureCollection {
        const mapInstance = $map;
        if (!$showPathsOverlay || !mapInstance || mapInstance.getZoom() < MIN_FETCH_ZOOM) {
            return { type: 'FeatureCollection', features: [] };
        }

        const fc = $pathsData;
        const showVisited = $showExploredTrails && visitedIds.size > 0;

        for (const feature of fc.features) {
            if (!feature.properties) continue;
            if (showVisited) {
                const id = String(feature.id ?? feature.properties.osmId ?? '');
                feature.properties.visited = id !== '' && visitedIds.has(id);
            } else {
                feature.properties.visited = false;
            }
        }

        return fc;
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
                    minzoom: MIN_FETCH_ZOOM,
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
    }

    function loadForCurrentViewport() {
        const mapInstance = $map;
        if (!mapInstance || !$showPathsOverlay) return;

        const zoom = mapInstance.getZoom();
        if (zoom < MIN_FETCH_ZOOM) {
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
        const enabled = $showPathsOverlay;
        if (!enabled) {
            resetPaths();
            ensureLayers();
            return;
        }

        loadForCurrentViewport();
    });

    $effect(() => {
        if ($showExploredTrails) {
            void loadVisitedIds();
        } else {
            resetVisited();
            updateSource();
        }
    });

    $effect(() => {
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
    });
</script>
