<script lang="ts">
    import { onDestroy } from 'svelte';
    import type maplibregl from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import { visitedPathIds, visitedPathVisitCounts } from '$lib/stores/visited-paths';
    import {
        registerHighwayTileProtocol,
        attachHighwaysToMap,
    } from '$lib/components/map/highways-overlay/highways-overlay';
    import { HIGHWAYS_RENDER_MIN_ZOOM } from '$lib/components/map/zoom-constants';
    import {
        buildHighwaysLineColorExpression,
        buildHighwaysNameLabelFilter,
        buildSolidHighwaysFilter,
        buildVisibleHighwaysFilter,
        createHighwaysStyleDocument,
        HIGHWAYS_VECTOR_LAYER_IDS,
        HIGHWAYS_VECTOR_SOURCE_ID,
        HIGHWAYS_VECTOR_SOURCE_LAYER,
        VISIT_COUNT_STATE_KEY,
    } from './highways-style';

    const styleDocument = createHighwaysStyleDocument(HIGHWAYS_RENDER_MIN_ZOOM);
    const layerIds = Object.values(HIGHWAYS_VECTOR_LAYER_IDS);
    const { showHighwaysOverlay, showExploredTrails } = settings;

    let detachHighways: (() => void) | null = null;
    let cachedVisitedPathIds: Set<string> | null = null;
    let cachedShowHighwaysOverlay: boolean | null = null;
    let cachedShowExploredTrails: boolean | null = null;
    // Visit count data is static (loaded once). Cache the store reference so
    // we rebuild expressions only when the reference changes, not on every
    // syncFilters call. All other change detection uses reference/value equality
    // — no sorting or JSON.stringify needed.
    let cachedVisitCounts: Map<string, number> | null = null;
    let cachedVisitedLineColor: maplibregl.ExpressionSpecification | null = null;
    let cachedBaseLineColor: maplibregl.ExpressionSpecification | null = null;
    // Track what was last pushed to MapLibre so we skip redundant setPaintProperty calls.
    let cachedAppliedLineColor: maplibregl.ExpressionSpecification | null = null;
    let attachedMap: maplibregl.Map | null = null;

    function getBasemapLabelAnchorId(mapInstance: maplibregl.Map): string | undefined {
        return mapInstance
            .getStyle()
            .layers?.find(
                (layer) =>
                    layer.type === 'symbol' &&
                    (layer.metadata as Record<string, unknown> | undefined)?.[
                        'trailscope:basemap-managed'
                    ] === true
            )?.id;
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

        if (
            cachedVisitedPathIds === $visitedPathIds &&
            cachedShowHighwaysOverlay === $showHighwaysOverlay &&
            cachedShowExploredTrails === $showExploredTrails &&
            cachedVisitCounts === $visitedPathVisitCounts
        ) {
            return;
        }

        cachedVisitedPathIds = $visitedPathIds;
        cachedShowHighwaysOverlay = $showHighwaysOverlay;
        cachedShowExploredTrails = $showExploredTrails;

        if (mapInstance.getLayer(HIGHWAYS_VECTOR_LAYER_IDS.baseCasing)) {
            // Rebuild expressions and re-set feature states only when the visit
            // count store reference changes (once at data load time).
            if ($visitedPathVisitCounts !== cachedVisitCounts) {
                cachedVisitCounts = $visitedPathVisitCounts;

                let maxVisitCount = 0;
                for (const count of $visitedPathVisitCounts.values()) {
                    if (count > maxVisitCount) maxVisitCount = count;
                }

                // Expressions are now tiny (feature-state based, not a match list).
                cachedVisitedLineColor = buildHighwaysLineColorExpression(maxVisitCount, true);
                cachedBaseLineColor = buildHighwaysLineColorExpression(0, false);
                cachedAppliedLineColor = null;

                // Push visit counts into MapLibre feature state so the paint
                // expression can read them in O(1) per feature. Done once here
                // regardless of toggle state — states persist across pan/zoom.
                for (const [osmId, count] of $visitedPathVisitCounts) {
                    mapInstance.setFeatureState(
                        {
                            source: HIGHWAYS_VECTOR_SOURCE_ID,
                            sourceLayer: HIGHWAYS_VECTOR_SOURCE_LAYER,
                            id: osmId,
                        },
                        { [VISIT_COUNT_STATE_KEY]: count }
                    );
                }
            }
            const lineColor = showVisited ? cachedVisitedLineColor! : cachedBaseLineColor!;
            if (lineColor !== cachedAppliedLineColor) {
                cachedAppliedLineColor = lineColor;
                mapInstance.setFilter(
                    HIGHWAYS_VECTOR_LAYER_IDS.baseCasing,
                    buildSolidHighwaysFilter()
                );
                mapInstance.setFilter(
                    HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
                    buildVisibleHighwaysFilter()
                );
                mapInstance.setFilter(
                    HIGHWAYS_VECTOR_LAYER_IDS.nameLabel,
                    buildHighwaysNameLabelFilter()
                );
                mapInstance.setPaintProperty(
                    HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
                    'line-color',
                    lineColor
                );
                mapInstance.setPaintProperty(
                    HIGHWAYS_VECTOR_LAYER_IDS.onewayArrow,
                    'text-color',
                    lineColor
                );
            }
        }

        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.baseCasing, visible);
        setLayerVisibility(mapInstance, HIGHWAYS_VECTOR_LAYER_IDS.baseLine, visible);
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

        for (const layer of styleDocument.layers) {
            if (!mapInstance.getLayer(layer.id)) {
                mapInstance.addLayer(layer, ANCHOR_LAYER_KEY.overlays);
            }
        }

        placeHighwayLayersBelowBasemapLabels(mapInstance);

        // Reset the sync cache so syncFilters unconditionally re-applies all
        // paint properties and visibility after layers are (re)added. Without
        // this, a style.load event resets MapLibre state but the cached values
        // match the current store values, causing syncFilters to return early.
        cachedVisitedPathIds = null;
        cachedShowHighwaysOverlay = null;
        cachedShowExploredTrails = null;
        cachedVisitCounts = null;
        cachedVisitedLineColor = null;
        cachedBaseLineColor = null;
        cachedAppliedLineColor = null;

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
        $visitedPathIds;
        $visitedPathVisitCounts;
        syncFilters();
    });

    onDestroy(() => {
        detachMap(attachedMap);
        attachedMap = null;
        unsubscribe();
    });
</script>
