<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { MapLayerMouseEvent, GeoJSONSource } from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import {
        canLoadProtectedAreas,
        buildProtectedAreaLabelSourceData,
        loadProtectedAreasForBounds,
        protectedAreasData,
        resetProtectedAreas,
    } from './protected-areas';
    import { MapPopup } from '$lib/components/map/map-popup';
    import type { ProtectedAreaPopupItem } from './protected-area-poi-details';
    import { visitedProtectedAreas } from './protected-area-visits';
    import { get } from 'svelte/store';
    import { zoomToGeometry } from '$lib/components/map/map-focus';

    const sourceId = 'protected-areas';
    const protectedAreaFillLayerId = 'protected-areas-fill';
    const protectedAreaLineLayerId = 'protected-areas-line';
    const natureReserveFillLayerId = 'protected-areas-nature-reserve-fill';
    const natureReserveLineLayerId = 'protected-areas-nature-reserve-line';
    const nationalParkFillLayerId = 'protected-areas-national-park-fill';
    const nationalParkLineLayerId = 'protected-areas-national-park-line';
    const labelLayerId = 'protected-areas-label';
    const labelSourceId = 'protected-areas-labels';

    const clickableFillLayerIds = [
        protectedAreaFillLayerId,
        natureReserveFillLayerId,
        nationalParkFillLayerId,
    ] as const;

    const LABEL_TEXT_COLOR = '#1a3d1a';
    const LABEL_HALO_COLOR = 'rgba(255, 255, 255, 0.9)';

    const showProtectedAreas = settings[
        'showProtectedAreas' as keyof typeof settings
    ] as typeof settings.showPeaks;

    let popup: MapPopup | null = null;

    function handleAreaClick(event: MapLayerMouseEvent) {
        const feature = event.features?.[0];
        if (!feature) return;

        const lngLat = event.lngLat;
        const properties = (feature.properties ?? {}) as Record<string, unknown>;
        const featureId = String(feature.id ?? '');

        const visitData = get(visitedProtectedAreas).find((area) => area.areaId === featureId);

        const popupItem: ProtectedAreaPopupItem = {
            _type: 'protected-area',
            id: featureId,
            name: typeof properties.name === 'string' ? properties.name : undefined,
            areaType:
                typeof properties.areaType === 'string' ? properties.areaType : 'protected_area',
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
                (typeof properties.wikidata === 'string' ? properties.wikidata : undefined),
            wikimediaCommons:
                visitData?.wikimediaCommons ??
                (typeof properties.wikimedia_commons === 'string'
                    ? properties.wikimedia_commons
                    : undefined),
        };

        const mapInstance = $map;
        if (mapInstance) {
            zoomToGeometry(mapInstance, feature.geometry);
        }

        popup?.setItem({ item: popupItem }, { pinned: true });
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
        return $showProtectedAreas
            ? $protectedAreasData
            : { type: 'FeatureCollection', features: [] };
    }

    function getVisibleLabelData(
        mapInstance: maplibregl.Map
    ): GeoJSON.FeatureCollection<GeoJSON.Point> {
        return $showProtectedAreas
            ? buildProtectedAreaLabelSourceData($protectedAreasData, mapInstance.getZoom())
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
            labelSource.setData(getVisibleLabelData(mapInstance));
        } else {
            mapInstance.addSource(labelSourceId, {
                type: 'geojson',
                data: getVisibleLabelData(mapInstance),
            });
        }

        // Keep the label layer at the very bottom of the custom stack so it behaves
        // like part of the basemap and stays beneath peaks and other interactive layers.
        if (!mapInstance.getLayer(labelLayerId)) {
            mapInstance.addLayer(
                {
                    id: labelLayerId,
                    type: 'symbol',
                    source: labelSourceId,
                    minzoom: 6,
                    layout: {
                        'text-field': ['coalesce', ['get', 'name'], ''],
                        'text-size': ['coalesce', ['get', 'labelSize'], 12],
                        'text-font': ['Noto Sans Bold'],
                        'text-anchor': 'center',
                        'text-allow-overlap': false,
                        'text-optional': true,
                        'symbol-placement': 'point',
                        'text-max-width': 20,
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

        if (mapInstance.getLayer(labelLayerId)) {
            mapInstance.moveLayer(labelLayerId, ANCHOR_LAYER_KEY.overlays);
        }

        if (!mapInstance.getLayer(protectedAreaFillLayerId)) {
            mapInstance.addLayer(
                {
                    id: protectedAreaFillLayerId,
                    type: 'fill',
                    source: sourceId,
                    filter: ['==', ['get', 'areaType'], 'protected_area'],
                    paint: {
                        'fill-color': '#84cc16',
                        'fill-opacity': 0.1,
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
                        'line-width': 1,
                        'line-opacity': 0.5,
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
                        'fill-opacity': 0.12,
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
                        'line-width': 1.2,
                        'line-opacity': 0.65,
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
                        'fill-opacity': 0.15,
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
                        'line-width': 1.4,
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

        [
            labelLayerId,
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
                map.layerEventManager?.on('click', layerId, handleAreaClick);
                map.layerEventManager?.on('mouseenter', layerId, handleMouseEnter);
                map.layerEventManager?.on('mouseleave', layerId, handleMouseLeave);
            }

            mapInstance.on('style.load', ensureLayers);
            mapInstance.on('moveend', loadForCurrentViewport);
            mapInstance.on('zoomend', ensureLayers);
            ensureLayers();
            loadForCurrentViewport();
        }
    });

    $effect(() => {
        if ($showProtectedAreas) {
            loadForCurrentViewport();
        } else {
            resetProtectedAreas();
        }
    });

    $effect(() => {
        $showProtectedAreas;
        $protectedAreasData;
        ensureLayers();
    });

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
            mapInstance.off('moveend', loadForCurrentViewport);
            mapInstance.off('zoomend', ensureLayers);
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
