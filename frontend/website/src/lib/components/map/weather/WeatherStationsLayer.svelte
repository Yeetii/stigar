<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { settings } from '#lib/logic/settings.js';
    import { MapPopup } from '#lib/components/map/map-popup.js';
    import { type WeatherObservation } from './weather-store';
    import { createTileFetcher } from '../tile-fetcher';

    const WEATHER_API_BASE =
        import.meta.env.PUBLIC_WEATHER_API_URL ?? 'https://func-weather-prod.azurewebsites.net/api';
    const TILE_ZOOM = 8;
    const MIN_FETCH_ZOOM = 6;

    const SOURCE_ID = 'weather-stations';
    const LAYER_IDS = {
        temperature: 'weather-stations-temperature',
        wind: 'weather-stations-wind',
        snow: 'weather-stations-snow',
        visibility: 'weather-stations-visibility',
    } as const;

    const LABEL_HALO_COLOR = 'rgba(255,255,255,0.96)';

    const { showWeatherStations } = settings;

    const stationsFetcher = createTileFetcher({
        tileZoom: TILE_ZOOM,
        getApiUrl: (x, y) => `${WEATHER_API_BASE}/observations/${TILE_ZOOM}/${x}/${y}`,
        onTileLoaded: () => {
            const source = $map?.getSource(SOURCE_ID) as GeoJSONSource | undefined;
            source?.setData(getVisibleData());
        },
    });

    let moveEndHandler: (() => void) | null = null;
    let abortController: AbortController | null = null;
    let popup: MapPopup | null = null;

    function getVisibleData(): GeoJSON.FeatureCollection {
        if (!$showWeatherStations) {
            return { type: 'FeatureCollection', features: [] };
        }
        return { type: 'FeatureCollection', features: stationsFetcher.getFeatures() };
    }

    async function updateStationsData() {
        const mapInstance = $map;
        if (!mapInstance) return;

        if (mapInstance.getZoom() < MIN_FETCH_ZOOM) return;

        const localAbort = new AbortController();
        abortController = localAbort;

        const bounds = mapInstance.getBounds();
        await stationsFetcher.ensureTilesForBoundingBox(
            {
                west: bounds.getWest(),
                south: bounds.getSouth(),
                east: bounds.getEast(),
                north: bounds.getNorth(),
            },
            localAbort.signal
        );

        if (localAbort.signal.aborted) return;

        const source = mapInstance.getSource(SOURCE_ID) as GeoJSONSource | undefined;
        source?.setData(getVisibleData());
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) return;

        const data = getVisibleData();
        const source = mapInstance.getSource(SOURCE_ID) as GeoJSONSource | undefined;
        if (source) {
            source.setData(data);
        } else {
            mapInstance.addSource(SOURCE_ID, { type: 'geojson', data });
        }

        const anchor = ANCHOR_LAYER_KEY.peaks;

        if (!mapInstance.getLayer(LAYER_IDS.temperature)) {
            mapInstance.addLayer(
                {
                    id: LAYER_IDS.temperature,
                    type: 'symbol',
                    source: SOURCE_ID,
                    minzoom: 6,
                    filter: ['has', 'temperature_c'],
                    layout: {
                        'text-field': [
                            'concat',
                            ['to-string', ['round', ['get', 'temperature_c']]],
                            '°',
                        ],
                        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 10, 13, 14, 15],
                        'text-font': ['Noto Sans Bold'],
                        'text-allow-overlap': false,
                        'text-ignore-placement': false,
                        'text-optional': true,
                    },
                    paint: {
                        'text-color': [
                            'case',
                            ['<', ['get', 'temperature_c'], 0],
                            '#2563eb',
                            '#dc2626',
                        ],
                        'text-halo-color': LABEL_HALO_COLOR,
                        'text-halo-width': 1.5,
                        'text-halo-blur': 0.3,
                    },
                },
                anchor
            );
        }

        if (!mapInstance.getLayer(LAYER_IDS.wind)) {
            mapInstance.addLayer(
                {
                    id: LAYER_IDS.wind,
                    type: 'symbol',
                    source: SOURCE_ID,
                    minzoom: 8,
                    filter: ['has', 'windSpeed_ms'],
                    layout: {
                        'text-field': [
                            'concat',
                            ['to-string', ['round', ['get', 'windSpeed_ms']]],
                            ' m/s',
                        ],
                        'text-size': 10,
                        'text-font': ['Noto Sans Regular'],
                        'text-offset': [0, 1.4],
                        'text-anchor': 'top',
                        'text-allow-overlap': false,
                        'text-optional': true,
                    },
                    paint: {
                        'text-color': '#475569',
                        'text-halo-color': LABEL_HALO_COLOR,
                        'text-halo-width': 1.2,
                        'text-halo-blur': 0.3,
                    },
                },
                anchor
            );
        }

        if (!mapInstance.getLayer(LAYER_IDS.snow)) {
            mapInstance.addLayer(
                {
                    id: LAYER_IDS.snow,
                    type: 'symbol',
                    source: SOURCE_ID,
                    minzoom: 8,
                    filter: ['>', ['coalesce', ['get', 'snowDepth_cm'], 0], 0],
                    layout: {
                        'text-field': [
                            'concat',
                            '❄ ',
                            ['to-string', ['round', ['get', 'snowDepth_cm']]],
                            ' cm',
                        ],
                        'text-size': 10,
                        'text-font': ['Noto Sans Regular'],
                        'text-offset': [0, -1.4],
                        'text-anchor': 'bottom',
                        'text-allow-overlap': false,
                        'text-optional': true,
                    },
                    paint: {
                        'text-color': '#1e40af',
                        'text-halo-color': LABEL_HALO_COLOR,
                        'text-halo-width': 1.2,
                        'text-halo-blur': 0.3,
                    },
                },
                anchor
            );
        }

        if (!mapInstance.getLayer(LAYER_IDS.visibility)) {
            mapInstance.addLayer(
                {
                    id: LAYER_IDS.visibility,
                    type: 'symbol',
                    source: SOURCE_ID,
                    minzoom: 8,
                    filter: ['all', ['has', 'visibility_m'], ['<', ['get', 'visibility_m'], 20000]],
                    layout: {
                        'text-field': [
                            'format',
                            ['step', ['get', 'visibility_m'], 'FOG ', 5000, 'HZY ', 10000, 'VIS '],
                            {
                                'text-color': [
                                    'step',
                                    ['get', 'visibility_m'],
                                    '#7c3aed',
                                    5000,
                                    '#92400e',
                                    10000,
                                    '#6b7280',
                                ],
                                'font-scale': 0.9,
                            },
                            [
                                'concat',
                                ['to-string', ['round', ['/', ['get', 'visibility_m'], 1000]]],
                                ' km',
                            ],
                            {
                                'text-color': [
                                    'step',
                                    ['get', 'visibility_m'],
                                    '#7c3aed',
                                    5000,
                                    '#92400e',
                                    10000,
                                    '#6b7280',
                                ],
                            },
                        ],
                        'text-size': 10,
                        'text-font': ['Noto Sans Regular'],
                        'text-offset': [0, 2.8],
                        'text-anchor': 'top',
                        'text-allow-overlap': false,
                        'text-optional': true,
                    },
                    paint: {
                        'text-halo-color': LABEL_HALO_COLOR,
                        'text-halo-width': 1.2,
                        'text-halo-blur': 0.3,
                    },
                },
                anchor
            );
        }

        setLayerVisibility($showWeatherStations);
    }

    function setLayerVisibility(visible: boolean) {
        const mapInstance = $map;
        if (!mapInstance) return;
        for (const id of Object.values(LAYER_IDS)) {
            if (mapInstance.getLayer(id)) {
                mapInstance.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
            }
        }
    }

    function handleStationClick(event: MapLayerMouseEvent) {
        if ((event.originalEvent as any).__mapLayerConsumed) return;
        const feature = event.features?.[0] as WeatherObservation | undefined;
        if (!feature) return;
        (event.originalEvent as any).__mapLayerConsumed = true;

        const [lng, lat] = feature.geometry.coordinates;
        const props = feature.properties;
        popup?.setItem(
            {
                item: {
                    _type: 'weather-station',
                    id: String(feature.id ?? `${lng},${lat}`),
                    name: props.name ?? null,
                    lat,
                    lon: lng,
                    elevation: props.elevation ?? null,
                    temperature_c: props.temperature_c ?? null,
                    windSpeed_ms: props.windSpeed_ms ?? null,
                    windDirection_deg: props.windDirection_deg ?? null,
                    windGustSpeed_ms: props.windGustSpeed_ms ?? null,
                    humidity_percent: props.humidity_percent ?? null,
                    snowDepth_cm: props.snowDepth_cm ?? null,
                    visibility_m: props.visibility_m ?? null,
                    fetchedAt: props.fetchedAt ?? null,
                },
            },
            { pinned: true }
        );
    }

    function handleMouseEnter() {
        const mapInstance = $map;
        if (mapInstance) mapInstance.getCanvas().style.cursor = 'pointer';
    }

    function handleMouseLeave() {
        const mapInstance = $map;
        if (mapInstance) mapInstance.getCanvas().style.cursor = '';
    }

    function cleanup() {
        const mapInstance = $map;
        if (!mapInstance) return;
        for (const id of Object.values(LAYER_IDS)) {
            if (mapInstance.getLayer(id)) mapInstance.removeLayer(id);
        }
        if (mapInstance.getSource(SOURCE_ID)) mapInstance.removeSource(SOURCE_ID);
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            if (!popup) {
                popup = new MapPopup(mapInstance, {
                    closeButton: false,
                    focusAfterOpen: false,
                    maxWidth: undefined,
                    offset: 10,
                    hideOnMouseMove: false,
                });
            }

            for (const id of Object.values(LAYER_IDS)) {
                map.layerEventManager?.on('click', id, handleStationClick, {
                    blockInRoutingMode: true,
                });
                map.layerEventManager?.on('mouseenter', id, handleMouseEnter, {
                    blockInRoutingMode: true,
                });
                map.layerEventManager?.on('mouseleave', id, handleMouseLeave, {
                    blockInRoutingMode: true,
                });
            }

            moveEndHandler = () => {
                void updateStationsData();
            };
            mapInstance.on('moveend', moveEndHandler);
            mapInstance.on('style.load', ensureLayers);
            ensureLayers();
            void updateStationsData();
        }
    });

    $effect(() => {
        ensureLayers();
    });

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
            if (moveEndHandler) mapInstance.off('moveend', moveEndHandler);
        }
        abortController?.abort();
        for (const id of Object.values(LAYER_IDS)) {
            map.layerEventManager?.off('click', id, handleStationClick);
            map.layerEventManager?.off('mouseenter', id, handleMouseEnter);
            map.layerEventManager?.off('mouseleave', id, handleMouseLeave);
        }
        popup?.remove();
        unsubscribe();
        cleanup();
        stationsFetcher.clear();
    });
</script>
