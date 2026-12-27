<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
    import { Waypoint } from 'gpx';
    import { MapPin } from 'lucide-static';
    import { map } from '#lib/components/map/map.js';
    import { library } from '#lib/logic/library.js';
    import { selection } from '#lib/logic/selection.js';
    import { mapLocationContextMenuRequest } from '#lib/stores/map-location-context-menu.svelte.js';
    import { waypointPopup } from '#lib/components/map/gpx-layer/gpx-layer-popup.js';
    import { librarySelection } from '#lib/components/file-list/library-selection.js';
    import { loadSVGIcon } from '#lib/utils.js';
    import { resolveWaypointSymbol, symbols } from '#lib/assets/symbols.js';
    import { getLocationFolderColor } from '#lib/logic/library.js';

    const sourceId = 'library-locations';
    const layerId = 'library-locations';
    const layerIds = [layerId];

    function escapeSvgText(value: string): string {
        return value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function getLibraryPoiSvg(symbolValue: string | undefined, fillColor: string) {
        const resolved = resolveWaypointSymbol(symbolValue);
        const symbolSvg = resolved?.key ? symbols[resolved.key]?.iconSvg : undefined;
        const innerContent = resolved?.emoji
            ? `<text x="24" y="20.4" text-anchor="middle" dominant-baseline="middle" font-size="19" font-family="Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji, sans-serif">${escapeSvgText(
                  resolved.emoji
              )}</text>`
            : symbolSvg
                  ?.replace('width="24"', 'width="18"')
                  .replace('height="24"', 'height="18"')
                  .replace('stroke="currentColor"', 'stroke="#0f172a"')
                  .replace('stroke-width="2"', 'stroke-width="2.8" x="15" y="11.5"');

        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
            ${MapPin.replace('width="24"', 'width="48"')
                .replace('height="24"', 'height="48"')
                .replace('stroke="currentColor"', 'stroke="#0f172a"')
                .replace('stroke-width="2"', 'stroke-width="1.6"')
                .replace('fill="none"', `fill="${fillColor}"`)}
            <circle cx="24" cy="20.5" r="10.5" fill="#ffffff" stroke="${innerContent ? 'none' : '#ffffff'}" stroke-width="2" />
            ${innerContent ?? ''}
        </svg>`;
    }

    function sanitizeColorForId(color: string) {
        return color.replace('#', '');
    }

    function getLocationFillColor(location: (typeof $library.locations)[string]) {
        return (
            getLocationFolderColor($library, location.id) ??
            (location.linkedFileIds.length > 0 ? '#0ea5e9' : '#94a3b8')
        );
    }

    function getIconId(location: (typeof $library.locations)[string]) {
        const symbolId = resolveWaypointSymbol(location.waypoint.sym)?.id;
        const fillColor = getLocationFillColor(location);
        return `library-location-${symbolId ?? 'default'}-${sanitizeColorForId(fillColor)}-${location.linkedFileIds.length > 0 ? 'linked' : 'unlinked'}`;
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
                    getLocationFolderColor($library, location.id) ?? '',
                    getLocationFillColor(location),
                    location.waypoint.attributes.lat,
                    location.waypoint.attributes.lon,
                ].join('|')
            )
            .join('||')
    );

    function handleClick(event: MapLayerMouseEvent) {
        const rawFeatures = event.features ?? [];
        const items = rawFeatures
            .map((feature) => {
                const locationId = String(feature.properties?.id ?? '');
                const location = $library.locations[locationId];
                if (!location) return null;
                return {
                    item: new Waypoint(location.waypoint),
                    locationId: location.id,
                };
            })
            .filter((item): item is { item: Waypoint; locationId: string } => item !== null);

        if (items.length === 0) {
            return;
        }

        (event.originalEvent as any).__mapLayerHandled = true;

        if (event.originalEvent.shiftKey) {
            librarySelection.toggle(`location:${items[0].locationId}`);
            return;
        }

        selection.clear();
        librarySelection.selectOnly(`location:${items[0].locationId}`);

        if (items.length === 1) {
            waypointPopup?.setItem(
                { item: items[0].item, locationId: items[0].locationId },
                { pinned: true }
            );
        } else {
            waypointPopup?.setItem({ item: items[0].item, items, itemIndex: 0 }, { pinned: true });
        }
    }

    function handleContextMenu(event: MapLayerMouseEvent) {
        const locationId = String(event.features?.[0]?.properties?.id ?? '');
        if (!locationId || !$library.locations[locationId]) return;
        (event.originalEvent as any).__mapLayerHandled = true;
        librarySelection.selectOnly(`location:${locationId}`);
        mapLocationContextMenuRequest.locationId = locationId;
        mapLocationContextMenuRequest.x = event.originalEvent.clientX;
        mapLocationContextMenuRequest.y = event.originalEvent.clientY;
    }

    function handleMouseEnter() {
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
            mapInstance.off('mouseenter', layerId, handleMouseEnter);
            mapInstance.off('mouseleave', layerId, handleMouseLeave);
            mapInstance.off('contextmenu', layerId, handleContextMenu);

            mapInstance.on('click', layerId, handleClick);
            mapInstance.on('mouseenter', layerId, handleMouseEnter);
            mapInstance.on('mouseleave', layerId, handleMouseLeave);
            mapInstance.on('contextmenu', layerId, handleContextMenu);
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
            const iconId = getIconId(location);
            if (!iconDefinitions.has(iconId)) {
                iconDefinitions.set(
                    iconId,
                    getLibraryPoiSvg(location.waypoint.sym, getLocationFillColor(location))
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
            mapInstance.off('mouseenter', layerId, handleMouseEnter);
            mapInstance.off('mouseleave', layerId, handleMouseLeave);
            mapInstance.off('contextmenu', layerId, handleContextMenu);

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
