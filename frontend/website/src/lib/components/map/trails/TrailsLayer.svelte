<script lang="ts">
    import { onDestroy } from 'svelte';
    import type maplibregl from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { config } from '$lib/config';
    import { settings } from '$lib/logic/settings';
    import { visitedPathIds } from '$lib/stores/visited-paths';
    import { loadHighwaysForBounds } from '$lib/components/map/highways-overlay/highways-overlay';
    import {
        HIGHWAYS_RENDER_MIN_ZOOM,
        HIGHWAYS_TILE_ZOOM,
    } from '$lib/components/map/zoom-constants';
    import {
        buildUnvisitedHighwaysFilter,
        buildVisitedHighwaysFilter,
        createVisitedHighwaysStyleDocument,
        HIGHWAYS_VECTOR_LAYER_IDS,
        HIGHWAYS_VECTOR_SOURCE_ID,
    } from './visited-highways-style';

    const styleDocument = createVisitedHighwaysStyleDocument(
        config.apiUrl,
        HIGHWAYS_RENDER_MIN_ZOOM
    );
    const layerIds = Object.values(HIGHWAYS_VECTOR_LAYER_IDS);
    const { showHighwaysOverlay, showExploredTrails } = settings;

    let cachedVisitedPathIds: Set<string> | null = null;
    let cachedShowHighwaysOverlay: boolean | null = null;
    let cachedShowExploredTrails: boolean | null = null;
    let cachedFilterKey: string | null = null;
    let attachedMap: maplibregl.Map | null = null;

    function resolveMapInstance(candidate: unknown): maplibregl.Map | null {
        if (
            candidate &&
            typeof candidate === 'object' &&
            'getZoom' in candidate &&
            typeof candidate.getZoom === 'function' &&
            'getSource' in candidate &&
            typeof candidate.getSource === 'function'
        ) {
            return candidate as maplibregl.Map;
        }

        return attachedMap ?? $map;
    }

    function setLayerVisibility(mapInstance: maplibregl.Map, layerId: string, visible: boolean) {
        if (!mapInstance.getLayer(layerId)) {
            return;
        }

        mapInstance.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
    }

    function syncFilters() {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        const visible = Boolean(
            $showHighwaysOverlay && mapInstance.getZoom() >= HIGHWAYS_RENDER_MIN_ZOOM
        );
        const visitedIds = [...$visitedPathIds].sort();
        const showVisited = $showExploredTrails && visitedIds.length > 0;
        const filterKey = JSON.stringify({ visible, showVisited, visitedIds });
        if (
            cachedVisitedPathIds === $visitedPathIds &&
            cachedShowHighwaysOverlay === $showHighwaysOverlay &&
            cachedShowExploredTrails === $showExploredTrails &&
            cachedFilterKey === filterKey
        ) {
            return;
        }

        cachedVisitedPathIds = $visitedPathIds;
        cachedShowHighwaysOverlay = $showHighwaysOverlay;
        cachedShowExploredTrails = $showExploredTrails;
        cachedFilterKey = filterKey;

        if (mapInstance.getLayer(HIGHWAYS_VECTOR_LAYER_IDS.unvisitedCasing)) {
            const unvisitedFilter = buildUnvisitedHighwaysFilter(visitedIds, showVisited);
            const visitedFilter = buildVisitedHighwaysFilter(visitedIds);
            mapInstance.setFilter(HIGHWAYS_VECTOR_LAYER_IDS.unvisitedCasing, unvisitedFilter);
            mapInstance.setFilter(HIGHWAYS_VECTOR_LAYER_IDS.unvisitedLine, unvisitedFilter);
            mapInstance.setFilter(HIGHWAYS_VECTOR_LAYER_IDS.visitedCasing, visitedFilter);
            mapInstance.setFilter(HIGHWAYS_VECTOR_LAYER_IDS.visitedLine, visitedFilter);
        }

        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.unvisitedCasing, visible);
        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.unvisitedLine, visible);
        setLayerVisibility(
            mapInstance,
            HIGHWAYS_VECTOR_LAYER_IDS.visitedCasing,
            visible && showVisited
        );
        setLayerVisibility(
            mapInstance,
            HIGHWAYS_VECTOR_LAYER_IDS.visitedLine,
            visible && showVisited
        );
    }

    function ensureLayers(mapLike: unknown = $map) {
        const mapInstance = resolveMapInstance(mapLike);
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        if (!mapInstance.getSource(HIGHWAYS_VECTOR_SOURCE_ID)) {
            mapInstance.addSource(
                HIGHWAYS_VECTOR_SOURCE_ID,
                styleDocument.sources[
                    HIGHWAYS_VECTOR_SOURCE_ID
                ] as maplibregl.VectorSourceSpecification
            );
        }

        for (const layer of styleDocument.layers) {
            if (!mapInstance.getLayer(layer.id)) {
                mapInstance.addLayer(layer, ANCHOR_LAYER_KEY.tracks);
            }
        }

        syncFilters();
    }

    function cleanup(mapLike: unknown = $map) {
        const mapInstance = resolveMapInstance(mapLike);
        if (!mapInstance) {
            return;
        }

        layerIds.forEach((layerId) => {
            if (mapInstance.getLayer(layerId)) {
                mapInstance.removeLayer(layerId);
            }
        });

        if (mapInstance.getSource(HIGHWAYS_VECTOR_SOURCE_ID)) {
            mapInstance.removeSource(HIGHWAYS_VECTOR_SOURCE_ID);
        }
    }

    function loadForCurrentViewport(mapLike: unknown = $map) {
        const mapInstance = resolveMapInstance(mapLike);
        if (!mapInstance) return;

        const zoom = mapInstance.getZoom();
        if (zoom < HIGHWAYS_TILE_ZOOM) {
            ensureLayers();
            return;
        }

        const bounds = mapInstance.getBounds().toArray();
        loadHighwaysForBounds([bounds[0] as [number, number], bounds[1] as [number, number]]);
        ensureLayers();
    }

    function detachMap(mapInstance: maplibregl.Map | null) {
        if (!mapInstance) {
            return;
        }

        mapInstance.off('style.load', ensureLayers);
        mapInstance.off('moveend', loadForCurrentViewport);
        cleanup(mapInstance);
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (attachedMap && attachedMap !== mapInstance) {
            detachMap(attachedMap);
        }

        attachedMap = mapInstance;

        if (mapInstance) {
            mapInstance.on('style.load', ensureLayers);
            mapInstance.on('moveend', loadForCurrentViewport);
            ensureLayers(mapInstance);
            loadForCurrentViewport(mapInstance);
        }
    });

    $effect(() => {
        $showHighwaysOverlay;
        $showExploredTrails;
        $visitedPathIds;
        syncFilters();
    });

    onDestroy(() => {
        detachMap(attachedMap);
        attachedMap = null;
        unsubscribe();
    });
</script>
