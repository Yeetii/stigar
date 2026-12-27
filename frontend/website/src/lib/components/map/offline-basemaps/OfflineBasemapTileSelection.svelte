<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import {
        estimateOfflineTileSelectionBytes,
        formatOfflineBytes,
        lngLatToOfflineSelectionTile,
        offlineTileKey,
        offlineTileSelection,
        OFFLINE_TILE_SELECTION_ZOOM,
        setOfflineTileSelectionZoomRange,
        tileToLngLat,
        toggleOfflineSelectionTile,
        finishOfflineTileSelection,
    } from '#lib/logic/offline-basemaps.js';
    import type maplibregl from 'maplibre-gl';

    const SOURCE_ID = 'offline-basemap-tile-selection';
    const FILL_LAYER_ID = 'offline-basemap-tile-selection-fill';
    const LINE_LAYER_ID = 'offline-basemap-tile-selection-line';
    const LABEL_SOURCE_ID = 'offline-basemap-tile-selection-labels';
    const LABEL_LAYER_ID = 'offline-basemap-tile-selection-labels-text';
    let zoomOptions = $derived(
        Array.from({ length: $offlineTileSelection.maxSelectableZoom + 1 }, (_, zoom) => zoom)
    );

    let mapInstance = $state<maplibregl.Map | null>(null);
    let visibleTileKey = '';
    let estimatedBytes = $derived(
        estimateOfflineTileSelectionBytes(
            $offlineTileSelection.tiles,
            $offlineTileSelection.minZoom,
            $offlineTileSelection.maxZoom
        )
    );

    function visibleTilesForMap(map: maplibregl.Map) {
        const bounds = map.getBounds();
        const nw = lngLatToOfflineSelectionTile(bounds.getWest(), bounds.getNorth());
        const se = lngLatToOfflineSelectionTile(bounds.getEast(), bounds.getSouth());
        const minX = Math.max(0, Math.min(nw.x, se.x));
        const maxX = Math.min(2 ** OFFLINE_TILE_SELECTION_ZOOM - 1, Math.max(nw.x, se.x));
        const minY = Math.max(0, Math.min(nw.y, se.y));
        const maxY = Math.min(2 ** OFFLINE_TILE_SELECTION_ZOOM - 1, Math.max(nw.y, se.y));
        const tiles: Array<{ z: number; x: number; y: number }> = [];
        for (let x = minX; x <= maxX; x += 1) {
            for (let y = minY; y <= maxY; y += 1) {
                tiles.push({ z: OFFLINE_TILE_SELECTION_ZOOM, x, y });
            }
        }
        return tiles;
    }

    function tilePolygon(tile: { z: number; x: number; y: number }) {
        const [w, n] = tileToLngLat(tile.x, tile.y, tile.z);
        const [e, s] = tileToLngLat(tile.x + 1, tile.y + 1, tile.z);
        return [
            [w, n],
            [e, n],
            [e, s],
            [w, s],
            [w, n],
        ];
    }

    function buildTileGeoJSON(): GeoJSON.FeatureCollection {
        if (!mapInstance || !$offlineTileSelection.active) {
            return { type: 'FeatureCollection', features: [] };
        }
        const selectedKeys = new Set($offlineTileSelection.tiles.map(offlineTileKey));
        return {
            type: 'FeatureCollection',
            features: visibleTilesForMap(mapInstance).map((tile) => ({
                type: 'Feature',
                properties: {
                    key: offlineTileKey(tile),
                    selected: selectedKeys.has(offlineTileKey(tile)),
                    label: `${tile.z}/${tile.x}/${tile.y}`,
                },
                geometry: {
                    type: 'Polygon',
                    coordinates: [tilePolygon(tile)],
                },
            })),
        };
    }

    function buildLabelGeoJSON(tileData: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection {
        return {
            type: 'FeatureCollection',
            features: tileData.features.map((feature) => {
                const coordinates = (feature.geometry as GeoJSON.Polygon).coordinates[0];
                const west = coordinates[0][0];
                const north = coordinates[0][1];
                const east = coordinates[2][0];
                const south = coordinates[2][1];
                return {
                    type: 'Feature',
                    properties: { label: feature.properties?.label },
                    geometry: {
                        type: 'Point',
                        coordinates: [(west + east) / 2, (north + south) / 2],
                    },
                };
            }),
        };
    }

    function addLayers(map: maplibregl.Map) {
        if (!map.getSource(SOURCE_ID)) {
            map.addSource(SOURCE_ID, { type: 'geojson', data: buildTileGeoJSON() });
        }
        if (!map.getSource(LABEL_SOURCE_ID)) {
            map.addSource(LABEL_SOURCE_ID, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
            });
        }
        if (!map.getLayer(FILL_LAYER_ID)) {
            map.addLayer({
                id: FILL_LAYER_ID,
                type: 'fill',
                source: SOURCE_ID,
                paint: {
                    'fill-color': ['case', ['==', ['get', 'selected'], true], '#38bdf8', '#64748b'],
                    'fill-opacity': ['case', ['==', ['get', 'selected'], true], 0.35, 0.08],
                },
            });
        }
        if (!map.getLayer(LINE_LAYER_ID)) {
            map.addLayer({
                id: LINE_LAYER_ID,
                type: 'line',
                source: SOURCE_ID,
                paint: {
                    'line-color': ['case', ['==', ['get', 'selected'], true], '#0ea5e9', '#94a3b8'],
                    'line-width': ['case', ['==', ['get', 'selected'], true], 2.5, 1],
                    'line-dasharray': [4, 2],
                },
            });
        }
        if (!map.getLayer(LABEL_LAYER_ID)) {
            map.addLayer({
                id: LABEL_LAYER_ID,
                type: 'symbol',
                source: LABEL_SOURCE_ID,
                layout: {
                    'text-field': ['get', 'label'],
                    'text-size': 10,
                    'text-font': ['Noto Sans Regular'],
                },
                paint: {
                    'text-color': '#ffffff',
                    'text-halo-color': '#000000',
                    'text-halo-width': 1.5,
                },
            });
        }
    }

    function removeLayers(map: maplibregl.Map) {
        [LABEL_LAYER_ID, LINE_LAYER_ID, FILL_LAYER_ID].forEach((id) => {
            if (map.getLayer(id)) map.removeLayer(id);
        });
        [LABEL_SOURCE_ID, SOURCE_ID].forEach((id) => {
            if (map.getSource(id)) map.removeSource(id);
        });
        visibleTileKey = '';
    }

    function updateData() {
        if (!mapInstance || !$offlineTileSelection.active) return;
        addLayers(mapInstance);
        const tileData = buildTileGeoJSON();
        const key = tileData.features
            .map((feature) => `${feature.properties?.key}:${feature.properties?.selected}`)
            .join(';');
        if (key === visibleTileKey) return;
        visibleTileKey = key;
        (mapInstance.getSource(SOURCE_ID) as GeoJSONSource | undefined)?.setData(tileData);
        (mapInstance.getSource(LABEL_SOURCE_ID) as GeoJSONSource | undefined)?.setData(
            buildLabelGeoJSON(tileData)
        );
    }

    function handleClick(event: maplibregl.MapMouseEvent) {
        if (!$offlineTileSelection.active) return;
        event.preventDefault();
        (event.originalEvent as MouseEvent & { __mapLayerHandled?: boolean }).__mapLayerHandled =
            true;
        toggleOfflineSelectionTile(
            lngLatToOfflineSelectionTile(event.lngLat.lng, event.lngLat.lat)
        );
    }

    const unsubscribe = map.subscribe((nextMap) => {
        if (mapInstance && mapInstance !== nextMap) {
            mapInstance.off('moveend', updateData);
            mapInstance.off('zoomend', updateData);
            mapInstance.off('click', handleClick);
            removeLayers(mapInstance);
        }
        mapInstance = nextMap;
        if (nextMap) {
            nextMap.on('moveend', updateData);
            nextMap.on('zoomend', updateData);
            nextMap.on('click', handleClick);
            updateData();
        }
    });

    onDestroy(() => {
        unsubscribe();
        if (mapInstance) {
            mapInstance.off('moveend', updateData);
            mapInstance.off('zoomend', updateData);
            mapInstance.off('click', handleClick);
            removeLayers(mapInstance);
        }
    });

    $effect(() => {
        if (!mapInstance) return;
        if ($offlineTileSelection.active) {
            updateData();
        } else {
            removeLayers(mapInstance);
        }
    });
