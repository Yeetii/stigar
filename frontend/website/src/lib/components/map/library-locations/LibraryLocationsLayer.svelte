<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
    import { Waypoint } from 'gpx';
    import { MapPin } from 'lucide-static';
    import { map } from '$lib/components/map/map';
    import { library } from '$lib/logic/library';
    import { selection } from '$lib/logic/selection';
    import { waypointPopup } from '$lib/components/map/gpx-layer/gpx-layer-popup';
    import { librarySelection } from '$lib/components/file-list/library-selection';
    import { loadSVGIcon } from '$lib/utils';
    import { getSymbolKey, symbols } from '$lib/assets/symbols';

    const sourceId = 'library-locations';
    const layerId = 'library-locations';
    const layerIds = [layerId];

    function getLibraryPoiSvg(symbolKey: string | undefined, fillColor: string) {
        const symbolSvg = symbolKey ? symbols[symbolKey]?.iconSvg : undefined;

        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
            ${MapPin.replace('width="24"', 'width="48"')
                .replace('height="24"', 'height="48"')
                .replace('stroke="currentColor"', 'stroke="#0f172a"')
                .replace('stroke-width="2"', 'stroke-width="1.6"')
                .replace('fill="none"', `fill="${fillColor}"`)}
            <circle cx="24" cy="20.5" r="10.5" fill="#ffffff" stroke="#ffffff" stroke-width="2" />
            ${
                symbolSvg
                    ? symbolSvg
                          .replace('width="24"', 'width="18"')
                          .replace('height="24"', 'height="18"')
                          .replace('stroke="currentColor"', 'stroke="#0f172a"')
                          .replace('stroke-width="2"', 'stroke-width="2.8" x="15" y="11.5"')
                    : null
            }
        </svg>`;
    }

    function getIconId(location: (typeof $library.locations)[string]) {
        const symbolKey = getSymbolKey(location.waypoint.sym);
        return `library-location-${symbolKey ?? 'default'}-${location.linkedFileIds.length > 0 ? 'linked' : 'unlinked'}`;
    }

    function getFeatureCollection(): GeoJSON.FeatureCollection {
        return {
            type: 'FeatureCollection',
            features: Object.values($library.locations)
                .filter((location) => !location.hidden)
                .map((location) => ({
                    type: 'Feature',
                    geometry: {
                        type: 'Point',
                        coordinates: [
                            location.waypoint.attributes.lon,
                            location.waypoint.attributes.lat,
                        ],
                    },
                    properties: {
                        id: location.id,
                        icon: getIconId(location),
                        name: location.waypoint.name ?? 'Saved location',
                    },
                })),
        };
    }

    let locationRenderKey = $derived(
        Object.values($library.locations)
            .map((location) =>
                [
                    location.id,
                    location.hidden ? 'hidden' : 'visible',
                    location.linkedFileIds.join(','),
                    location.waypoint.sym ?? '',
                    location.waypoint.attributes.lat,
                    location.waypoint.attributes.lon,
                ].join('|')
            )
            .join('||')
    );

    function handleClick(event: MapLayerMouseEvent) {
        const locationId = String(event.features?.[0]?.properties?.id ?? '');
        const location = $library.locations[locationId];
        if (!location) {
            return;
        }

        (event.originalEvent as any).__mapLayerHandled = true;
        selection.clear();
        librarySelection.selectOnly(`location:${location.id}`);
        waypointPopup?.setItem(
            { item: new Waypoint(location.waypoint), locationId: location.id },
            { pinned: true }
        );
    }

    function handleMouseMove(event: MapLayerMouseEvent) {
        const locationId = String(event.features?.[0]?.properties?.id ?? '');
        const location = $library.locations[locationId];
        if (location) {
            waypointPopup?.setItem({
                item: new Waypoint(location.waypoint),
                locationId: location.id,
            });
        }

        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.getCanvas().style.cursor = 'pointer';
        }
    }

    function handleMouseLeave() {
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

        layerIds.forEach((layerId) => {
            if (!mapInstance.getLayer(layerId)) {
                return;
            }

            mapInstance.off('click', layerId, handleClick);
            mapInstance.off('mousemove', layerId, handleMouseMove);
            mapInstance.off('mouseleave', layerId, handleMouseLeave);

            mapInstance.on('click', layerId, handleClick);
            mapInstance.on('mousemove', layerId, handleMouseMove);
            mapInstance.on('mouseleave', layerId, handleMouseLeave);
        });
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

        const visibleLocations = Object.values($library.locations).filter(
            (location) => !location.hidden
        );
        const iconDefinitions = new Map<string, string>();

        visibleLocations.forEach((location) => {
            const symbolKey = getSymbolKey(location.waypoint.sym);
            const iconId = getIconId(location);
            if (!iconDefinitions.has(iconId)) {
                iconDefinitions.set(
                    iconId,
                    getLibraryPoiSvg(
                        symbolKey,
                        location.linkedFileIds.length > 0 ? '#0ea5e9' : '#94a3b8'
                    )
                );
            }
        });

        iconDefinitions.forEach((svg, iconId) => {
            loadSVGIcon(mapInstance, iconId, svg, 72);
        });

        if (!mapInstance.getLayer(layerId)) {
            mapInstance.addLayer({
                id: layerId,
                type: 'symbol',
                source: sourceId,
                layout: {
                    'icon-image': ['get', 'icon'],
                    'icon-size': 0.58,
                    'icon-allow-overlap': true,
                    'icon-ignore-placement': true,
                },
                paint: {
                    'icon-opacity': 1,
                },
            });
        }

        bindLayerEvents();
    }

    function cleanup() {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        layerIds.forEach((layerId) => {
            mapInstance.off('click', layerId, handleClick);
            mapInstance.off('mousemove', layerId, handleMouseMove);
            mapInstance.off('mouseleave', layerId, handleMouseLeave);

            if (mapInstance.getLayer(layerId)) {
                mapInstance.removeLayer(layerId);
            }
        });

        if (mapInstance.getSource(sourceId)) {
            mapInstance.removeSource(sourceId);
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            mapInstance.on('style.load', ensureLayers);
            ensureLayers();
        }
    });

    $effect(() => {
        locationRenderKey;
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
