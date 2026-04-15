<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { map } from '$lib/components/map/map';
    import { basemapDebugInfo } from '$lib/components/map/style';
    import {
        debugCountryTiles,
        type DebugTileInfo,
    } from '$lib/components/map/admin-boundaries/admin-boundaries';
    import { ADMIN_BOUNDARIES_TILE_ZOOM } from '$lib/components/map/zoom-constants';
    import type maplibregl from 'maplibre-gl';
    import type { GeoJSONSource } from 'maplibre-gl';

    let visible = $state(false);
    let zoom = $state(0);
    let center = $state({ lng: 0, lat: 0 });
    let bearing = $state(0);
    let pitch = $state(0);
    let cursor = $state<{ lng: number; lat: number; x: number; y: number } | null>(null);
    let fps = $state(0);
    let renderedFeatureCount = $state(0);
    let styleLayerCount = $state(0);
    let sourceCount = $state(0);
    let pixelRatio = $state(typeof window !== 'undefined' ? window.devicePixelRatio : 1);

    let mapInstance: maplibregl.Map | null = null;
    let frameCount = 0;
    let lastFpsTick = performance.now();
    let rafId = 0;

    function updateFromMap() {
        if (!mapInstance) return;
        zoom = mapInstance.getZoom();
        const c = mapInstance.getCenter();
        center = { lng: c.lng, lat: c.lat };
        bearing = mapInstance.getBearing();
        pitch = mapInstance.getPitch();
        const style = mapInstance.getStyle();
        styleLayerCount = style?.layers?.length ?? 0;
        sourceCount = style ? Object.keys(style.sources ?? {}).length : 0;
        try {
            renderedFeatureCount = mapInstance.queryRenderedFeatures().length;
        } catch {
            renderedFeatureCount = 0;
        }
    }

    function onMove() {
        updateFromMap();
    }

    function onMouseMove(e: maplibregl.MapMouseEvent) {
        cursor = { lng: e.lngLat.lng, lat: e.lngLat.lat, x: e.point.x, y: e.point.y };
    }

    function onMouseOut() {
        cursor = null;
    }

    function tickFps() {
        frameCount++;
        const now = performance.now();
        const elapsed = now - lastFpsTick;
        if (elapsed >= 500) {
            fps = Math.round((frameCount * 1000) / elapsed);
            frameCount = 0;
            lastFpsTick = now;
        }
        rafId = requestAnimationFrame(tickFps);
    }

    function onKeyDown(e: KeyboardEvent) {
        if (e.ctrlKey && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
            e.preventDefault();
            visible = !visible;
        }
    }

    const unsubscribe = map.subscribe((m) => {
        if (mapInstance && mapInstance !== m) {
            mapInstance.off('move', onMove);
            mapInstance.off('zoom', onMove);
            mapInstance.off('rotate', onMove);
            mapInstance.off('pitch', onMove);
            mapInstance.off('render', updateFromMap);
            mapInstance.off('mousemove', onMouseMove);
            mapInstance.off('mouseout', onMouseOut);
        }
        mapInstance = m;
        if (m) {
            m.on('move', onMove);
            m.on('zoom', onMove);
            m.on('rotate', onMove);
            m.on('pitch', onMove);
            m.on('render', updateFromMap);
            m.on('mousemove', onMouseMove);
            m.on('mouseout', onMouseOut);
            updateFromMap();
        }
    });

    onMount(() => {
        window.addEventListener('keydown', onKeyDown);
        rafId = requestAnimationFrame(tickFps);
    });

    onDestroy(() => {
        window.removeEventListener('keydown', onKeyDown);
        cancelAnimationFrame(rafId);
        unsubscribe();
        if (mapInstance) {
            mapInstance.off('move', onMove);
            mapInstance.off('zoom', onMove);
            mapInstance.off('rotate', onMove);
            mapInstance.off('pitch', onMove);
            mapInstance.off('render', updateFromMap);
            mapInstance.off('mousemove', onMouseMove);
            mapInstance.off('mouseout', onMouseOut);
            removeDebugLayers(mapInstance);
        }
    });

    // --- Admin boundary debug tile grid ---
    const DEBUG_GRID_SOURCE = 'debug-admin-tile-grid';
    const DEBUG_GRID_LINE_LAYER = 'debug-admin-tile-grid-line';
    const DEBUG_GRID_FILL_LAYER = 'debug-admin-tile-grid-fill';
    const DEBUG_LABEL_SOURCE = 'debug-admin-tile-labels';
    const DEBUG_LABEL_LAYER = 'debug-admin-tile-labels-text';

    function tileToLngLat(x: number, y: number, zoom: number): [number, number] {
        const n = 2 ** zoom;
        const lng = (x / n) * 360 - 180;
        const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
        const lat = (latRad * 180) / Math.PI;
        return [lng, lat];
    }

    function buildTileGridGeoJSON(tiles: DebugTileInfo[]): GeoJSON.FeatureCollection {
        const features: GeoJSON.Feature[] = tiles.map((t) => {
            const z = ADMIN_BOUNDARIES_TILE_ZOOM;
            const [w, n] = tileToLngLat(t.x, t.y, z);
            const [e, s] = tileToLngLat(t.x + 1, t.y + 1, z);
            return {
                type: 'Feature',
                properties: {
                    key: `${t.x},${t.y}`,
                    status: t.status,
                },
                geometry: {
                    type: 'Polygon',
                    coordinates: [
                        [
                            [w, n],
                            [e, n],
                            [e, s],
                            [w, s],
                            [w, n],
                        ],
                    ],
                },
            };
        });
        return { type: 'FeatureCollection', features };
    }

    function buildTileLabelGeoJSON(tiles: DebugTileInfo[]): GeoJSON.FeatureCollection {
        const features: GeoJSON.Feature[] = tiles.map((t) => {
            const z = ADMIN_BOUNDARIES_TILE_ZOOM;
            const [w, n] = tileToLngLat(t.x, t.y, z);
            const [e, s] = tileToLngLat(t.x + 1, t.y + 1, z);
            const cLng = (w + e) / 2;
            const cLat = (n + s) / 2;
            const label =
                t.status === 'pending'
                    ? `[${t.x},${t.y}] ⏳`
                    : `[${t.x},${t.y}]\n${t.names.join('\n')}`;
            return {
                type: 'Feature',
                properties: { label },
                geometry: { type: 'Point', coordinates: [cLng, cLat] },
            };
        });
        return { type: 'FeatureCollection', features };
    }

    function addDebugLayers(m: maplibregl.Map) {
        if (!m.getSource(DEBUG_GRID_SOURCE)) {
            m.addSource(DEBUG_GRID_SOURCE, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
            });
        }
        if (!m.getSource(DEBUG_LABEL_SOURCE)) {
            m.addSource(DEBUG_LABEL_SOURCE, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
            });
        }
        if (!m.getLayer(DEBUG_GRID_FILL_LAYER)) {
            m.addLayer({
                id: DEBUG_GRID_FILL_LAYER,
                type: 'fill',
                source: DEBUG_GRID_SOURCE,
                paint: {
                    'fill-color': [
                        'case',
                        ['==', ['get', 'status'], 'loaded'],
                        'rgba(34,197,94,0.08)',
                        'rgba(250,204,21,0.12)',
                    ],
                    'fill-opacity': 1,
                },
            });
        }
        if (!m.getLayer(DEBUG_GRID_LINE_LAYER)) {
            m.addLayer({
                id: DEBUG_GRID_LINE_LAYER,
                type: 'line',
                source: DEBUG_GRID_SOURCE,
                paint: {
                    'line-color': [
                        'case',
                        ['==', ['get', 'status'], 'loaded'],
                        '#22c55e',
                        '#facc15',
                    ],
                    'line-width': 1.5,
                    'line-dasharray': [4, 2],
                },
            });
        }
        if (!m.getLayer(DEBUG_LABEL_LAYER)) {
            m.addLayer({
                id: DEBUG_LABEL_LAYER,
                type: 'symbol',
                source: DEBUG_LABEL_SOURCE,
                layout: {
                    'text-field': ['get', 'label'],
                    'text-size': 11,
                    'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
                    'text-max-width': 18,
                },
                paint: {
                    'text-color': '#ffffff',
                    'text-halo-color': '#000000',
                    'text-halo-width': 1.5,
                },
            });
        }
    }

    function removeDebugLayers(m: maplibregl.Map) {
        [DEBUG_LABEL_LAYER, DEBUG_GRID_LINE_LAYER, DEBUG_GRID_FILL_LAYER].forEach((id) => {
            if (m.getLayer(id)) m.removeLayer(id);
        });
        [DEBUG_GRID_SOURCE, DEBUG_LABEL_SOURCE].forEach((id) => {
            if (m.getSource(id)) m.removeSource(id);
        });
    }

    function updateDebugTileData(m: maplibregl.Map, tiles: DebugTileInfo[]) {
        const gridSource = m.getSource(DEBUG_GRID_SOURCE) as GeoJSONSource | undefined;
        const labelSource = m.getSource(DEBUG_LABEL_SOURCE) as GeoJSONSource | undefined;
        if (gridSource) gridSource.setData(buildTileGridGeoJSON(tiles));
        if (labelSource) labelSource.setData(buildTileLabelGeoJSON(tiles));
    }

    $effect(() => {
        if (!mapInstance) return;
        if (visible) {
            addDebugLayers(mapInstance);
            updateDebugTileData(mapInstance, $debugCountryTiles);
        } else {
            removeDebugLayers(mapInstance);
        }
    });

    $effect(() => {
        const tiles = $debugCountryTiles;
        if (!visible || !mapInstance) return;
        updateDebugTileData(mapInstance, tiles);
    });

    function copyCenter() {
        void navigator.clipboard.writeText(`${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`);
    }
