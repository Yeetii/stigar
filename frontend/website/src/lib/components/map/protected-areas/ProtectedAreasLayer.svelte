<script lang="ts">
    import { onDestroy } from 'svelte';
    import type {
        ExpressionSpecification,
        GeoJSONSource,
        MapLayerMouseEvent,
        PointLike,
    } from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { settings } from '#lib/logic/settings.js';
    import {
        canLoadProtectedAreas,
        buildProtectedAreaLabelSourceData,
        loadProtectedAreasForBounds,
        protectedAreasData,
        resetProtectedAreas,
    } from './protected-areas';
    import { LABEL_BUCKET_SIZES_Z6 } from './protected-area-labels';
    import { MapPopup } from '#lib/components/map/map-popup.js';
    import {
        buildProtectedAreaVisitCandidate,
        findMatchingProtectedAreaVisit,
        getProtectedAreaOsmPath,
        protectedAreaVisitMatches,
        type ProtectedAreaPopupItem,
    } from './protected-area-poi-details';
    import { activeSession } from '#lib/stores/session-store.js';
    import { loadVisitedProtectedAreas, visitedProtectedAreas } from '#lib/stores/visited-areas.js';
    import { get } from 'svelte/store';
    import { zoomToGeometry } from '#lib/components/map/map-focus.js';
    import { PROTECTED_AREAS_UNVISITED_MIN_ZOOM } from '#lib/components/map/zoom-constants.js';

    const sourceId = 'protected-areas';
    const protectedAreaFillLayerId = 'protected-areas-fill';
    const protectedAreaLineLayerId = 'protected-areas-line';
    const natureReserveFillLayerId = 'protected-areas-nature-reserve-fill';
    const natureReserveLineLayerId = 'protected-areas-nature-reserve-line';
    const nationalParkFillLayerId = 'protected-areas-national-park-fill';
    const nationalParkLineLayerId = 'protected-areas-national-park-line';
    const labelSourceId = 'protected-areas-labels';
    const bucketLayerIds = LABEL_BUCKET_SIZES_Z6.map((_, i) => `protected-areas-label-bucket-${i}`);

    const clickableFillLayerIds = [
        protectedAreaFillLayerId,
        natureReserveFillLayerId,
        nationalParkFillLayerId,
    ] as const;

    const LABEL_TEXT_COLOR = '#1a3d1a';
    const LABEL_HALO_COLOR = 'rgba(255, 255, 255, 0.9)';
    const VISITED_FILL_OPACITY = 0.26;
    const VISITED_LINE_OPACITY = 0.95;
    const NON_VISITED_FILL_OPACITY = 0.08;
    const NON_VISITED_LINE_OPACITY = 0.45;

    const visitedFillOpacityExpression: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        1,
        ['case', ['boolean', ['get', 'visited'], false], VISITED_FILL_OPACITY, 0],
        PROTECTED_AREAS_UNVISITED_MIN_ZOOM,
        [
            'case',
            ['boolean', ['get', 'visited'], false],
            VISITED_FILL_OPACITY,
            NON_VISITED_FILL_OPACITY,
        ],
        14.5,
        0.05,
    ];

    const visitedLineOpacityExpression: ExpressionSpecification = [
        'step',
        ['zoom'],
        ['case', ['boolean', ['get', 'visited'], false], VISITED_LINE_OPACITY, 0],
        PROTECTED_AREAS_UNVISITED_MIN_ZOOM,
        [
            'case',
            ['boolean', ['get', 'visited'], false],
            VISITED_LINE_OPACITY,
            NON_VISITED_LINE_OPACITY,
        ],
    ];

    const visitedLineWidthExpression: ExpressionSpecification = [
        'case',
        ['boolean', ['get', 'visited'], false],
        2.4,
        1,
    ];

    const visitedNatureReserveLineWidthExpression: ExpressionSpecification = [
        'case',
        ['boolean', ['get', 'visited'], false],
        2.6,
        1.2,
    ];

    const visitedNationalParkLineWidthExpression: ExpressionSpecification = [
        'case',
        ['boolean', ['get', 'visited'], false],
        2.8,
        1.4,
    ];

    const showProtectedAreas = settings[
        'showProtectedAreas' as keyof typeof settings
    ] as typeof settings.showPeaks;

    let popup: MapPopup | null = null;

    function getFeatureVisitCandidate(feature: GeoJSON.Feature) {
        const properties = (feature.properties ?? {}) as Record<string, unknown>;

        return buildProtectedAreaVisitCandidate({
            areaId: properties.id ?? properties.osmId ?? feature.id,
            name: properties.name,
            areaType: properties.areaType,
            wikidata: properties.wikidata,
        });
    }

    function handleAreaClick(event: MapLayerMouseEvent) {
        if (
            (event.originalEvent as any).__mapLayerConsumed ||
            (event.originalEvent as any).__mapLayerHandled
        )
            return;
        const renderedFeatures = event.features ?? [];
        if (renderedFeatures.length === 0) return;

        const mapForQuery = $map;
        if (mapForQuery) {
            const priorityLayerIds = [
                'peaks',
                'summited-peaks',
                'races-lines-hit',
                'races-points-hit',
            ].filter((id) => mapForQuery.getLayer(id));
            if (priorityLayerIds.length > 0) {
                const delta = 8;
                const bbox: [PointLike, PointLike] = [
                    [event.point.x - delta, event.point.y - delta],
                    [event.point.x + delta, event.point.y + delta],
                ];
                const priorityFeatures = mapForQuery.queryRenderedFeatures(bbox, {
                    layers: priorityLayerIds,
                });
                if (priorityFeatures.length > 0) {
                    (event.originalEvent as any).__mapLayerConsumed = true;
                    return;
                }
            }
        }

        const items = renderedFeatures
            .map((renderedFeature) => {
                const lngLat = event.lngLat;
                const renderedProperties = (renderedFeature.properties ?? {}) as Record<
                    string,
                    unknown
                >;
                const candidate = getFeatureVisitCandidate(renderedFeature);
                const visitData = findMatchingProtectedAreaVisit(
                    get(visitedProtectedAreas),
                    candidate
                );
                const popupAreaId = visitData?.areaId ?? candidate.areaId ?? '';
                return {
                    item: {
                        _type: 'protected-area',
                        id: popupAreaId,
                        osmPath: getProtectedAreaOsmPath(popupAreaId),
                        name:
                            typeof renderedProperties.name === 'string'
                                ? renderedProperties.name
                                : undefined,
                        areaType:
                            typeof renderedProperties.areaType === 'string'
                                ? renderedProperties.areaType
                                : 'protected_area',
                        lat: lngLat.lat,
                        lon: lngLat.lng,
                        visitsCount: visitData?.timesVisited,
                        firstVisit: visitData?.dates?.[0],
                        lastVisit:
                            visitData && visitData.dates.length > 1
                                ? visitData.dates[visitData.dates.length - 1]
                                : undefined,
                        wikidata:
                            visitData?.wikidata ??
                            (typeof renderedProperties.wikidata === 'string'
                                ? renderedProperties.wikidata
                                : undefined),
                        wikimediaCommons:
                            visitData?.wikimediaCommons ??
                            (typeof renderedProperties.wikimedia_commons === 'string'
                                ? renderedProperties.wikimedia_commons
                                : undefined),
                    },
                };
            })
            .filter(Boolean) as Array<{ item: ProtectedAreaPopupItem }>;

        if (items.length === 0) return;

        const mapInstance = $map;
        if (mapInstance) {
            zoomToGeometry(mapInstance, renderedFeatures[0].geometry);
        }

        (event.originalEvent as any).__mapLayerConsumed = true;

        if (items.length === 1) {
            popup?.setItem(items[0], { pinned: true });
        } else {
            popup?.setItem({ item: items[0].item, items, itemIndex: 0 }, { pinned: true });
        }
    }

    function handleMouseEnter() {
        const mapInstance = $map;
        if (mapInstance) mapInstance.getCanvas().style.cursor = 'pointer';
    }

    function handleMouseLeave() {
        const mapInstance = $map;
        if (mapInstance) mapInstance.getCanvas().style.cursor = '';
    }

    function getVisibleData(): GeoJSON.FeatureCollection {
        if (!$showProtectedAreas) {
            return { type: 'FeatureCollection', features: [] };
        }

        return {
            ...$protectedAreasData,
            features: $protectedAreasData.features.map((feature) => ({
                ...feature,
                properties: {
                    ...(feature.properties ?? {}),
                    visited: $visitedProtectedAreas.some((area) =>
                        protectedAreaVisitMatches(area, getFeatureVisitCandidate(feature))
                    ),
                },
            })),
        };
    }

    function getVisibleLabelData(): GeoJSON.FeatureCollection<GeoJSON.Point> {
        return $showProtectedAreas
            ? buildProtectedAreaLabelSourceData($protectedAreasData)
            : { type: 'FeatureCollection', features: [] };
    }

    function loadForCurrentViewport() {
        const mapInstance = $map;
        if (!mapInstance || !$showProtectedAreas || !canLoadProtectedAreas(mapInstance.getZoom())) {
            return;
        }

        const bounds = mapInstance.getBounds().toArray();
        loadProtectedAreasForBounds([bounds[0], bounds[1]]);
    }

    function updateLabelSourceData(mapInstance: maplibregl.Map) {
        const labelSource = mapInstance.getSource(labelSourceId) as GeoJSONSource | undefined;
        if (!labelSource) {
            return;
        }

        labelSource.setData(getVisibleLabelData());
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        const source = mapInstance.getSource(sourceId) as GeoJSONSource | undefined;
        if (source) {
            source.setData(getVisibleData());
        } else {
            mapInstance.addSource(sourceId, {
                type: 'geojson',
                data: getVisibleData(),
            });
        }

        const labelSource = mapInstance.getSource(labelSourceId) as GeoJSONSource | undefined;
        if (labelSource) {
            updateLabelSourceData(mapInstance);
        } else {
            mapInstance.addSource(labelSourceId, {
                type: 'geojson',
                data: getVisibleLabelData(),
            });
        }

        // One symbol layer per size bucket: each uses a pure-camera text-size expression
        // (no feature-data in the size), so MapLibre interpolates smoothly every frame.
        // Features are routed to a bucket via their `labelBucket` property.
        LABEL_BUCKET_SIZES_Z6.forEach((bucketSizeZ6, bucketIndex) => {
            const bucketLayerId = bucketLayerIds[bucketIndex];
            if (!mapInstance.getLayer(bucketLayerId)) {
                mapInstance.addLayer(
                    {
                        id: bucketLayerId,
                        type: 'symbol',
                        source: labelSourceId,
                        minzoom: 6,
                        filter: ['==', ['get', 'labelBucket'], bucketIndex],
                        layout: {
                            'text-field': ['coalesce', ['get', 'name'], ''],
                            'text-size': [
                                'interpolate',
                                ['exponential', 2],
                                ['zoom'],
                                6,
                                bucketSizeZ6,
                                14,
                                bucketSizeZ6 * Math.pow(2, 8),
                            ],
                            'text-font': ['Noto Sans Bold'],
                            'text-anchor': 'center',
                            'text-allow-overlap': true,
                            'text-ignore-placement': true,
                            'text-optional': true,
                            'symbol-placement': 'point',
                            'text-max-width': 8,
                            'text-line-height': 1,
                            'text-rotate': ['coalesce', ['get', 'labelAngle'], 0],
                            'text-rotation-alignment': 'map',
                        },
                        paint: {
                            'text-color': LABEL_TEXT_COLOR,
                            'text-halo-color': LABEL_HALO_COLOR,
                            'text-halo-width': 2,
                            'text-halo-blur': 0.5,
                        },
                    },
                    ANCHOR_LAYER_KEY.overlays
                );
            }

            mapInstance.moveLayer(bucketLayerId, ANCHOR_LAYER_KEY.overlays);
        });

        if (!mapInstance.getLayer(protectedAreaFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: protectedAreaFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'protected_area'],
                    paint: {
                        'fill-color': '#84cc16',
                        'fill-opacity': visitedFillOpacityExpression,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(protectedAreaLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: protectedAreaLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'protected_area'],
                    paint: {
                        'line-color': '#65a30d',
                        'line-width': visitedLineWidthExpression,
                        'line-opacity': visitedLineOpacityExpression,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(natureReserveFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: natureReserveFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'nature_reserve'],
                    paint: {
                        'fill-color': '#0f766e',
                        'fill-opacity': visitedFillOpacityExpression,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(natureReserveLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: natureReserveLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'nature_reserve'],
                    paint: {
                        'line-color': '#0f766e',
                        'line-width': visitedNatureReserveLineWidthExpression,
                        'line-opacity': visitedLineOpacityExpression,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(nationalParkFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: nationalParkFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'national_park'],
                    paint: {
                        'fill-color': '#15803d',
                        'fill-opacity': visitedFillOpacityExpression,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(nationalParkLineLayerId)) {
            mapInstance.addLayer(
                {
                    id: nationalParkLineLayerId,
                    type: 'line',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'national_park'],
                    paint: {
                        'line-color': '#166534',
                        'line-width': visitedNationalParkLineWidthExpression,
                        'line-opacity': visitedLineOpacityExpression,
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

        [
            ...bucketLayerIds,
            nationalParkLineLayerId,
            nationalParkFillLayerId,
            natureReserveLineLayerId,
            natureReserveFillLayerId,
            protectedAreaLineLayerId,
            protectedAreaFillLayerId,
        ].forEach((layerId) => {
            if (mapInstance.getLayer(layerId)) {
                mapInstance.removeLayer(layerId);
            }
        });

        if (mapInstance.getSource(sourceId)) {
            mapInstance.removeSource(sourceId);
        }

        if (mapInstance.getSource(labelSourceId)) {
            mapInstance.removeSource(labelSourceId);
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            if (!popup) {
                popup = new MapPopup(mapInstance, {
                    closeButton: false,
                    focusAfterOpen: false,
                    maxWidth: undefined,
                    offset: 18,
                    hideOnMouseMove: false,
                });
            }

            for (const layerId of clickableFillLayerIds) {
                map.layerEventManager?.on('click', layerId, handleAreaClick, {
                    blockInRoutingMode: true,
                });
                map.layerEventManager?.on('mouseenter', layerId, handleMouseEnter, {
                    blockInRoutingMode: true,
                });
                map.layerEventManager?.on('mouseleave', layerId, handleMouseLeave, {
                    blockInRoutingMode: true,
                });
            }

            mapInstance.on('style.load', ensureLayers);
            mapInstance.on('moveend', loadForCurrentViewport);
            ensureLayers();
            loadForCurrentViewport();
        }
    });

    $effect(() => {
        if ($showProtectedAreas) {
            loadForCurrentViewport();
            if ($activeSession) {
                void loadVisitedProtectedAreas();
            }
        } else {
            resetProtectedAreas();
        }
    });

    $effect(() => {
        $showProtectedAreas;
        $protectedAreasData;
        $visitedProtectedAreas;
        ensureLayers();
    });

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
            mapInstance.off('moveend', loadForCurrentViewport);
        }

        for (const layerId of clickableFillLayerIds) {
            map.layerEventManager?.off('click', layerId, handleAreaClick);
            map.layerEventManager?.off('mouseenter', layerId, handleMouseEnter);
            map.layerEventManager?.off('mouseleave', layerId, handleMouseLeave);
        }

        popup?.remove();
        unsubscribe();
        cleanup();
    });
</script>
