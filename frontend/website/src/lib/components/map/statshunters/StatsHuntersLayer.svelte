<script lang="ts">
    import { onDestroy } from 'svelte';
    import { pointToTile, pointToTileFraction } from '@mapbox/tilebelt';
    import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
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
        getStatsHuntersTileHighlightData,
        getStatsHuntersTileInsight,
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
    import { statsHuntersTilePopup } from '$lib/components/map/gpx-layer/gpx-layer-popup';

    const sourceId = 'statshunters-tiles';
    const activeTileSourceId = 'statshunters-active-tile';
    const gridSourceId = 'statshunters-grid';
    const routeSourceId = 'statshunters-route-new-tiles';
    const allFillLayerId = 'statshunters-tiles-fill';
    const allLineLayerId = 'statshunters-tiles-line';
    const squareFillLayerId = 'statshunters-square-fill';
    const squareLineLayerId = 'statshunters-square-line';
    const activeSquareFillLayerId = 'statshunters-active-square-fill';
    const activeSquareLineLayerId = 'statshunters-active-square-line';
    const clusterFillLayerId = 'statshunters-cluster-fill';
    const clusterLineLayerId = 'statshunters-cluster-line';
    const activeClusterFillLayerId = 'statshunters-active-cluster-fill';
    const activeClusterLineLayerId = 'statshunters-active-cluster-line';
    const gridLayerId = 'statshunters-grid-lines';
    const routeFillLayerId = 'statshunters-route-new-fill';
    const routeLineLayerId = 'statshunters-route-new-line';
    const interactiveLayerIds = [allFillLayerId, squareFillLayerId, clusterFillLayerId];

    const { showStatshuntersTiles, statshuntersApiKey } = settings;
    let activeTileHighlightData = $state<GeoJSON.FeatureCollection>({
        type: 'FeatureCollection',
        features: [],
    });

    const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: [],
    };

    const fillLayerDefinitions = [
        {
            id: allFillLayerId,
            source: sourceId,
            filterKind: 'all',
            color: '#f59e0b',
            opacity: 0.25,
        },
        {
            id: squareFillLayerId,
            source: sourceId,
            filterKind: 'square',
            color: '#2563eb',
            opacity: 0.25,
        },
        {
            id: activeSquareFillLayerId,
            source: activeTileSourceId,
            filterKind: 'active-square',
            color: '#2563eb',
            opacity: 0.25,
        },
        {
            id: clusterFillLayerId,
            source: sourceId,
            filterKind: 'cluster',
            color: '#16a34a',
            opacity: 0.15,
        },
        {
            id: activeClusterFillLayerId,
            source: activeTileSourceId,
            filterKind: 'active-cluster',
            color: '#16a34a',
            opacity: 0.15,
        },
        {
            id: routeFillLayerId,
            source: routeSourceId,
            filterKind: 'route-new',
            color: '#2563eb',
            opacity: 0.35,
        },
    ] as const;

    const lineLayerDefinitions = [
        {
            id: allLineLayerId,
            source: sourceId,
            filterKind: 'all-outline',
            color: '#d97706',
            width: 1,
            opacity: 0.4,
        },
        {
            id: squareLineLayerId,
            source: sourceId,
            filterKind: 'square-border',
            color: '#1d4ed8',
            width: 2,
            opacity: 0.4,
        },
        {
            id: activeSquareLineLayerId,
            source: activeTileSourceId,
            filterKind: 'active-square-border',
            color: '#1d4ed8',
            width: 2,
            opacity: 0.4,
        },
        {
            id: clusterLineLayerId,
            source: sourceId,
            filterKind: 'cluster-outline',
            color: '#15803d',
            width: 1,
            opacity: 0.35,
        },
        {
            id: activeClusterLineLayerId,
            source: activeTileSourceId,
            filterKind: 'active-cluster-outline',
            color: '#15803d',
            width: 1,
            opacity: 0.35,
        },
        {
            id: routeLineLayerId,
            source: routeSourceId,
            filterKind: 'route-new-outline',
            color: '#1d4ed8',
            width: 1,
            opacity: 0.5,
        },
    ] as const;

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
            : EMPTY_FEATURE_COLLECTION;
    }

    function getVisibleData(): GeoJSON.FeatureCollection {
        return $showStatshuntersTiles ? $statsHuntersData : EMPTY_FEATURE_COLLECTION;
    }

    function getActiveHighlightData(): GeoJSON.FeatureCollection {
        return $showStatshuntersTiles ? activeTileHighlightData : EMPTY_FEATURE_COLLECTION;
    }

    function clearActiveTileHighlight() {
        activeTileHighlightData = EMPTY_FEATURE_COLLECTION;
    }

    function upsertSource(sourceId: string, data: GeoJSON.FeatureCollection) {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        const source = mapInstance.getSource(sourceId) as GeoJSONSource | undefined;
        if (source) {
            source.setData(data);
            return;
        }

        mapInstance.addSource(sourceId, {
            type: 'geojson',
            data,
        });
    }

    function ensureFillLayer(definition: (typeof fillLayerDefinitions)[number]) {
        const mapInstance = $map;
        if (!mapInstance || mapInstance.getLayer(definition.id)) {
            return;
        }

        mapInstance.addLayer(
            {
                id: definition.id,
                type: 'fill',
                source: definition.source,
                filter: ['==', ['get', 'kind'], definition.filterKind],
                paint: {
                    'fill-color': definition.color,
                    'fill-opacity': definition.opacity,
                    'fill-antialias': false,
                },
            },
            ANCHOR_LAYER_KEY.tracks
        );
    }

    function ensureLineLayer(definition: (typeof lineLayerDefinitions)[number]) {
        const mapInstance = $map;
        if (!mapInstance || mapInstance.getLayer(definition.id)) {
            return;
        }

        mapInstance.addLayer(
            {
                id: definition.id,
                type: 'line',
                source: definition.source,
                filter: ['==', ['get', 'kind'], definition.filterKind],
                paint: {
                    'line-color': definition.color,
                    'line-width': definition.width,
                    'line-opacity': definition.opacity,
                },
            },
            ANCHOR_LAYER_KEY.tracks
        );
    }

    function showTilePopup(
        lngLat: { lng: number; lat: number },
        originalEvent: {
            __mapLayerHandled?: boolean;
            __mapLayerConsumed?: boolean;
            __mapPopupHandled?: boolean;
        }
    ) {
        const [x, y] = pointToTile(lngLat.lng, lngLat.lat, STATSHUNTERS_TILE_ZOOM);
        const tile = { x, y };
        const insight = getStatsHuntersTileInsight(tile, $statsHuntersVisitedTileKeys);

        if (!insight) {
            return;
        }

        originalEvent.__mapLayerHandled = true;
        activeTileHighlightData = getStatsHuntersTileHighlightData(
            tile,
            $statsHuntersVisitedTileKeys
        );
        statsHuntersTilePopup?.setItem(
            {
                item: {
                    _type: 'statshunters-tile',
                    x,
                    y,
                    z: STATSHUNTERS_TILE_ZOOM,
                    lat: lngLat.lat,
                    lon: lngLat.lng,
                    clusterSize: insight.clusterSize,
                    connectedTileCount: insight.connectedTileCount,
                    maxSquareSize: insight.maxSquareSize,
                    maxSquareTileCount: insight.maxSquareTileCount,
                },
            },
            { pinned: true }
        );
    }

    function handleMapClick(event: MapMouseEvent) {
        window.setTimeout(() => {
            if (!$showStatshuntersTiles) {
                return;
            }

            const originalEvent = event.originalEvent as {
                __mapLayerHandled?: boolean;
                __mapLayerConsumed?: boolean;
                __mapPopupHandled?: boolean;
            };

            if (
                originalEvent.__mapLayerHandled ||
                originalEvent.__mapLayerConsumed ||
                originalEvent.__mapPopupHandled
            ) {
                return;
            }

            showTilePopup(event.lngLat, originalEvent);
        }, 0);
    }

    function handleTileMouseEnter() {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.getCanvas().style.cursor = 'pointer';
        }
    }

    function handleTileMouseLeave() {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.getCanvas().style.cursor = '';
        }
    }

    function bindLayerEvents() {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        interactiveLayerIds.forEach((layerId) => {
            mapInstance.off('mouseenter', layerId, handleTileMouseEnter);
            mapInstance.off('mouseleave', layerId, handleTileMouseLeave);

            if (!mapInstance.getLayer(layerId)) {
                return;
            }

            mapInstance.on('mouseenter', layerId, handleTileMouseEnter);
            mapInstance.on('mouseleave', layerId, handleTileMouseLeave);
        });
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
        const activeHighlightData = getActiveHighlightData();
        const routeData = getRouteData();
        upsertSource(sourceId, data);
        upsertSource(activeTileSourceId, activeHighlightData);
        upsertSource(routeSourceId, routeData);

        fillLayerDefinitions.forEach(ensureFillLayer);
        lineLayerDefinitions.forEach(ensureLineLayer);

        updateGridLayer();
        bindLayerEvents();
    }

    function cleanup() {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        [
            ...lineLayerDefinitions.map((definition) => definition.id),
            ...fillLayerDefinitions.map((definition) => definition.id),
            gridLayerId,
        ].forEach((layerId) => {
            mapInstance.off('mouseenter', layerId, handleTileMouseEnter);
            mapInstance.off('mouseleave', layerId, handleTileMouseLeave);
            if (mapInstance.getLayer(layerId)) {
                mapInstance.removeLayer(layerId);
            }
        });

        if (mapInstance.getSource(sourceId)) {
            mapInstance.removeSource(sourceId);
        }

        if (mapInstance.getSource(activeTileSourceId)) {
            mapInstance.removeSource(activeTileSourceId);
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
            if (statsHuntersTilePopup) {
                statsHuntersTilePopup.onHide = clearActiveTileHighlight;
            }
            mapInstance.on('style.load', ensureLayers);
            mapInstance.on('moveend', updateGridLayer);
            mapInstance.on('zoomend', updateGridLayer);
            mapInstance.on('click', handleMapClick);
            ensureLayers();
        }
    });

    $effect(() => {
        const enabled = $showStatshuntersTiles;
        const apiKey = $statshuntersApiKey;

        if (enabled && apiKey.trim().length > 0) {
            void loadStatsHuntersTiles(apiKey);
        } else {
            clearActiveTileHighlight();
            statsHuntersTilePopup?.hide();
            resetStatsHuntersTiles();
        }
    });

    $effect(() => {
        $showStatshuntersTiles;
        $statsHuntersData;
        $statsHuntersVisitedTileKeys;
        activeTileHighlightData;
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
            mapInstance.off('click', handleMapClick);
        }
        if (statsHuntersTilePopup) {
            statsHuntersTilePopup.onHide = undefined;
        }
        unsubscribe();
        cleanup();
    });
</script>