</script>

{#if $offlineTileSelection.active}
    <div
        class="absolute left-1/2 top-14 z-40 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-end gap-2 rounded-md border bg-background/95 px-3 py-2 text-sm shadow-md backdrop-blur"
    >
        <span class="pb-1">{$offlineTileSelection.tiles.length} tiles selected</span>
        <label class="flex flex-col gap-0.5 text-xs text-muted-foreground">
            Min zoom
            <select
                class="rounded border bg-background px-2 py-1 text-sm text-foreground"
                value={$offlineTileSelection.minZoom}
                onchange={(event) =>
                    setOfflineTileSelectionZoomRange(
                        Number((event.currentTarget as HTMLSelectElement).value),
                        $offlineTileSelection.maxZoom
                    )}
            >
                {#each zoomOptions as zoom}
                    <option value={zoom}>{zoom}</option>
                {/each}
            </select>
        </label>
        <label class="flex flex-col gap-0.5 text-xs text-muted-foreground">
            Max zoom
            <select
                class="rounded border bg-background px-2 py-1 text-sm text-foreground"
                value={$offlineTileSelection.maxZoom}
                onchange={(event) =>
                    setOfflineTileSelectionZoomRange(
                        $offlineTileSelection.minZoom,
                        Number((event.currentTarget as HTMLSelectElement).value)
                    )}
            >
                {#each zoomOptions as zoom}
                    <option value={zoom}>{zoom}</option>
                {/each}
            </select>
        </label>
        <span class="pb-1 text-muted-foreground">~{formatOfflineBytes(estimatedBytes)}</span>
        <button
            class="rounded border px-2 py-1 hover:bg-accent"
            type="button"
            onclick={finishOfflineTileSelection}
            disabled={$offlineTileSelection.minZoom > $offlineTileSelection.maxZoom}>Done</button
        >
    </div>
{/if}
