<script lang="ts">
    import { onDestroy } from 'svelte';
    import type maplibregl from 'maplibre-gl';
    import { isAerialBasemap } from '#lib/assets/layers.js';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { Tool, currentTool } from '#lib/components/toolbar/tools.js';
    import { settings } from '#lib/logic/settings.js';
    import { visitedPathIds } from '#lib/stores/visited-paths.js';
    import {
        isCyclingRoutingProfile,
        isRunningRoutingProfile,
    } from '#lib/components/toolbar/tools/routing/routing-profile-metadata.js';
    import {
        registerHighwayTileProtocol,
        attachHighwaysToMap,
    } from '#lib/components/map/highways-overlay/highways-overlay.js';
    import { HIGHWAYS_RENDER_MIN_ZOOM } from '#lib/components/map/zoom-constants.js';
    import {
        buildHighwaysBaseColorExpression,
        buildHighwaysNameLabelFilter,
        buildSolidHighwaysFilter,
        buildDashedHighwaysFilter,
        createHighwaysStyleDocument,
        HIGHWAYS_VECTOR_LAYER_IDS,
        HIGHWAYS_VECTOR_SOURCE_ID,
        HIGHWAYS_VISITED_GEOJSON_SOURCE_ID,
        buildVisitedHighwaysColorExpression,
    } from './highways-style';

    const styleDocument = createHighwaysStyleDocument(HIGHWAYS_RENDER_MIN_ZOOM);
    const layerIds = Object.values(HIGHWAYS_VECTOR_LAYER_IDS);
    const { currentBasemap, showHighwaysOverlay, showExploredTrails, routingProfile } = settings;

    let detachHighways: (() => void) | null = null;
    let cachedVisitedPathIds: Set<string> | null = null;
    let cachedVisitedPathIdsSize: number = -1;
    let cachedShowHighwaysOverlay: boolean | null = null;
    let cachedShowExploredTrails: boolean | null = null;
    let cachedCurrentBasemap: string | null = null;
    let cachedRoutingProfile: string | null = null;
    let cachedCurrentTool: Tool | null | undefined = undefined;
    let attachedMap: maplibregl.Map | null = null;

    function isBasemapManagedLayer(layer: maplibregl.LayerSpecification): boolean {
        return (
            (layer.metadata as Record<string, unknown> | undefined)?.['stigar:basemap-managed'] ===
            true
        );
    }

    function getBasemapLabelAnchorId(mapInstance: maplibregl.Map): string | undefined {
        const layers = mapInstance.getStyle().layers ?? [];
        let lastNonSymbolBasemapLayerIndex = -1;

        for (const [index, layer] of layers.entries()) {
            if (!isBasemapManagedLayer(layer)) {
                continue;
            }

            if (layer.type !== 'symbol') {
                lastNonSymbolBasemapLayerIndex = index;
            }
        }

        if (lastNonSymbolBasemapLayerIndex < 0) {
            return undefined;
        }

        return layers.slice(lastNonSymbolBasemapLayerIndex + 1).find(isBasemapManagedLayer)?.id;
    }

    function placeHighwayLayersBelowBasemapLabels(mapInstance: maplibregl.Map) {
        const basemapLabelAnchorId = getBasemapLabelAnchorId(mapInstance);
        if (!basemapLabelAnchorId) {
            return;
        }

        for (const layer of styleDocument.layers) {
            if (mapInstance.getLayer(layer.id)) {
                mapInstance.moveLayer(layer.id, basemapLabelAnchorId);
            }
        }
    }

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

        const visible = Boolean($showHighwaysOverlay);
        const showVisited = $showExploredTrails && $visitedPathIds.size > 0;
        const showHalo = visible && isAerialBasemap($currentBasemap);
        const showWinterSnowmobile =
            $routingProfile === 'winter_running' && $currentTool === Tool.ROUTING;

        if (
            cachedVisitedPathIds === $visitedPathIds &&
            cachedVisitedPathIdsSize === $visitedPathIds.size &&
            cachedShowHighwaysOverlay === $showHighwaysOverlay &&
            cachedShowExploredTrails === $showExploredTrails &&
            cachedCurrentBasemap === $currentBasemap &&
            cachedRoutingProfile === $routingProfile &&
            cachedCurrentTool === $currentTool
        ) {
            return;
        }

        cachedVisitedPathIds = $visitedPathIds;
        cachedVisitedPathIdsSize = $visitedPathIds.size;
        cachedShowHighwaysOverlay = $showHighwaysOverlay;
        cachedShowExploredTrails = $showExploredTrails;
        cachedCurrentBasemap = $currentBasemap;
        cachedRoutingProfile = $routingProfile;
        cachedCurrentTool = $currentTool;

        if (mapInstance.getLayer(HIGHWAYS_VECTOR_LAYER_IDS.baseCasing)) {
            // Base layer color: near-black when exploring so visited overlay
            // stands out; surface/type colors otherwise.
            const highlightAccessRestrictions =
                $currentTool !== Tool.ROUTING
                    ? null
                    : isCyclingRoutingProfile($routingProfile)
                      ? 'bicycle'
                      : isRunningRoutingProfile($routingProfile)
                        ? 'foot'
                        : null;
            const baseColor = buildHighwaysBaseColorExpression(
                showVisited,
                highlightAccessRestrictions,
                showWinterSnowmobile
            );
            mapInstance.setFilter(
                HIGHWAYS_VECTOR_LAYER_IDS.baseLineHalo,
                buildSolidHighwaysFilter(showWinterSnowmobile)
            );
            mapInstance.setFilter(
                HIGHWAYS_VECTOR_LAYER_IDS.baseCasing,
                buildSolidHighwaysFilter(showWinterSnowmobile)
            );
            mapInstance.setFilter(
                HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
                buildSolidHighwaysFilter(showWinterSnowmobile)
            );
            mapInstance.setFilter(
                HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashedHalo,
                buildDashedHighwaysFilter(showWinterSnowmobile)
            );
            mapInstance.setFilter(
                HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashed,
                buildDashedHighwaysFilter(showWinterSnowmobile)
            );
            mapInstance.setFilter(
                HIGHWAYS_VECTOR_LAYER_IDS.nameLabel,
                buildHighwaysNameLabelFilter()
            );
            mapInstance.setPaintProperty(
                HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
                'line-color',
                baseColor
            );
            mapInstance.setPaintProperty(
                HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashed,
                'line-color',
                baseColor
            );
            mapInstance.setPaintProperty(
                HIGHWAYS_VECTOR_LAYER_IDS.onewayArrow,
                'text-color',
                baseColor
            );
            mapInstance.setPaintProperty(
                HIGHWAYS_VECTOR_LAYER_IDS.visitedLine,
                'line-color',
                buildVisitedHighwaysColorExpression(500, highlightAccessRestrictions)
            );
        }

        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.baseLineHalo, showHalo);
        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.baseCasing, visible);
        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.baseLine, visible);
        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashedHalo, showHalo);
        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashed, visible);
        setLayerVisibility(
            mapInstance,
            HIGHWAYS_VECTOR_LAYER_IDS.visitedLine,
            visible && showVisited
        );
        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.onewayArrow, visible);
        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.nameLabel, visible);
    }

    function ensureLayers(mapLike: unknown = $map) {
        const mapInstance = resolveMapInstance(mapLike);
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        if (!mapInstance.getSource(HIGHWAYS_VECTOR_SOURCE_ID)) {
            registerHighwayTileProtocol();
            mapInstance.addSource(
                HIGHWAYS_VECTOR_SOURCE_ID,
                styleDocument.sources[
                    HIGHWAYS_VECTOR_SOURCE_ID
                ] as maplibregl.VectorSourceSpecification
            );
        }

        if (!mapInstance.getSource(HIGHWAYS_VISITED_GEOJSON_SOURCE_ID)) {
            mapInstance.addSource(
                HIGHWAYS_VISITED_GEOJSON_SOURCE_ID,
                styleDocument.sources[
                    HIGHWAYS_VISITED_GEOJSON_SOURCE_ID
                ] as maplibregl.GeoJSONSourceSpecification
            );
        }

        for (const layer of styleDocument.layers) {
            if (!mapInstance.getLayer(layer.id)) {
                mapInstance.addLayer(layer, ANCHOR_LAYER_KEY.overlays);
            }
        }

        placeHighwayLayersBelowBasemapLabels(mapInstance);

        // Reset all caches so syncFilters re-applies everything to freshly
        // added (or already-present) layers. setPaintProperty + setFilter calls
        // are cheap — no per-feature work like the old setFeatureState loop.
        cachedVisitedPathIds = null;
        cachedVisitedPathIdsSize = -1;
        cachedShowHighwaysOverlay = null;
        cachedShowExploredTrails = null;
        cachedCurrentBasemap = null;
        cachedRoutingProfile = null;
        cachedCurrentTool = undefined;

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

        if (mapInstance.getSource(HIGHWAYS_VISITED_GEOJSON_SOURCE_ID)) {
            mapInstance.removeSource(HIGHWAYS_VISITED_GEOJSON_SOURCE_ID);
        }
    }

    function detachMap(mapInstance: maplibregl.Map | null) {
        if (!mapInstance) {
            return;
        }

        mapInstance.off('style.load', ensureLayers);
        detachHighways?.();
        detachHighways = null;
        cleanup(mapInstance);
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (attachedMap && attachedMap !== mapInstance) {
            detachMap(attachedMap);
        }

        attachedMap = mapInstance;

        if (mapInstance) {
            mapInstance.on('style.load', ensureLayers);
            detachHighways = attachHighwaysToMap(mapInstance);
            ensureLayers(mapInstance);
        }
    });

    $effect(() => {
        $showHighwaysOverlay;
        $showExploredTrails;
        $currentBasemap;
        $visitedPathIds;
        $routingProfile;
        $currentTool;
        syncFilters();
    });

    onDestroy(() => {
        detachMap(attachedMap);
        attachedMap = null;
        unsubscribe();
    });
</script>
