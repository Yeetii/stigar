<script lang="ts">
    import { onDestroy } from 'svelte';
    import type * as maplibregl from 'maplibre-gl';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { library, isPathRef, getPathIdFromRef } from '#lib/logic/library.js';
    import { selection } from '#lib/logic/selection.js';
    import { librarySelection } from '#lib/components/file-list/library-selection.js';
    import { trailMarkingPopup } from '#lib/components/map/gpx-layer/gpx-layer-popup.js';
    import { zoomToGeometry } from '#lib/components/map/map-focus.js';

    const sourceId = 'library-saved-paths';
    const casingLayerId = 'library-saved-paths-casing';
    const favoriteLayerId = 'library-saved-paths-favorite';
    const avoidLayerId = 'library-saved-paths-avoid';

    let listenersInstalled = false;

    let selectedPathId = $derived(
        $librarySelection.selectedRefs.filter(isPathRef).map(getPathIdFromRef)[0] ?? null
    );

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
                        selected: path.id === selectedPathId,
                    },
                })),
        };
    }

    function handleSavedPathClick(e: maplibregl.MapLayerMouseEvent) {
        const items = (e.features ?? [])
            .map((feature) => {
                const pathId = feature.properties?.id;
                if (typeof pathId !== 'string' || pathId.length === 0) {
                    return null;
                }
                const path = $library.savedPaths[pathId];
                if (!path) {
                    return null;
                }
                const coordinates =
                    path.geometry.type === 'LineString'
                        ? path.geometry.coordinates
                        : path.geometry.type === 'MultiLineString'
                          ? path.geometry.coordinates[0]
                          : [];
                const midpoint = coordinates[Math.floor(coordinates.length / 2)] ?? coordinates[0];
                if (!midpoint) {
                    return null;
                }
                return {
                    item: {
                        _type: 'trail-marking',
                        osmId: path.osmId ?? `path:${pathId}`,
                        name: path.name,
                        highway: path.highway,
                        surface: path.surface,
                        lat: midpoint[1],
                        lon: midpoint[0],
                        geometry: path.geometry,
                    },
                };
            })
            .filter((item): item is { item: any } => item !== null);

        if (items.length === 0) {
            return;
        }

        const firstPathId = e.features?.[0]?.properties?.id;
        if (typeof firstPathId === 'string' && firstPathId.length > 0) {
            selection.clear();
            librarySelection.selectOnly(`path:${firstPathId}`);
        }

        const mapInstance = $map;
        if (mapInstance && e.features?.[0]) {
            const feature = e.features[0];
            const path = $library.savedPaths[String(feature.properties?.id)];
            if (path) zoomToGeometry(mapInstance, path.geometry);
        }

        if (items.length === 1) {
            trailMarkingPopup?.setItem({ item: items[0].item });
        } else {
            trailMarkingPopup?.setItem({ item: items[0].item, items, itemIndex: 0 });
        }
    }

    function handleSavedPathMouseEnter() {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.getCanvas().style.cursor = 'pointer';
        }
    }

    function handleSavedPathMouseLeave() {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.getCanvas().style.cursor = '';
        }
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
                        'line-width': ['case', ['get', 'selected'], 10, 7],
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
                        'line-width': ['case', ['get', 'selected'], 6, 4],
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
                        'line-width': ['case', ['get', 'selected'], 6, 4],
                        'line-opacity': 0.95,
                        'line-dasharray': [2, 1.4],
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!listenersInstalled) {
            mapInstance.on('click', favoriteLayerId, handleSavedPathClick);
            mapInstance.on('mouseenter', favoriteLayerId, handleSavedPathMouseEnter);
            mapInstance.on('mouseleave', favoriteLayerId, handleSavedPathMouseLeave);

            mapInstance.on('click', avoidLayerId, handleSavedPathClick);
            mapInstance.on('mouseenter', avoidLayerId, handleSavedPathMouseEnter);
            mapInstance.on('mouseleave', avoidLayerId, handleSavedPathMouseLeave);

            listenersInstalled = true;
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

        if (listenersInstalled) {
            mapInstance.off('click', favoriteLayerId, handleSavedPathClick);
            mapInstance.off('mouseenter', favoriteLayerId, handleSavedPathMouseEnter);
            mapInstance.off('mouseleave', favoriteLayerId, handleSavedPathMouseLeave);
            mapInstance.off('click', avoidLayerId, handleSavedPathClick);
            mapInstance.off('mouseenter', avoidLayerId, handleSavedPathMouseEnter);
            mapInstance.off('mouseleave', avoidLayerId, handleSavedPathMouseLeave);
            listenersInstalled = false;
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            mapInstance.on('style.load', ensureLayers);
            ensureLayers();
        }
    });

    $effect(() => {
        $library.savedPaths;
        $librarySelection.selectedRefs;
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
