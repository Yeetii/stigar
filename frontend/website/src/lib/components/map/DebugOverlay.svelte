<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { get } from 'svelte/store';
    import { map } from '$lib/components/map/map';
    import { basemapDebugInfo } from '$lib/components/map/style';
    import {
        debugCountryTiles,
        debugRegionTiles,
        countryBoundariesData,
        regionBoundariesData,
        forceRefreshTile,
        visitedFillEnabled,
    } from '$lib/components/map/admin-boundaries/admin-boundaries';
    import { debugPathsTiles } from '$lib/components/map/paths-overlay/paths-overlay';
    import { debugProtectedAreasTiles } from '$lib/components/map/protected-areas/protected-areas';
    import { debugPeaksTiles } from '$lib/components/map/peaks-layer/peaks-store';
    import {
        ADMIN_BOUNDARIES_TILE_ZOOM,
        PROTECTED_AREAS_TILE_ZOOM,
        PATHS_TILE_ZOOM,
        PEAKS_TILE_ZOOM,
    } from '$lib/components/map/zoom-constants';
    import { lngLatToTileIndices } from '$lib/components/map/geo';
    import type maplibregl from 'maplibre-gl';
    import type { GeoJSONSource } from 'maplibre-gl';

    type DebugSource = 'admin' | 'admin-regions' | 'protected' | 'paths' | 'peaks';
    type TileStatus = 'loaded' | 'pending' | 'unknown';
    type DebugTile = { x: number; y: number; status: TileStatus };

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
    let activeSource = $state<DebugSource>('admin');

    let mapInstance = $state<maplibregl.Map | null>(null);
    let frameCount = 0;
    let lastFpsTick = performance.now();
    let rafId = 0;

    // Force-refresh state
    let refreshingTile = $state<string | null>(null);
    let lastRefreshResult = $state<string | null>(null);
    let pendingFlush = $state<{ tileKey: string; x: number; y: number } | null>(null);
    const ADMIN_KEY_STORAGE_KEY = 'debug-admin-key';
    function getAdminKey(): string | null {
        try {
            return localStorage.getItem(ADMIN_KEY_STORAGE_KEY);
        } catch {
            return null;
        }
    }
    function setAdminKey(key: string) {
        try {
            localStorage.setItem(ADMIN_KEY_STORAGE_KEY, key);
        } catch {
            /* ignore */
        }
    }

    function confirmFlush() {
        if (!pendingFlush) return;
        const { tileKey, x, y } = pendingFlush;
        pendingFlush = null;

        let adminKey = getAdminKey();
        if (!adminKey) {
            const key = window.prompt('Enter admin key for force-refresh:');
            if (!key) return;
            setAdminKey(key);
            adminKey = key;
        }

        refreshingTile = tileKey;
        lastRefreshResult = null;

        forceRefreshTile(4, x, y, adminKey)
            .then((fc) => {
                lastRefreshResult = `✓ ${tileKey} level 4: ${fc.features.length} features`;
                if (mapInstance) updateDebugTileData(mapInstance, getActiveTiles());
            })
            .catch((err) => {
                lastRefreshResult = `✗ ${tileKey}: ${err instanceof Error ? err.message : String(err)}`;
            })
            .finally(() => {
                refreshingTile = null;
            });
    }

    function cancelFlush() {
        pendingFlush = null;
    }

    function focusOnMount(node: HTMLElement) {
        node.focus();
    }

    const DEBUG_SOURCES: Record<DebugSource, { label: string; zoom: number }> = {
        admin: { label: 'Countries z6', zoom: ADMIN_BOUNDARIES_TILE_ZOOM },
        'admin-regions': { label: 'Regions z6', zoom: ADMIN_BOUNDARIES_TILE_ZOOM },
        protected: { label: 'Protected z8', zoom: PROTECTED_AREAS_TILE_ZOOM },
        paths: { label: 'Paths z11', zoom: PATHS_TILE_ZOOM },
        peaks: { label: 'Peaks z11', zoom: PEAKS_TILE_ZOOM },
    };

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
        if (visible && mapInstance) updateDebugTileData(mapInstance, getActiveTiles());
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

    function onStyleLoad() {
        if (visible && mapInstance) {
            addDebugLayers(mapInstance);
            updateDebugTileData(mapInstance, getActiveTiles());
        }
    }

    function onDebugTileClick(e: maplibregl.MapMouseEvent) {
        if (!visible || activeSource !== 'admin-regions' || !mapInstance) return;
        const features = mapInstance.queryRenderedFeatures(e.point, {
            layers: [DEBUG_GRID_FILL_LAYER],
        });
        if (features.length === 0) return;

        const tileKey = features[0].properties?.key as string | undefined;
        if (!tileKey) return;
        const [xStr, yStr] = tileKey.split(',');
        const x = Number(xStr);
        const y = Number(yStr);
        if (Number.isNaN(x) || Number.isNaN(y)) return;

        pendingFlush = { tileKey, x, y };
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
            mapInstance.off('style.load', onStyleLoad);
            mapInstance.off('click', onDebugTileClick);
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
            m.on('style.load', onStyleLoad);
            m.on('click', onDebugTileClick);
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
            mapInstance.off('style.load', onStyleLoad);
            mapInstance.off('click', onDebugTileClick);
            removeDebugLayers(mapInstance);
        }
    });

    // --- Debug tile grid ---
    const DEBUG_GRID_SOURCE = 'debug-tile-grid';
    const DEBUG_GRID_LINE_LAYER = 'debug-tile-grid-line';
    const DEBUG_GRID_FILL_LAYER = 'debug-tile-grid-fill';
    const DEBUG_LABEL_SOURCE = 'debug-tile-labels';
    const DEBUG_LABEL_LAYER = 'debug-tile-labels-text';
    const DEBUG_BOUNDARY_FILL_SOURCE = 'debug-boundary-fill';
    const DEBUG_BOUNDARY_FILL_LAYER = 'debug-boundary-fill-layer';

    // Limit viewport tile grid to avoid performance issues when zoomed out far.
    // When exceeded the viewport grid is skipped and only fetched tiles are shown.
    const MAX_VIEWPORT_TILES = 256;

    function tileToLngLat(x: number, y: number, z: number): [number, number] {
        const n = 2 ** z;
        const lng = (x / n) * 360 - 180;
        const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
        const lat = (latRad * 180) / Math.PI;
        return [lng, lat];
    }

    function getViewportTiles(tileZoom: number): Array<{ x: number; y: number }> {
        if (!mapInstance) return [];
        const bounds = mapInstance.getBounds();
        const sw = lngLatToTileIndices(bounds.getWest(), bounds.getSouth(), tileZoom);
        const ne = lngLatToTileIndices(bounds.getEast(), bounds.getNorth(), tileZoom);
        const xMin = Math.min(sw.x, ne.x);
        const xMax = Math.max(sw.x, ne.x);
        const yMin = Math.min(sw.y, ne.y);
        const yMax = Math.max(sw.y, ne.y);
        const total = (xMax - xMin + 1) * (yMax - yMin + 1);
        if (total > MAX_VIEWPORT_TILES) return [];
        const tiles: Array<{ x: number; y: number }> = [];
        for (let x = xMin; x <= xMax; x++) {
            for (let y = yMin; y <= yMax; y++) {
                tiles.push({ x, y });
            }
        }
        return tiles;
    }

    function getActiveTiles(): DebugTile[] {
        const tileZoom = DEBUG_SOURCES[activeSource].zoom;
        const fetchedMap = new Map<string, 'loaded' | 'pending'>();

        let storeTiles: { x: number; y: number; status: 'loaded' | 'pending' }[] = [];
        if (activeSource === 'admin') storeTiles = $debugCountryTiles;
        else if (activeSource === 'admin-regions') storeTiles = $debugRegionTiles;
        else if (activeSource === 'protected') storeTiles = $debugProtectedAreasTiles;
        else if (activeSource === 'paths') storeTiles = $debugPathsTiles;
        else if (activeSource === 'peaks') storeTiles = $debugPeaksTiles;

        for (const t of storeTiles) {
            fetchedMap.set(`${t.x},${t.y}`, t.status);
        }

        const viewport = getViewportTiles(tileZoom);
        const result: DebugTile[] = [];
        const seen = new Set<string>();

        for (const t of viewport) {
            const key = `${t.x},${t.y}`;
            seen.add(key);
            const status: TileStatus = fetchedMap.get(key) ?? 'unknown';
            result.push({ x: t.x, y: t.y, status });
        }
        // also include fetched tiles that may be outside current viewport
        for (const t of storeTiles) {
            const key = `${t.x},${t.y}`;
            if (!seen.has(key)) result.push({ x: t.x, y: t.y, status: t.status });
        }
        return result;
    }

    function buildTileGridGeoJSON(tiles: DebugTile[], tileZoom: number): GeoJSON.FeatureCollection {
        const features: GeoJSON.Feature[] = tiles.map((t) => {
            const [w, n] = tileToLngLat(t.x, t.y, tileZoom);
            const [e, s] = tileToLngLat(t.x + 1, t.y + 1, tileZoom);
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

    function buildTileLabelGeoJSON(
        tiles: DebugTile[],
        tileZoom: number
    ): GeoJSON.FeatureCollection {
        const showPointers = zoom >= 8;
        const features: GeoJSON.Feature[] = tiles.map((t) => {
            const [w, n] = tileToLngLat(t.x, t.y, tileZoom);
            const [e, s] = tileToLngLat(t.x + 1, t.y + 1, tileZoom);
            const cLng = (w + e) / 2;
            const cLat = (n + s) / 2;
            const adminTile =
                activeSource === 'admin'
                    ? $debugCountryTiles.find((tt) => tt.x === t.x && tt.y === t.y)
                    : activeSource === 'admin-regions'
                      ? $debugRegionTiles.find((tt) => tt.x === t.x && tt.y === t.y)
                      : undefined;
            const allFeatures = adminTile?.features ?? [];
            const realFeatures = allFeatures.filter((f) => f.geomType !== 'Point');
            const pointerFeatures = allFeatures.filter((f) => f.geomType === 'Point');

            const formatFeature = (f: (typeof allFeatures)[0]) => {
                const tag = f.geomType === 'Point' ? 'ptr' : f.geomType.slice(0, 4).toLowerCase();
                const shortId = f.id.replace(/^adminBoundary:\d+:/, '');
                return f.name ? `${f.name} [${tag}] ${shortId}` : `[${tag}] ${shortId}`;
            };

            const realLines = realFeatures.map(formatFeature);
            const pointerLines = showPointers ? pointerFeatures.map(formatFeature) : [];
            const pointerSummary =
                !showPointers && pointerFeatures.length > 0
                    ? `(${pointerFeatures.length} ptrs)`
                    : '';

            let label: string;
            if (t.status === 'pending') {
                label = `[${t.x},${t.y}] ⏳`;
            } else if (t.status === 'unknown') {
                label = `[${t.x},${t.y}]`;
            } else {
                const parts = [`[${t.x},${t.y}]`];
                if (realLines.length > 0) parts.push(...realLines);
                if (pointerLines.length > 0) parts.push('— ptrs —', ...pointerLines);
                if (pointerSummary) parts.push(pointerSummary);
                label = parts.join('\n');
            }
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
        if (!m.getSource(DEBUG_BOUNDARY_FILL_SOURCE)) {
            m.addSource(DEBUG_BOUNDARY_FILL_SOURCE, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
            });
        }
        if (!m.getLayer(DEBUG_BOUNDARY_FILL_LAYER)) {
            m.addLayer({
                id: DEBUG_BOUNDARY_FILL_LAYER,
                type: 'fill',
                source: DEBUG_BOUNDARY_FILL_SOURCE,
                paint: {
                    'fill-color': '#22c55e',
                    'fill-opacity': 0.2,
                },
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
                        ['==', ['get', 'status'], 'pending'],
                        'rgba(250,204,21,0.12)',
                        'rgba(148,163,184,0.06)',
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
                        ['==', ['get', 'status'], 'pending'],
                        '#facc15',
                        '#94a3b8',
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
                    'text-font': ['Noto Sans Regular', 'Arial Unicode MS Regular'],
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
        [
            DEBUG_LABEL_LAYER,
            DEBUG_GRID_LINE_LAYER,
            DEBUG_GRID_FILL_LAYER,
            DEBUG_BOUNDARY_FILL_LAYER,
        ].forEach((id) => {
            if (m.getLayer(id)) m.removeLayer(id);
        });
        [DEBUG_GRID_SOURCE, DEBUG_LABEL_SOURCE, DEBUG_BOUNDARY_FILL_SOURCE].forEach((id) => {
            if (m.getSource(id)) m.removeSource(id);
        });
    }

    function updateDebugTileData(m: maplibregl.Map, tiles: DebugTile[]) {
        const tileZoom = DEBUG_SOURCES[activeSource].zoom;
        const gridSource = m.getSource(DEBUG_GRID_SOURCE) as GeoJSONSource | undefined;
        const labelSource = m.getSource(DEBUG_LABEL_SOURCE) as GeoJSONSource | undefined;
        if (gridSource) gridSource.setData(buildTileGridGeoJSON(tiles, tileZoom));
        if (labelSource) labelSource.setData(buildTileLabelGeoJSON(tiles, tileZoom));
    }

    function updateBoundaryFillImperative(m: maplibregl.Map) {
        const source = m.getSource(DEBUG_BOUNDARY_FILL_SOURCE) as GeoJSONSource | undefined;
        if (!source) return;
        let data: GeoJSON.FeatureCollection;
        if (activeSource === 'admin') {
            data = get(countryBoundariesData);
        } else if (activeSource === 'admin-regions') {
            data = get(regionBoundariesData);
        } else {
            data = emptyFc;
        }
        if (data !== lastBoundaryFillData) {
            lastBoundaryFillData = data;
            source.setData(data);
        }
    }

    const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
    let lastBoundaryFillData: GeoJSON.FeatureCollection | null = null;

    $effect(() => {
        if (!mapInstance) return;
        if (visible) {
            addDebugLayers(mapInstance);
            updateDebugTileData(mapInstance, getActiveTiles());
            updateBoundaryFillImperative(mapInstance);
        } else {
            removeDebugLayers(mapInstance);
            lastBoundaryFillData = null;
        }
    });

    $effect(() => {
        // react to activeSource changes
        const _src = activeSource;
        if (!visible || !mapInstance) return;
        updateDebugTileData(mapInstance, getActiveTiles());
        lastBoundaryFillData = null; // force update on tab switch
        updateBoundaryFillImperative(mapInstance);
    });

    $effect(() => {
        // react to any tile store change
        const _a = $debugCountryTiles;
        const _ar = $debugRegionTiles;
        const _b = $debugProtectedAreasTiles;
        const _c = $debugPathsTiles;
        const _d = $debugPeaksTiles;
        if (!visible || !mapInstance) return;
        updateDebugTileData(mapInstance, getActiveTiles());
    });

    $effect(() => {
        // react to boundary data changes for the fill layer
        const _cd = $countryBoundariesData;
        const _rd = $regionBoundariesData;
        if (!visible || !mapInstance) return;
        updateBoundaryFillImperative(mapInstance);
    });

    // Disable visited fill layers when debug admin view is active
    $effect(() => {
        const isAdminDebug =
            visible && (activeSource === 'admin' || activeSource === 'admin-regions');
        visitedFillEnabled.set(!isAdminDebug);
    });

    function copyCenter() {
        void navigator.clipboard.writeText(`${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`);
    }

    function getTileCount(src: DebugSource) {
        if (src === 'admin') return $debugCountryTiles.length;
        if (src === 'admin-regions') return $debugRegionTiles.length;
        if (src === 'protected') return $debugProtectedAreasTiles.length;
        if (src === 'paths') return $debugPathsTiles.length;
        if (src === 'peaks') return $debugPeaksTiles.length;
        return 0;
    }

    function getLoadedCount(src: DebugSource) {
        if (src === 'admin') return $debugCountryTiles.filter((t) => t.status === 'loaded').length;
        if (src === 'admin-regions')
            return $debugRegionTiles.filter((t) => t.status === 'loaded').length;
        if (src === 'protected')
            return $debugProtectedAreasTiles.filter((t) => t.status === 'loaded').length;
        if (src === 'paths') return $debugPathsTiles.filter((t) => t.status === 'loaded').length;
        if (src === 'peaks') return $debugPeaksTiles.filter((t) => t.status === 'loaded').length;
        return 0;
    }

    function getPendingCount(src: DebugSource) {
        if (src === 'admin') return $debugCountryTiles.filter((t) => t.status === 'pending').length;
        if (src === 'admin-regions')
            return $debugRegionTiles.filter((t) => t.status === 'pending').length;
        if (src === 'protected')
            return $debugProtectedAreasTiles.filter((t) => t.status === 'pending').length;
        if (src === 'paths') return $debugPathsTiles.filter((t) => t.status === 'pending').length;
        if (src === 'peaks') return $debugPeaksTiles.filter((t) => t.status === 'pending').length;
        return 0;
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
        </div>

        <div class="mt-2 border-t border-white/20 pt-2">
            <div class="text-white/60 text-[10px] uppercase tracking-wider mb-1">Tile overlay</div>
            <div class="flex flex-wrap gap-1">
                {#each Object.entries(DEBUG_SOURCES) as [src, { label }]}
                    <button
                        class="px-1.5 py-0.5 rounded text-[10px] border {activeSource === src
                            ? 'bg-white/20 border-white/50 text-white'
                            : 'border-white/20 text-white/60 hover:text-white hover:border-white/40'}"
                        onclick={() => (activeSource = src as DebugSource)}
                    >
                        {label}
                    </button>
                {/each}
            </div>
            <div class="mt-1 text-[10px]">
                <span class="text-green-400">{getLoadedCount(activeSource)} loaded</span>
                {#if getPendingCount(activeSource) > 0}
                    <span class="text-yellow-400 ml-1">{getPendingCount(activeSource)} pending</span
                    >
                {/if}
                {#if getTileCount(activeSource) === 0}
                    <span class="text-white/40 ml-1">— no tiles fetched yet</span>
                {/if}
            </div>
            {#if activeSource === 'admin-regions'}
                <div class="mt-1 text-[10px] text-white/50">
                    Click a tile to force-refresh regions
                </div>
            {/if}
            {#if pendingFlush}
                <div class="mt-1 p-1 rounded bg-white/10 text-[10px]">
                    <div class="text-orange-300">Flush tile [{pendingFlush.tileKey}] regions?</div>
                    <div class="flex gap-1 mt-1">
                        <button
                            class="px-1.5 py-0.5 rounded bg-orange-500/80 hover:bg-orange-500 text-white"
                            onclick={confirmFlush}
                            onkeydown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    confirmFlush();
                                } else if (e.key === 'Escape') {
                                    cancelFlush();
                                }
                            }}
                            use:focusOnMount>Yes</button
                        >
                        <button
                            class="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white/70"
                            onclick={cancelFlush}>No</button
                        >
                    </div>
                </div>
            {/if}
            {#if refreshingTile}
                <div class="mt-1 text-[10px] text-yellow-300">
                    ⏳ Refreshing {refreshingTile}…
                </div>
            {/if}
            {#if lastRefreshResult}
                <div
                    class="mt-1 text-[10px] {lastRefreshResult.startsWith('✓')
                        ? 'text-green-300'
                        : 'text-red-300'}"
                >
                    {lastRefreshResult}
                </div>
            {/if}
        </div>
    </div>
{/if}
