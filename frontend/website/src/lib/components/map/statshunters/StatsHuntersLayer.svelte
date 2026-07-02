<script lang="ts">
    import { onDestroy } from 'svelte';
    import { pointToTileFraction } from '@mapbox/tilebelt';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { selection } from '$lib/logic/selection';
    import {
        ListFileItem,
        ListTrackItem,
        ListTrackSegmentItem,
        ListWaypointsItem,
        ListWaypointItem,
    } from '$lib/components/file-list/file-list';
    import {
        loadStatsHuntersTiles,
        routeTilesToFeatureCollection,
        resetStatsHuntersTiles,
        statsHuntersData,
        statsHuntersVisitedTileKeys,
        generateTileGridLines,
        type StatsHuntersTile,
    } from './statshunters';
    import { STATSHUNTERS_TILE_ZOOM } from '$lib/components/map/zoom-constants';
    import {
        routingControls,
        routingPreviewVersion,
    } from '$lib/components/toolbar/tools/routing/routing-controls';

    const sourceId = 'statshunters-tiles';
    const gridSourceId = 'statshunters-grid';
    const routeSourceId = 'statshunters-route-new-tiles';
    const allFillLayerId = 'statshunters-tiles-fill';
    const allLineLayerId = 'statshunters-tiles-line';
    const squareFillLayerId = 'statshunters-square-fill';
    const squareLineLayerId = 'statshunters-square-line';
    const clusterFillLayerId = 'statshunters-cluster-fill';
    const clusterLineLayerId = 'statshunters-cluster-line';
    const gridLayerId = 'statshunters-grid-lines';
    const routeFillLayerId = 'statshunters-route-new-fill';
    const routeLineLayerId = 'statshunters-route-new-line';

    const { showStatshuntersTiles, statshuntersApiKey } = settings;

    function tileKey(tile: StatsHuntersTile): string {
        return `${tile.x},${tile.y}`;
    }

    function addCrossedTiles(
        tiles: Map<string, StatsHuntersTile>,
        start: { lon: number; lat: number },
        end: { lon: number; lat: number }
    ) {
        const [startX, startY] = pointToTileFraction(start.lon, start.lat, STATSHUNTERS_TILE_ZOOM);
        const [endX, endY] = pointToTileFraction(end.lon, end.lat, STATSHUNTERS_TILE_ZOOM);

        let x = Math.floor(startX);
        let y = Math.floor(startY);
        const targetX = Math.floor(endX);
        const targetY = Math.floor(endY);
        const maxTileIndex = 2 ** STATSHUNTERS_TILE_ZOOM - 1;
        const addTile = (tileX: number, tileY: number) => {
            if (tileX < 0 || tileY < 0 || tileX > maxTileIndex || tileY > maxTileIndex) {
                return;
            }

            tiles.set(tileKey({ x: tileX, y: tileY }), { x: tileX, y: tileY });
        };

        addTile(x, y);
        if (x === targetX && y === targetY) {
            return;
        }

        const dx = endX - startX;
        const dy = endY - startY;
        const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
        const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
        const tDeltaX = stepX === 0 ? Number.POSITIVE_INFINITY : 1 / Math.abs(dx);
        const tDeltaY = stepY === 0 ? Number.POSITIVE_INFINITY : 1 / Math.abs(dy);

        let tMaxX = Number.POSITIVE_INFINITY;
        let tMaxY = Number.POSITIVE_INFINITY;

        if (stepX > 0) {
            tMaxX = (Math.floor(startX) + 1 - startX) / dx;
        } else if (stepX < 0) {
            tMaxX = (startX - Math.floor(startX)) / -dx;
        }

        if (stepY > 0) {
            tMaxY = (Math.floor(startY) + 1 - startY) / dy;
        } else if (stepY < 0) {
            tMaxY = (startY - Math.floor(startY)) / -dy;
        }

        while (x !== targetX || y !== targetY) {
            if (tMaxX < tMaxY) {
                x += stepX;
                tMaxX += tDeltaX;
            } else if (tMaxY < tMaxX) {
                y += stepY;
                tMaxY += tDeltaY;
            } else {
                x += stepX;
                y += stepY;
                tMaxX += tDeltaX;
                tMaxY += tDeltaY;
            }

            addTile(x, y);
        }
    }

    function getSelectedRouteTiles(): StatsHuntersTile[] {
        const selectedTiles = new Map<string, StatsHuntersTile>();
        const selectedItems = $selection.getSelected();

        for (const item of selectedItems) {
            if (
                item instanceof ListWaypointsItem ||
                item instanceof ListWaypointItem ||
                !(
                    item instanceof ListFileItem ||
                    item instanceof ListTrackItem ||
                    item instanceof ListTrackSegmentItem
                )
            ) {
                continue;
            }

            const file = fileStateCollection.getFile(item.getFileId());
            if (!file) {
                continue;
            }

            file.forEachSegment((segment, trackIndex, segmentIndex) => {
                const isIncluded =
                    item instanceof ListFileItem ||
                    (item instanceof ListTrackItem && item.getTrackIndex() === trackIndex) ||
                    (item instanceof ListTrackSegmentItem &&
                        item.getTrackIndex() === trackIndex &&
                        item.getSegmentIndex() === segmentIndex);

                if (!isIncluded) {
                    return;
                }

                for (let index = 0; index < segment.trkpt.length; index++) {
                    const point = segment.trkpt[index];
                    const coords = point.getCoordinates();
                    const nextPoint = segment.trkpt[index + 1];

                    if (!nextPoint) {
                        addCrossedTiles(selectedTiles, coords, coords);
                        continue;
                    }

                    addCrossedTiles(selectedTiles, coords, nextPoint.getCoordinates());
                }

                const routingControl = routingControls.get(item.getFileId());
                const previewAnchor =
                    routingControl &&
                    routingControl.draggedAnchorIndex === routingControl.anchors.length
                        ? routingControl.temporaryAnchor
                        : null;
                if (
                    previewAnchor &&
                    previewAnchor.properties.trackIndex === trackIndex &&
                    previewAnchor.properties.segmentIndex === segmentIndex &&
                    segment.trkpt.length > 0
                ) {
                    const previousPoint = segment.trkpt[segment.trkpt.length - 1]?.getCoordinates();
                    if (previousPoint) {
                        addCrossedTiles(selectedTiles, previousPoint, {
                            lon: previewAnchor.geometry.coordinates[0],
                            lat: previewAnchor.geometry.coordinates[1],
                        });
                    }
                }
            });
        }

        return Array.from(selectedTiles.values()).filter(
            (tile) => !$statsHuntersVisitedTileKeys.has(tileKey(tile))
        );
    }

    function getRouteData(): GeoJSON.FeatureCollection {
        return $showStatshuntersTiles
            ? routeTilesToFeatureCollection(getSelectedRouteTiles())
            : { type: 'FeatureCollection', features: [] };
    }

    function getVisibleData(): GeoJSON.FeatureCollection {
        return $showStatshuntersTiles
            ? $statsHuntersData
            : { type: 'FeatureCollection', features: [] };
    }

    function updateGridLayer() {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        const isEnabled = $showStatshuntersTiles;

        // Hide grid if not enabled
        if (!isEnabled) {
            if (mapInstance.getLayer(gridLayerId)) {
                mapInstance.setLayoutProperty(gridLayerId, 'visibility', 'none');
            }
            return;
        }

        // Ensure grid source and layer exist
        if (!mapInstance.getSource(gridSourceId)) {
            const bounds = mapInstance.getBounds();
            const gridData = generateTileGridLines({
                north: bounds.getNorth(),
                south: bounds.getSouth(),
                east: bounds.getEast(),
                west: bounds.getWest(),
            });

            mapInstance.addSource(gridSourceId, {
                type: 'geojson',
                data: gridData,
            });
        }

        if (!mapInstance.getLayer(gridLayerId)) {
            mapInstance.addLayer(
                {
                    id: gridLayerId,
                    type: 'line',
                    source: gridSourceId,
                    minzoom: 11,
                    filter: ['==', ['get', 'kind'], 'grid'],
                    paint: {
                        'line-color': '#777777',
                        'line-width': 1,
                        'line-opacity': 0.35,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (mapInstance.getLayer(gridLayerId)) {
            mapInstance.setLayoutProperty(gridLayerId, 'visibility', 'visible');
        }

        // Update grid data on pan/zoom
        const gridSource = mapInstance.getSource(gridSourceId) as GeoJSONSource | undefined;
        if (gridSource) {
            const bounds = mapInstance.getBounds();
            const gridData = generateTileGridLines({
                north: bounds.getNorth(),
                south: bounds.getSouth(),
                east: bounds.getEast(),
                west: bounds.getWest(),
            });
            gridSource.setData(gridData);
        }
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        const data = getVisibleData();
        const routeData = getRouteData();
        const source = mapInstance.getSource(sourceId) as GeoJSONSource | undefined;
        if (source) {
            source.setData(data);
        } else {
            mapInstance.addSource(sourceId, {
                type: 'geojson',
                data,
            });
        }

        const routeSource = mapInstance.getSource(routeSourceId) as GeoJSONSource | undefined;
        if (routeSource) {
            routeSource.setData(routeData);
        } else {
            mapInstance.addSource(routeSourceId, {
                type: 'geojson',
                data: routeData,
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
                        'fill-opacity': 0.25,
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
                        'line-opacity': 0.4,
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
                        'fill-opacity': 0.25,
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
                        'line-opacity': 0.4,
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

        if (!mapInstance.getLayer(routeFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: routeFillLayerId,
                    type: 'fill',
                    source: routeSourceId,
                    filter: ['==', ['get', 'kind'], 'route-new'],
                    paint: {
                        'fill-color': '#2563eb',
                        'fill-opacity': 0.35,
                        'fill-antialias': false,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(routeLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: routeLineLayerId,
                    type: 'line',
                    source: routeSourceId,
                    filter: ['==', ['get', 'kind'], 'route-new-outline'],
                    paint: {
                        'line-color': '#1d4ed8',
                        'line-width': 1,
                        'line-opacity': 0.5,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        updateGridLayer();
    }

    function cleanup() {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        [
            clusterLineLayerId,
            clusterFillLayerId,
            routeLineLayerId,
            routeFillLayerId,
            squareLineLayerId,
            squareFillLayerId,
            allLineLayerId,
            allFillLayerId,
            gridLayerId,
        ].forEach((layerId) => {
            if (mapInstance.getLayer(layerId)) {
                mapInstance.removeLayer(layerId);
            }
        });

        if (mapInstance.getSource(sourceId)) {
            mapInstance.removeSource(sourceId);
        }

        if (mapInstance.getSource(routeSourceId)) {
            mapInstance.removeSource(routeSourceId);
        }

        if (mapInstance.getSource(gridSourceId)) {
            mapInstance.removeSource(gridSourceId);
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            mapInstance.on('style.load', ensureLayers);
            mapInstance.on('moveend', updateGridLayer);
            mapInstance.on('zoomend', updateGridLayer);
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
        $statsHuntersVisitedTileKeys;
        $selection;
        $fileStateCollection;
        $routingPreviewVersion;
        ensureLayers();
    });

    $effect(() => {
        $showStatshuntersTiles;
        updateGridLayer();
    });

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
            mapInstance.off('moveend', updateGridLayer);
            mapInstance.off('zoomend', updateGridLayer);
        }
        unsubscribe();
        cleanup();
    });
</script>