</script>

{#if visible}
    <div
        class="pointer-events-auto absolute top-2 right-2 z-50 font-mono text-xs rounded-md bg-black/75 text-white p-2 shadow-lg min-w-56 select-text backdrop-blur-sm"
    >
        <div class="flex items-center justify-between mb-1 gap-2">
            <span class="font-semibold uppercase tracking-wider text-[10px] text-white/70"
                >Debug</span
            >
            <button
                class="text-white/70 hover:text-white text-[10px]"
                onclick={() => (visible = false)}
                aria-label="Close debug overlay">Ctrl+Shift+D</button
            >
        </div>
        <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
            <span class="text-white/60">zoom</span><span>{zoom.toFixed(3)}</span>
            <span class="text-white/60">center</span>
            <button class="text-left hover:underline" onclick={copyCenter} title="Copy to clipboard"
                >{center.lat.toFixed(5)}, {center.lng.toFixed(5)}</button
            >
            <span class="text-white/60">bearing</span><span>{bearing.toFixed(1)}&deg;</span>
            <span class="text-white/60">pitch</span><span>{pitch.toFixed(1)}&deg;</span>
            <span class="text-white/60">fps</span><span>{fps}</span>
            <span class="text-white/60">dpr</span><span>{pixelRatio}</span>
            <span class="text-white/60">layers</span><span>{styleLayerCount}</span>
            <span class="text-white/60">sources</span><span>{sourceCount}</span>
            <span class="text-white/60">features</span><span>{renderedFeatureCount}</span>
            <span class="text-white/60">map</span><span>{$basemapDebugInfo.selectedBasemap}</span>
            <span class="text-white/60">active map</span><span
                >{$basemapDebugInfo.activeBasemap}</span
            >
            <span class="text-white/60">country</span>
            <span>{$basemapDebugInfo.resolvedCountryCode ?? '—'}</span>
            <span class="text-white/60">cursor</span>
            <span>
                {#if cursor}
                    {cursor.lat.toFixed(5)}, {cursor.lng.toFixed(5)}
                {:else}
                    —
                {/if}
            </span>
            <span class="text-white/60">admin tiles</span>
            <span
                >{$debugCountryTiles.filter((t) => t.status === 'loaded').length} loaded / {$debugCountryTiles.filter(
                    (t) => t.status === 'pending'
                ).length} pending</span
            >
        </div>
    </div>
{/if}
