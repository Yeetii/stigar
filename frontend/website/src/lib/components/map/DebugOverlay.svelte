<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { get, writable } from 'svelte/store';
    import { map } from '$lib/components/map/map';
    import { basemapDebugInfo } from '$lib/components/map/style';
    import { db } from '$lib/db';
    import {
        debugCountryTiles,
        debugRegionTiles,
        countryBoundariesData,
        regionBoundariesData,
        forceRefreshTile,
    } from '$lib/components/map/admin-boundaries/admin-boundaries';
    import {
        forceRefreshHighwayTile,
        highwayCurrentZoom,
    } from '$lib/components/map/highways-overlay/highways-overlay';
    import { getStoredHighwayTileCoordinates } from '$lib/components/map/highways-overlay/highway-tiles';
    import { adminKey } from '$lib/stores/admin-key-store';
    import { debugProtectedAreasTiles } from '$lib/components/map/protected-areas/protected-areas';
    import { debugPeaksTiles } from '$lib/components/map/peaks-layer/peaks-store';
    import {
        ADMIN_BOUNDARIES_TILE_ZOOM,
        HIGHWAYS_TILE_ZOOM,
        PROTECTED_AREAS_TILE_ZOOM,
        PEAKS_TILE_ZOOM,
    } from '$lib/components/map/zoom-constants';
    import { settings } from '$lib/logic/settings';
    import {
        HIGHWAYS_VECTOR_LAYER_IDS,
        HIGHWAYS_VECTOR_SOURCE_ID,
        HIGHWAYS_VECTOR_SOURCE_LAYER,
    } from '$lib/components/map/trails/highways-style';
    import { hasTruthySnowmobileTag } from '$lib/snowmobile';
    import * as maplibregl from 'maplibre-gl';
    import type { GeoJSONSource } from 'maplibre-gl';

    type TileStatus = 'loaded' | 'pending' | 'failed' | 'canceled' | 'unknown';
    type DebugTile = {
        z?: number;
        x: number;
        y: number;
        status: TileStatus;
        featureCount?: number;
        sourceWrittenAt?: string;
    };

    interface DebugSourceConfig {
        label: string;
        zoom?: number;
        /** Get current tiles (non-reactive snapshot via get()) */
        getTiles: () => { z?: number; x: number; y: number; status: TileStatus }[];
        /** Optional boundary fill data shown when this source is active */
        getBoundaryData?: () => GeoJSON.FeatureCollection;
        /** Optional custom label for loaded tiles. Return null for default [x,y] label. */
        formatTileLabel?: (tile: DebugTile, currentZoom: number) => string | null;
        /** Whether clicking a tile triggers force-refresh */
        canForceRefresh?: boolean;
    }

    function formatAdminTileLabel(
        store: typeof debugCountryTiles | typeof debugRegionTiles,
        tile: DebugTile,
        currentZoom: number
    ): string | null {
        const adminTile = get(store).find((tt) => tt.x === tile.x && tt.y === tile.y);
        if (!adminTile?.features?.length) return null;
        const allFeatures = adminTile.features;
        const showPointers = currentZoom >= 8;
        const realFeatures = allFeatures.filter((f) => f.geomType !== 'Point');
        const pointerFeatures = allFeatures.filter((f) => f.geomType === 'Point');

        const formatFeature = (f: (typeof allFeatures)[0]) => {
            const tag = f.geomType === 'Point' ? 'ptr' : f.geomType.slice(0, 4).toLowerCase();
            const shortId = f.id.replace(/^adminBoundary:\d+:/, '');
            return f.name ? `${f.name} [${tag}] ${shortId}` : `[${tag}] ${shortId}`;
        };

        const parts = [`[${tile.x},${tile.y}]`];
        if (realFeatures.length > 0) parts.push(...realFeatures.map(formatFeature));
        const pointerLines = showPointers ? pointerFeatures.map(formatFeature) : [];
        if (pointerLines.length > 0) parts.push('— ptrs —', ...pointerLines);
        if (!showPointers && pointerFeatures.length > 0)
            parts.push(`(${pointerFeatures.length} ptrs)`);
        return parts.join('\n');
    }

    // To add a new debug source: add entry here + add reactive case in activeStoreTiles below
    type DebugSource =
        | 'admin'
        | 'admin-regions'
        | 'protected'
        | 'highways'
        | 'peaks'
        | 'races-vector'
        | 'none';

    let visible = $state(false);
    let zoom = $state(0);
    let center = $state({ lng: 0, lat: 0 });
    let bearing = $state(0);
    let pitch = $state(0);
    let cursor = $state<{ lng: number; lat: number; x: number; y: number } | null>(null);
    let fps = $state(0);
    let renderedFeatureCount = $state(0);
    let renderedFeatureCountCapped = $state(false);
    let renderedFeatureCountExact = $state<number | null>(null);
    let renderedFeatureCountCapZoom = $state<number | null>(null);
    const RENDERED_FEATURE_COUNT_CAP = 2000;
    let styleLayerCount = $state(0);
    let sourceCount = $state(0);
    let pixelRatio = $state(typeof window !== 'undefined' ? window.devicePixelRatio : 1);
    let activeSource = $state<DebugSource>('none');
    let initializedActiveSource = false;

    let mapInstance = $state<maplibregl.Map | null>(null);
    let frameCount = 0;
    let lastFpsTick = performance.now();
    let rafId = 0;
    const racesVectorTiles = writable<
        Array<{ z: number; x: number; y: number; status: 'loaded' | 'pending' }>
    >([]);
    const racesVectorTileState = new Map<string, 'loaded' | 'pending'>();
    const highwayVectorTiles = writable<
        Array<{
            z: number;
            x: number;
            y: number;
            status: 'loaded' | 'pending' | 'failed';
            empty: boolean;
            sourceWrittenAt?: string;
        }>
    >([]);
    const highwayVectorTileState = new Map<
        string,
        { status: 'loaded' | 'pending' | 'failed'; empty: boolean; sourceWrittenAt?: string }
    >();
    let racesVectorListenersAttached = false;
    let highwayVectorListenersAttached = false;

    function sourceTileFromEvent(e: any): { z: number; x: number; y: number } | null {
        const canonical = e?.coord?.canonical ?? e?.tile?.tileID?.canonical;
        const z = canonical?.z ?? e?.coord?.overscaledZ ?? e?.coord?.z ?? e?.tile?.tileID?.z;
        const x = canonical?.x ?? e?.coord?.x ?? e?.tile?.tileID?.x;
        const y = canonical?.y ?? e?.coord?.y ?? e?.tile?.tileID?.y;
        if (typeof z !== 'number' || typeof x !== 'number' || typeof y !== 'number') return null;
        return { z, x, y };
    }

    function syncRacesVectorTilesStore() {
        racesVectorTiles.set(
            Array.from(racesVectorTileState.entries()).map(([key, status]) => {
                const [z, x, y] = key.split('/').map(Number);
                return { z, x, y, status };
            })
        );
    }

    function handleSourceDataLoading(e: any) {
        if (e?.sourceId !== 'races') return;
        const tile = sourceTileFromEvent(e);
        if (!tile) return;
        racesVectorTileState.set(`${tile.z}/${tile.x}/${tile.y}`, 'pending');
        syncRacesVectorTilesStore();
    }

    function handleSourceData(e: any) {
        if (e?.sourceId !== 'races') return;
        const tile = sourceTileFromEvent(e);
        if (!tile) return;
        racesVectorTileState.set(`${tile.z}/${tile.x}/${tile.y}`, 'loaded');
        syncRacesVectorTilesStore();
    }

    function syncHighwayVectorTilesStore() {
        highwayVectorTiles.set(
            Array.from(highwayVectorTileState.entries()).map(([key, entry]) => {
                const [z, x, y] = key.split('/').map(Number);
                return {
                    z,
                    x,
                    y,
                    status: entry.status,
                    empty: entry.empty,
                    sourceWrittenAt: entry.sourceWrittenAt,
                };
            })
        );
    }

    function setHighwayDebugTileSourceWrittenAt(
        z: number,
        x: number,
        y: number,
        sourceWrittenAt: string | undefined
    ) {
        const key = `${z}/${x}/${y}`;
        const entry = highwayVectorTileState.get(key);
        if (!entry || entry.sourceWrittenAt === sourceWrittenAt) return;

        highwayVectorTileState.set(key, {
            ...entry,
            sourceWrittenAt,
        });
        syncHighwayVectorTilesStore();
    }

    function normalizeHighwayDebugTile(z: number, x: number, y: number) {
        return getStoredHighwayTileCoordinates(z, x, y, HIGHWAYS_TILE_ZOOM);
    }

    async function hydrateHighwayDebugTileMetadata(z: number, x: number, y: number) {
        const cachedTile = await db.highwaytiles.get([z, x, y]);
        if (!cachedTile) return;

        const key = `${z}/${x}/${y}`;
        const entry = highwayVectorTileState.get(key);
        if (!entry) return;

        setHighwayDebugTileSourceWrittenAt(z, x, y, cachedTile.sourceWrittenAt);
    }

    function checkHighwayTileEmpty(z: number, x: number, y: number) {
        if (!mapInstance) return;
        const [west, north] = tileToLngLat(x, y, z);
        const [east, south] = tileToLngLat(x + 1, y + 1, z);
        const features = mapInstance.querySourceFeatures(HIGHWAYS_VECTOR_SOURCE_ID, {
            sourceLayer: HIGHWAYS_VECTOR_SOURCE_LAYER,
        });
        const hasFeature = features.some((f) => {
            const geom = f.geometry as GeoJSON.LineString | GeoJSON.MultiLineString | null;
            if (!geom) return false;
            const lines = geom.type === 'MultiLineString' ? geom.coordinates : [geom.coordinates];
            return lines.some((coords) =>
                (coords as [number, number][]).some(
                    ([lng, lat]) => lng >= west && lng <= east && lat >= south && lat <= north
                )
            );
        });
        const key = `${z}/${x}/${y}`;
        const entry = highwayVectorTileState.get(key);
        if (entry && entry.status === 'loaded' && entry.empty !== !hasFeature) {
            highwayVectorTileState.set(key, { ...entry, empty: !hasFeature });
            syncHighwayVectorTilesStore();
        }

        void hydrateHighwayDebugTileMetadata(z, x, y);
    }

    function handleHighwaySourceDataLoading(e: any) {
        if (e?.sourceId !== HIGHWAYS_VECTOR_SOURCE_ID) return;
        const tile = sourceTileFromEvent(e);
        if (!tile) return;
        const normalizedTile = normalizeHighwayDebugTile(tile.z, tile.x, tile.y);
        highwayVectorTileState.set(`${normalizedTile.z}/${normalizedTile.x}/${normalizedTile.y}`, {
            status: 'pending',
            empty: false,
        });
        syncHighwayVectorTilesStore();
    }

    function handleHighwaySourceData(e: any) {
        if (e?.sourceId !== HIGHWAYS_VECTOR_SOURCE_ID) return;
        const tile = sourceTileFromEvent(e);
        if (!tile) return;
        const normalizedTile = normalizeHighwayDebugTile(tile.z, tile.x, tile.y);
        highwayVectorTileState.set(`${normalizedTile.z}/${normalizedTile.x}/${normalizedTile.y}`, {
            status: 'loaded',
            empty: false,
        });
        syncHighwayVectorTilesStore();
        void hydrateHighwayDebugTileMetadata(normalizedTile.z, normalizedTile.x, normalizedTile.y);
        // Defer the empty-check so MapLibre has time to make features queryable.
        setTimeout(
            () => checkHighwayTileEmpty(normalizedTile.z, normalizedTile.x, normalizedTile.y),
            50
        );
    }

    function handleHighwaySourceError(e: any) {
        if (e?.sourceId !== HIGHWAYS_VECTOR_SOURCE_ID) return;
        const tile = sourceTileFromEvent(e);
        if (!tile) return;
        const normalizedTile = normalizeHighwayDebugTile(tile.z, tile.x, tile.y);
        highwayVectorTileState.set(`${normalizedTile.z}/${normalizedTile.x}/${normalizedTile.y}`, {
            status: 'failed',
            empty: false,
        });
        syncHighwayVectorTilesStore();
    }

    type RefreshResult = {
        id: number;
        message: string;
        kind: 'success' | 'error';
    };

    const REFRESH_RESULT_TTL_MS = 8000;
    const MAX_VISIBLE_REFRESH_RESULTS = 6;

    // Force-refresh state
    let refreshingTiles = $state<string[]>([]);
    let refreshResults = $state<RefreshResult[]>([]);
    let nextRefreshResultId = 1;
    const refreshResultTimeouts = new Map<number, number>();
    let pendingFlush = $state<{
        tileKey: string;
        z: number;
        x: number;
        y: number;
        source: Exclude<DebugSource, 'none'>;
        currentFeatureCount: number | null;
    } | null>(null);
    let highwayInfoPopup: maplibregl.Popup | null = null;

    function removeRefreshResult(id: number) {
        refreshResults = refreshResults.filter((result) => result.id !== id);
        const timeoutId = refreshResultTimeouts.get(id);
        if (timeoutId != null) {
            window.clearTimeout(timeoutId);
            refreshResultTimeouts.delete(id);
        }
    }

    function pushRefreshResult(message: string, kind: RefreshResult['kind']) {
        const id = nextRefreshResultId++;
        if (refreshResults.length >= MAX_VISIBLE_REFRESH_RESULTS) {
            removeRefreshResult(refreshResults[0].id);
        }

        refreshResults = [...refreshResults, { id, message, kind }];
        const timeoutId = window.setTimeout(() => removeRefreshResult(id), REFRESH_RESULT_TTL_MS);
        refreshResultTimeouts.set(id, timeoutId);
    }

    function addRefreshingTile(tileKey: string) {
        if (refreshingTiles.includes(tileKey)) return;
        refreshingTiles = [...refreshingTiles, tileKey];
    }

    function removeRefreshingTile(tileKey: string) {
        refreshingTiles = refreshingTiles.filter((key) => key !== tileKey);
    }

    function confirmFlush() {
        if (!pendingFlush) return;
        const { tileKey, z, x, y, source } = pendingFlush;
        pendingFlush = null;

        addRefreshingTile(tileKey);

        const refreshPromise = (() => {
            if (source === 'admin-regions') {
                let currentAdminKey = get(adminKey);
                if (!currentAdminKey) {
                    const key = window.prompt('Enter admin key for force-refresh:');
                    if (!key) return null;
                    adminKey.set(key);
                    currentAdminKey = key;
                }

                return forceRefreshTile(4, x, y, currentAdminKey).then((fc) => ({
                    featureCount: fc.features.length,
                    label: 'level 4',
                }));
            }

            if (source === 'highways') {
                let currentAdminKey = get(adminKey);
                if (!currentAdminKey) {
                    const key = window.prompt('Enter admin key for highway force-refresh:');
                    if (!key) return null;
                    adminKey.set(key);
                    currentAdminKey = key;
                }

                return forceRefreshHighwayTile(z, x, y, currentAdminKey).then((tile) => {
                    const snowmobileFeatureCount = tile.data.features.filter((feature) =>
                        hasTruthySnowmobileTag(feature.properties)
                    ).length;
                    setHighwayDebugTileSourceWrittenAt(z, x, y, tile.sourceWrittenAt);
                    return {
                        featureCount: tile.data.features.length,
                        snowmobileFeatureCount,
                        label: 'highways',
                    };
                });
            }

            return null;
        })();

        if (!refreshPromise) {
            removeRefreshingTile(tileKey);
            return;
        }

        refreshPromise
            .then(({ featureCount, label, snowmobileFeatureCount }) => {
                const snowmobileSuffix =
                    label === 'highways' && typeof snowmobileFeatureCount === 'number'
                        ? `, ${snowmobileFeatureCount} snowmobile-tagged feature${snowmobileFeatureCount === 1 ? '' : 's'}`
                        : '';

                pushRefreshResult(
                    `✓ ${tileKey} ${label}: ${featureCount} features${snowmobileSuffix}`,
                    'success'
                );
                refreshDebugOverlay();
            })
            .catch((err) => {
                pushRefreshResult(
                    `✗ ${tileKey}: ${err instanceof Error ? err.message : String(err)}`,
                    'error'
                );
            })
            .finally(() => {
                removeRefreshingTile(tileKey);
            });
    }

    function cancelFlush() {
        pendingFlush = null;
    }

    function focusOnMount(node: HTMLElement) {
        node.focus();
    }

    const DEBUG_SOURCES: Record<Exclude<DebugSource, 'none'>, DebugSourceConfig> = {
        admin: {
            label: 'Countries z6',
            zoom: ADMIN_BOUNDARIES_TILE_ZOOM,
            getTiles: () => get(debugCountryTiles),
            getBoundaryData: () => get(countryBoundariesData),
            formatTileLabel: (tile, z) => formatAdminTileLabel(debugCountryTiles, tile, z),
        },
        'admin-regions': {
            label: 'Regions z6',
            zoom: ADMIN_BOUNDARIES_TILE_ZOOM,
            getTiles: () => get(debugRegionTiles),
            getBoundaryData: () => get(regionBoundariesData),
            formatTileLabel: (tile, z) => formatAdminTileLabel(debugRegionTiles, tile, z),
            canForceRefresh: true,
        },
        protected: {
            label: 'Protected z8',
            zoom: PROTECTED_AREAS_TILE_ZOOM,
            getTiles: () => get(debugProtectedAreasTiles),
        },
        highways: {
            label: 'Highways',
            zoom: 12,
            getTiles: () => get(highwayVectorTiles),
            canForceRefresh: true,
        },
        peaks: {
            label: 'Peaks z11',
            zoom: PEAKS_TILE_ZOOM,
            getTiles: () => get(debugPeaksTiles),
        },
        'races-vector': {
            label: 'Races vector',
            getTiles: () => get(racesVectorTiles),
        },
    };

    // Reactive subscription to the active source's tile store.
    // $store syntax is required for reactivity — add new cases here when adding sources.
    const activeStoreTiles = $derived.by(() => {
        switch (activeSource) {
            case 'admin':
                return $debugCountryTiles;
            case 'admin-regions':
                return $debugRegionTiles;
            case 'protected':
                return $debugProtectedAreasTiles;
            case 'highways':
                return $highwayVectorTiles.filter(
                    (tile) => tile.z == null || tile.z === HIGHWAYS_TILE_ZOOM
                );
            case 'peaks':
                return $debugPeaksTiles;
            case 'races-vector':
                return $racesVectorTiles;
            case 'none':
                return [];
        }
    });

    function updateFromMap() {
        if (!mapInstance || !visible) return;
        const nextZoom = mapInstance.getZoom();
        if (
            renderedFeatureCountCapped &&
            renderedFeatureCountCapZoom != null &&
            Math.abs(nextZoom - renderedFeatureCountCapZoom) >= 0.05
        ) {
            // Resume auto counting after a meaningful zoom change.
            renderedFeatureCountCapped = false;
            renderedFeatureCountExact = null;
            renderedFeatureCountCapZoom = null;
        }
        zoom = nextZoom;
        const c = mapInstance.getCenter();
        center = { lng: c.lng, lat: c.lat };
        bearing = mapInstance.getBearing();
        pitch = mapInstance.getPitch();
        const style = mapInstance.getStyle();
        styleLayerCount = style?.layers?.length ?? 0;
        sourceCount = style ? Object.keys(style.sources ?? {}).length : 0;
    }

    let featureCountIdleCallback: ReturnType<typeof requestIdleCallback> | undefined;
    function updateRenderedFeatureCount() {
        if (!mapInstance || !visible) return;
        if (renderedFeatureCountCapped) return;
        if (featureCountIdleCallback !== undefined) cancelIdleCallback(featureCountIdleCallback);
        const m = mapInstance;
        featureCountIdleCallback = requestIdleCallback(() => {
            featureCountIdleCallback = undefined;
            try {
                const count = m.queryRenderedFeatures().length;
                if (count > RENDERED_FEATURE_COUNT_CAP) {
                    renderedFeatureCount = RENDERED_FEATURE_COUNT_CAP;
                    renderedFeatureCountCapped = true;
                    renderedFeatureCountExact = null;
                    renderedFeatureCountCapZoom = zoom;
                } else {
                    renderedFeatureCount = count;
                    renderedFeatureCountCapped = false;
                    renderedFeatureCountExact = null;
                    renderedFeatureCountCapZoom = null;
                }
            } catch {
                renderedFeatureCount = 0;
                renderedFeatureCountCapped = false;
                renderedFeatureCountExact = null;
                renderedFeatureCountCapZoom = null;
            }
        });
    }

    function countRenderedFeaturesExactly() {
        if (!mapInstance || !visible) return;
        try {
            renderedFeatureCountExact = mapInstance.queryRenderedFeatures().length;
        } catch {
            renderedFeatureCountExact = null;
        }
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
            if (visible) updateFromMap();
        }
    }

    function onStyleLoad() {
        refreshDebugOverlay();
        if (mapInstance) {
            detachHighwayDebugListeners(mapInstance);
            attachHighwayDebugListeners(mapInstance);
        }
    }

    function onDebugTileClick(e: maplibregl.MapMouseEvent) {
        if (
            !visible ||
            activeSource === 'none' ||
            !DEBUG_SOURCES[activeSource].canForceRefresh ||
            !mapInstance
        )
            return;
        const features = queryDebugTileFeaturesAtPoint(e.point);
        if (features.length === 0) return;

        const tileKey = features[0].properties?.key as string | undefined;
        if (!tileKey) return;
        const [xStr, yStr] = tileKey.split(',');
        const x = Number(xStr);
        const y = Number(yStr);
        if (Number.isNaN(x) || Number.isNaN(y)) return;
        const clickedTileZ = Number(features[0].properties?.z);
        const fallbackTileZ = activeSource === 'highways' ? $highwayCurrentZoom : undefined;
        const z = Number.isFinite(clickedTileZ) ? clickedTileZ : fallbackTileZ;
        if (typeof z !== 'number') return;
        if (activeSource === 'highways' && z !== HIGHWAYS_TILE_ZOOM) return;

        const tile = DEBUG_SOURCES[activeSource].getTiles().find((candidate) => {
            const candidateZ = 'z' in candidate ? candidate.z : undefined;
            const tileZ =
                'z' in features[0].properties ? Number(features[0].properties?.z) : undefined;
            return (
                candidate.x === x &&
                candidate.y === y &&
                (tileZ == null || candidateZ == null || candidateZ === tileZ)
            );
        });

        pendingFlush = {
            tileKey: `${z}/${x}/${y}`,
            z,
            x,
            y,
            source: activeSource as Exclude<DebugSource, 'none'>,
            currentFeatureCount:
                tile && 'featureCount' in tile && typeof tile.featureCount === 'number'
                    ? tile.featureCount
                    : tile && 'features' in tile && Array.isArray(tile.features)
                      ? tile.features.length
                      : null,
        };
    }

    function queryDebugTileFeaturesAtPoint(point: maplibregl.PointLike) {
        if (!mapInstance) return [];
        return mapInstance.queryRenderedFeatures(point, {
            layers: [DEBUG_GRID_FILL_LAYER],
        });
    }

    function formatDebugValue(value: unknown): string {
        if (value == null) return 'n/a';
        if (typeof value === 'object') return JSON.stringify(value);
        return String(value);
    }

    function buildHighwayPopupHtml(feature: maplibregl.MapGeoJSONFeature): string | null {
        const properties = feature.properties ?? {};
        const debugRows: Array<[string, unknown]> = [
            ['pathId', properties.pathId],
            ['rawFeatureId', properties.rawFeatureId],
            ['osmId', properties.osmId],
            ['informal', properties.informal],
            ['feature.id', feature.id],
        ];
        const rows = [
            ...debugRows,
            ...Object.entries(properties)
                .filter(([key]) => !['pathId', 'rawFeatureId', 'osmId', 'informal'].includes(key))
                .sort(([left], [right]) => left.localeCompare(right)),
        ]
            .filter(([, value]) => value != null && value !== '')
            .map(
                ([label, value]) =>
                    `<div class="map-popup-plain__row"><span class="map-popup-plain__label">${label}</span><span class="map-popup-plain__value map-popup-plain__value--mono">${formatDebugValue(value)}</span></div>`
            )
            .join('');

        if (!rows) return null;
        return `<div class="map-popup-plain"><div class="map-popup-plain__title">Highway</div><div class="map-popup-plain__rows">${rows}</div></div>`;
    }

    function queryHighwayFeaturesAtPoint(point: maplibregl.PointLike) {
        if (!mapInstance) return [];
        const [x, y] = Array.isArray(point) ? point : [point.x, point.y];
        const hitbox: [maplibregl.PointLike, maplibregl.PointLike] = [
            [x - 6, y - 6],
            [x + 6, y + 6],
        ];
        return mapInstance.queryRenderedFeatures(hitbox, {
            layers: Object.values(HIGHWAYS_VECTOR_LAYER_IDS),
        });
    }

    function showHighwayInfoPopup(e: maplibregl.MapMouseEvent) {
        if (!visible || activeSource !== 'highways' || !mapInstance) return;

        if (queryDebugTileFeaturesAtPoint(e.point).length > 0) {
            return;
        }

        const feature = queryHighwayFeaturesAtPoint(e.point).find(
            (candidate) =>
                candidate.properties?.pathId ||
                candidate.properties?.rawFeatureId ||
                candidate.properties?.osmId ||
                candidate.id != null
        );
        if (!feature) {
            hideHighwayInfoPopup();
            return;
        }

        const html = buildHighwayPopupHtml(feature);
        if (!html) return;

        e.preventDefault();

        highwayInfoPopup?.remove();
        highwayInfoPopup = new maplibregl.Popup({ closeButton: true, closeOnClick: false })
            .setLngLat(e.lngLat)
            .setHTML(html)
            .addTo(mapInstance);
    }

    function hideHighwayInfoPopup() {
        highwayInfoPopup?.remove();
        highwayInfoPopup = null;
    }

    function handleHighwayInfoMapClick(e: maplibregl.MapMouseEvent) {
        if (!visible || activeSource !== 'highways' || !mapInstance) {
            hideHighwayInfoPopup();
            return;
        }

        if (queryDebugTileFeaturesAtPoint(e.point).length > 0) {
            hideHighwayInfoPopup();
            return;
        }

        const feature = queryHighwayFeaturesAtPoint(e.point).find(
            (candidate) =>
                candidate.properties?.pathId ||
                candidate.properties?.rawFeatureId ||
                candidate.properties?.osmId ||
                candidate.id != null
        );

        if (!feature) {
            hideHighwayInfoPopup();
        }
    }

    function setHighwayDebugCursor() {
        if (!mapInstance || !visible || activeSource !== 'highways' || !cursor) return;
        const hasFeature = queryHighwayFeaturesAtPoint([cursor.x, cursor.y]).length > 0;
        mapInstance.getCanvas().style.cursor = hasFeature ? 'pointer' : '';
    }

    function clearHighwayDebugCursor() {
        if (!mapInstance) return;
        mapInstance.getCanvas().style.cursor = '';
    }

    function attachHighwayDebugListeners(m: maplibregl.Map) {
        m.on('mousedown', showHighwayInfoPopup);
        m.on('click', handleHighwayInfoMapClick);
        m.on('dragstart', hideHighwayInfoPopup);
        m.on('mousemove', setHighwayDebugCursor);
    }

    function detachHighwayDebugListeners(m: maplibregl.Map) {
        m.off('mousedown', showHighwayInfoPopup);
        m.off('click', handleHighwayInfoMapClick);
        m.off('dragstart', hideHighwayInfoPopup);
        m.off('mousemove', setHighwayDebugCursor);
        clearHighwayDebugCursor();
    }

    const unsubscribe = map.subscribe((m) => {
        if (mapInstance && mapInstance !== m) {
            mapInstance.off('render', updateFromMap);
            mapInstance.off('idle', updateRenderedFeatureCount);
            mapInstance.off('mousemove', onMouseMove);
            mapInstance.off('mouseout', onMouseOut);
            mapInstance.off('style.load', onStyleLoad);
            mapInstance.off('click', onDebugTileClick);
            detachHighwayDebugListeners(mapInstance);
            if (racesVectorListenersAttached) {
                mapInstance.off('sourcedataloading', handleSourceDataLoading);
                mapInstance.off('sourcedata', handleSourceData);
                racesVectorListenersAttached = false;
            }
            if (highwayVectorListenersAttached) {
                mapInstance.off('sourcedataloading', handleHighwaySourceDataLoading);
                mapInstance.off('sourcedata', handleHighwaySourceData);
                mapInstance.off('error', handleHighwaySourceError);
                highwayVectorListenersAttached = false;
            }
        }
        mapInstance = m;
        if (m) {
            m.on('render', updateFromMap);
            m.on('idle', updateRenderedFeatureCount);
            m.on('mousemove', onMouseMove);
            m.on('mouseout', onMouseOut);
            m.on('style.load', onStyleLoad);
            m.on('click', onDebugTileClick);
            attachHighwayDebugListeners(m);
            updateFromMap();
            updateRenderedFeatureCount();
        }
    });

    onMount(() => {
        window.addEventListener('keydown', onKeyDown);
        rafId = requestAnimationFrame(tickFps);
    });

    onDestroy(() => {
        window.removeEventListener('keydown', onKeyDown);
        cancelAnimationFrame(rafId);
        if (featureCountIdleCallback !== undefined) cancelIdleCallback(featureCountIdleCallback);
        for (const timeoutId of refreshResultTimeouts.values()) {
            window.clearTimeout(timeoutId);
        }
        refreshResultTimeouts.clear();
        unsubscribe();
        if (mapInstance) {
            mapInstance.off('render', updateFromMap);
            mapInstance.off('idle', updateRenderedFeatureCount);
            mapInstance.off('mousemove', onMouseMove);
            mapInstance.off('mouseout', onMouseOut);
            mapInstance.off('style.load', onStyleLoad);
            mapInstance.off('click', onDebugTileClick);
            detachHighwayDebugListeners(mapInstance);
            if (racesVectorListenersAttached) {
                mapInstance.off('sourcedataloading', handleSourceDataLoading);
                mapInstance.off('sourcedata', handleSourceData);
                racesVectorListenersAttached = false;
            }
            if (highwayVectorListenersAttached) {
                mapInstance.off('sourcedataloading', handleHighwaySourceDataLoading);
                mapInstance.off('sourcedata', handleHighwaySourceData);
                mapInstance.off('error', handleHighwaySourceError);
                highwayVectorListenersAttached = false;
            }
            removeDebugLayers(mapInstance);
        }
        highwayInfoPopup?.remove();
    });

    // --- Debug tile grid ---
    const DEBUG_GRID_SOURCE = 'debug-tile-grid';
    const DEBUG_GRID_LINE_LAYER = 'debug-tile-grid-line';
    const DEBUG_GRID_FILL_LAYER = 'debug-tile-grid-fill';
    const DEBUG_LABEL_SOURCE = 'debug-tile-labels';
    const DEBUG_LABEL_LAYER = 'debug-tile-labels-text';
    const DEBUG_BOUNDARY_FILL_SOURCE = 'debug-boundary-fill';
    const DEBUG_BOUNDARY_FILL_LAYER = 'debug-boundary-fill-layer';

    function tileToLngLat(x: number, y: number, z: number): [number, number] {
        const n = 2 ** z;
        const lng = (x / n) * 360 - 180;
        const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
        const lat = (latRad * 180) / Math.PI;
        return [lng, lat];
    }

    function getActiveTiles(): DebugTile[] {
        if (activeSource === 'none') return [];
        const tileZoom =
            activeSource === 'highways' ? $highwayCurrentZoom : DEBUG_SOURCES[activeSource].zoom;
        return activeStoreTiles.map((tile) => {
            const z =
                typeof tile === 'object' && tile && 'z' in tile && typeof tile.z === 'number'
                    ? tile.z
                    : tileZoom;
            const sourceWrittenAt =
                typeof tile === 'object' && tile && 'sourceWrittenAt' in tile
                    ? tile.sourceWrittenAt
                    : undefined;

            return {
                z,
                x: tile.x,
                y: tile.y,
                status: tile.status,
                sourceWrittenAt,
            };
        });
    }

    function applyTileCap(tiles: DebugTile[]): DebugTile[] {
        if (activeSource === 'races-vector' && tiles.length > 200) {
            return tiles.slice(0, 200);
        }
        return tiles;
    }

    function buildTileGridGeoJSON(tiles: DebugTile[], tileZoom: number): GeoJSON.FeatureCollection {
        const features: GeoJSON.Feature[] = tiles.map((t) => {
            const z = t.z ?? tileZoom;
            const [w, n] = tileToLngLat(t.x, t.y, z);
            const [e, s] = tileToLngLat(t.x + 1, t.y + 1, z);
            const isSelected =
                pendingFlush?.source === activeSource &&
                pendingFlush.z === z &&
                pendingFlush.x === t.x &&
                pendingFlush.y === t.y;
            return {
                type: 'Feature',
                properties: {
                    key: `${t.x},${t.y}`,
                    z,
                    status: t.status,
                    selected: isSelected,
                    empty: (t as any).empty ?? false,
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
        if (activeSource === 'none') return { type: 'FeatureCollection', features: [] };
        const config = DEBUG_SOURCES[activeSource];
        const features: GeoJSON.Feature[] = tiles.map((t) => {
            const z = t.z ?? tileZoom;
            const [w, n] = tileToLngLat(t.x, t.y, z);
            const [e, s] = tileToLngLat(t.x + 1, t.y + 1, z);
            const cLng = (w + e) / 2;
            const cLat = (n + s) / 2;

            let label: string;
            if (t.status === 'pending') {
                label = `[${z}/${t.x}/${t.y}] ⏳`;
            } else if (t.status === 'failed') {
                label = `[${z}/${t.x}/${t.y}] ✗`;
            } else if (t.status === 'canceled') {
                label = `[${z}/${t.x}/${t.y}] ⊘`;
            } else if (t.status === 'unknown') {
                label = `[${z}/${t.x}/${t.y}]`;
            } else {
                label = config.formatTileLabel?.(t, zoom) ?? `[${z}/${t.x}/${t.y}]`;
            }

            if (activeSource === 'highways' && t.sourceWrittenAt) {
                const timestamp = new Date(t.sourceWrittenAt);
                const formattedTimestamp = Number.isNaN(timestamp.getTime())
                    ? t.sourceWrittenAt
                    : timestamp.toLocaleString();
                label = `[${z}/${t.x}/${t.y}]\n${formattedTimestamp}`;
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
        let createdSourcesOrLayers = false;
        if (!m.getSource(DEBUG_GRID_SOURCE)) {
            m.addSource(DEBUG_GRID_SOURCE, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
            });
            createdSourcesOrLayers = true;
        }
        if (!m.getSource(DEBUG_LABEL_SOURCE)) {
            m.addSource(DEBUG_LABEL_SOURCE, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
            });
            createdSourcesOrLayers = true;
        }
        if (!m.getSource(DEBUG_BOUNDARY_FILL_SOURCE)) {
            m.addSource(DEBUG_BOUNDARY_FILL_SOURCE, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
            });
            createdSourcesOrLayers = true;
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
            createdSourcesOrLayers = true;
        }
        if (!m.getLayer(DEBUG_GRID_FILL_LAYER)) {
            m.addLayer({
                id: DEBUG_GRID_FILL_LAYER,
                type: 'fill',
                source: DEBUG_GRID_SOURCE,
                paint: {
                    'fill-color': [
                        'case',
                        ['==', ['get', 'selected'], true],
                        'rgba(251,191,36,0.28)',
                        ['==', ['get', 'status'], 'loaded'],
                        [
                            'case',
                            ['==', ['get', 'empty'], true],
                            'rgba(251,146,60,0.14)',
                            'rgba(34,197,94,0.08)',
                        ],
                        ['==', ['get', 'status'], 'canceled'],
                        'rgba(148,163,184,0.14)',
                        ['==', ['get', 'status'], 'failed'],
                        'rgba(248,113,113,0.14)',
                        ['==', ['get', 'status'], 'pending'],
                        'rgba(250,204,21,0.12)',
                        'rgba(148,163,184,0.06)',
                    ],
                    'fill-opacity': 1,
                },
            });
            createdSourcesOrLayers = true;
        }
        if (!m.getLayer(DEBUG_GRID_LINE_LAYER)) {
            m.addLayer({
                id: DEBUG_GRID_LINE_LAYER,
                type: 'line',
                source: DEBUG_GRID_SOURCE,
                paint: {
                    'line-color': [
                        'case',
                        ['==', ['get', 'selected'], true],
                        '#fbbf24',
                        ['==', ['get', 'status'], 'loaded'],
                        ['case', ['==', ['get', 'empty'], true], '#fb923c', '#22c55e'],
                        ['==', ['get', 'status'], 'canceled'],
                        '#94a3b8',
                        ['==', ['get', 'status'], 'failed'],
                        '#f87171',
                        ['==', ['get', 'status'], 'pending'],
                        '#facc15',
                        '#94a3b8',
                    ],
                    'line-width': ['case', ['==', ['get', 'selected'], true], 3, 1.5],
                    'line-dasharray': [4, 2],
                },
            });
            createdSourcesOrLayers = true;
        }
        if (!m.getLayer(DEBUG_LABEL_LAYER)) {
            m.addLayer({
                id: DEBUG_LABEL_LAYER,
                type: 'symbol',
                source: DEBUG_LABEL_SOURCE,
                layout: {
                    'text-field': ['get', 'label'],
                    'text-size': 11,
                    'text-font': ['Noto Sans Regular'],
                    'text-max-width': 18,
                },
                paint: {
                    'text-color': '#ffffff',
                    'text-halo-color': '#000000',
                    'text-halo-width': 1.5,
                },
            });
            createdSourcesOrLayers = true;
        }

        if (createdSourcesOrLayers) {
            lastDebugTileKey = '';
            lastDebugSource = '';
            lastDebugLabelEnabled = false;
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
        lastDebugTileKey = '';
        lastDebugSource = '';
        lastDebugLabelEnabled = false;
    }

    let lastDebugTileKey = '';
    let lastDebugLabelEnabled = false;
    let lastDebugSource = '';

    function buildDebugTileKey(tiles: DebugTile[]) {
        return tiles
            .map((t) => {
                const selected =
                    pendingFlush?.source === activeSource &&
                    pendingFlush.z === (t.z ?? undefined) &&
                    pendingFlush.x === t.x &&
                    pendingFlush.y === t.y;
                return `${t.z ?? ''},${t.x},${t.y},${t.status},${selected ? 1 : 0},${t.sourceWrittenAt ?? ''}`;
            })
            .join(';');
    }

    function updateDebugTileData(m: maplibregl.Map, tiles: DebugTile[]) {
        if (activeSource === 'none') {
            // Clear all data when no source is selected
            const gridSource = m.getSource(DEBUG_GRID_SOURCE) as GeoJSONSource | undefined;
            const labelSource = m.getSource(DEBUG_LABEL_SOURCE) as GeoJSONSource | undefined;
            const boundarySource = m.getSource(DEBUG_BOUNDARY_FILL_SOURCE) as
                | GeoJSONSource
                | undefined;
            if (gridSource) gridSource.setData(emptyFc);
            if (labelSource) labelSource.setData(emptyFc);
            if (boundarySource) boundarySource.setData(emptyFc);
            return;
        }

        const tileZoom =
            activeSource === 'highways' ? $highwayCurrentZoom : DEBUG_SOURCES[activeSource].zoom;
        const labelEnabled = zoom >= 5.5;
        const cappedTiles = applyTileCap(tiles);
        const currentKey = `${activeSource}|${tileZoom}|${labelEnabled ? 1 : 0}|${buildDebugTileKey(cappedTiles)}`;

        if (
            currentKey === lastDebugTileKey &&
            lastDebugSource === activeSource &&
            lastDebugLabelEnabled === labelEnabled
        ) {
            return;
        }

        lastDebugTileKey = currentKey;
        lastDebugSource = activeSource;
        lastDebugLabelEnabled = labelEnabled;

        const gridSource = m.getSource(DEBUG_GRID_SOURCE) as GeoJSONSource | undefined;
        const labelSource = m.getSource(DEBUG_LABEL_SOURCE) as GeoJSONSource | undefined;
        const boundarySource = m.getSource(DEBUG_BOUNDARY_FILL_SOURCE) as GeoJSONSource | undefined;

        if (gridSource) gridSource.setData(buildTileGridGeoJSON(cappedTiles, tileZoom ?? 0));
        if (labelSource) {
            if (!labelEnabled) {
                labelSource.setData(emptyFc);
            } else {
                labelSource.setData(buildTileLabelGeoJSON(cappedTiles, tileZoom ?? 0));
            }
        }
        if (boundarySource)
            boundarySource.setData(DEBUG_SOURCES[activeSource].getBoundaryData?.() ?? emptyFc);
    }

    const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

    function refreshDebugOverlay() {
        if (!visible || !mapInstance) return;
        addDebugLayers(mapInstance);
        updateDebugTileData(mapInstance, getActiveTiles());
    }

    $effect(() => {
        if (!mapInstance) return;
        if (visible) {
            addDebugLayers(mapInstance);
        } else {
            removeDebugLayers(mapInstance);
        }
    });

    $effect(() => {
        // Single effect: reacts to active source changes, tile store changes, and boundary data.
        // Only subscribe to boundary stores when those sources are active to avoid unnecessary re-runs.
        const _tiles = activeStoreTiles;
        const _cd =
            activeSource === 'admin' || activeSource === 'admin-regions'
                ? $countryBoundariesData
                : undefined;
        const _rd = activeSource === 'admin-regions' ? $regionBoundariesData : undefined;
        if (!visible || !mapInstance) return;
        updateDebugTileData(mapInstance, getActiveTiles());
    });

    $effect(() => {
        if (!mapInstance) return;
        if (visible && activeSource === 'races-vector' && !racesVectorListenersAttached) {
            mapInstance.on('sourcedataloading', handleSourceDataLoading);
            mapInstance.on('sourcedata', handleSourceData);
            racesVectorListenersAttached = true;
        } else if (racesVectorListenersAttached && (!visible || activeSource !== 'races-vector')) {
            mapInstance.off('sourcedataloading', handleSourceDataLoading);
            mapInstance.off('sourcedata', handleSourceData);
            racesVectorListenersAttached = false;
            racesVectorTileState.clear();
            syncRacesVectorTilesStore();
        }
    });

    $effect(() => {
        if (!mapInstance) return;
        if (visible && activeSource === 'highways' && !highwayVectorListenersAttached) {
            // Seed with tiles already loaded in MapLibre's internal cache so the
            // debug grid is populated immediately rather than only showing tiles
            // loaded after the listener is attached.
            const sourceCache = (mapInstance as any).style?.sourceCaches?.[
                HIGHWAYS_VECTOR_SOURCE_ID
            ];
            const existingTiles: Record<
                string,
                { tileID?: { canonical?: { z: number; x: number; y: number } } }
            > = sourceCache?._tiles ?? {};
            for (const tile of Object.values(existingTiles)) {
                const c = tile?.tileID?.canonical;
                if (c) {
                    const normalizedTile = normalizeHighwayDebugTile(c.z, c.x, c.y);
                    highwayVectorTileState.set(
                        `${normalizedTile.z}/${normalizedTile.x}/${normalizedTile.y}`,
                        {
                            status: 'loaded',
                            empty: false,
                        }
                    );
                }
            }
            syncHighwayVectorTilesStore();
            // Check emptiness for all seeded tiles.
            for (const tile of Object.values(existingTiles)) {
                const c = tile?.tileID?.canonical;
                if (c) {
                    const normalizedTile = normalizeHighwayDebugTile(c.z, c.x, c.y);
                    setTimeout(
                        () =>
                            checkHighwayTileEmpty(
                                normalizedTile.z,
                                normalizedTile.x,
                                normalizedTile.y
                            ),
                        50
                    );
                }
            }

            mapInstance.on('sourcedataloading', handleHighwaySourceDataLoading);
            mapInstance.on('sourcedata', handleHighwaySourceData);
            mapInstance.on('error', handleHighwaySourceError);
            highwayVectorListenersAttached = true;
        } else if (highwayVectorListenersAttached && (!visible || activeSource !== 'highways')) {
            mapInstance.off('sourcedataloading', handleHighwaySourceDataLoading);
            mapInstance.off('sourcedata', handleHighwaySourceData);
            mapInstance.off('error', handleHighwaySourceError);
            highwayVectorListenersAttached = false;
            highwayVectorTileState.clear();
            syncHighwayVectorTilesStore();
        }
    });

    const { showVisitedCountryRegionFills, debugOverlaySource } = settings;

    $effect(() => {
        const persistedSource = $debugOverlaySource;
        if (!initializedActiveSource) {
            activeSource = persistedSource;
            initializedActiveSource = true;
            return;
        }

        if (persistedSource !== activeSource) {
            debugOverlaySource.set(activeSource);
        }
    });

    let previousDebugVisible = false;
    /** Value of `showVisitedCountryRegionFills` before opening the debug overlay (session only). */
    let showVisitedFillsBeforeDebug = false;

    // While debug is open, hide visited fills via the same persisted setting as the rest of the app.
    $effect(() => {
        const wasVisible = previousDebugVisible;
        previousDebugVisible = visible;

        if (visible && !wasVisible) {
            showVisitedFillsBeforeDebug = get(showVisitedCountryRegionFills);
            if (showVisitedFillsBeforeDebug) {
                showVisitedCountryRegionFills.set(false);
            }
        } else if (!visible && wasVisible) {
            showVisitedCountryRegionFills.set(showVisitedFillsBeforeDebug);
        }
    });

    function copyCenter() {
        void navigator.clipboard.writeText(`${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`);
    }

    function toggleSourceSelection(src: Exclude<DebugSource, 'none'>) {
        activeSource = activeSource === src ? 'none' : src;
    }

    function getTileCount(src: DebugSource) {
        if (src === 'none') return 0;
        return DEBUG_SOURCES[src].getTiles().length;
    }

    function getLoadedCount(src: DebugSource) {
        if (src === 'none') return 0;
        return DEBUG_SOURCES[src].getTiles().filter((t) => t.status === 'loaded').length;
    }

    function getPendingCount(src: DebugSource) {
        if (src === 'none') return 0;
        return DEBUG_SOURCES[src].getTiles().filter((t) => t.status === 'pending').length;
    }

    function getFailedCount(src: DebugSource) {
        if (src === 'none') return 0;
        return DEBUG_SOURCES[src].getTiles().filter((t) => t.status === 'failed').length;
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
            <span class="text-white/60">features</span>
            <button
                class="text-left {renderedFeatureCountCapped
                    ? 'hover:underline text-orange-300'
                    : ''}"
                onclick={() => {
                    if (renderedFeatureCountCapped) {
                        countRenderedFeaturesExactly();
                    }
                }}
                title={renderedFeatureCountCapped
                    ? `Auto-count capped at ${RENDERED_FEATURE_COUNT_CAP}. Click for exact count.`
                    : ''}
            >
                {#if renderedFeatureCountCapped}
                    {#if renderedFeatureCountExact != null}
                        {renderedFeatureCountExact}
                    {:else}
                        {RENDERED_FEATURE_COUNT_CAP}+
                    {/if}
                {:else}
                    {renderedFeatureCount}
                {/if}
            </button>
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
                {#each Object.entries(DEBUG_SOURCES) as [src, source]}
                    {@const displayLabel =
                        src === 'highways' ? `Highways z${HIGHWAYS_TILE_ZOOM}` : source.label}
                    <button
                        class="px-1.5 py-0.5 rounded text-[10px] border {activeSource === src
                            ? 'bg-white/20 border-white/50 text-white'
                            : 'border-white/20 text-white/60 hover:text-white hover:border-white/40'}"
                        onclick={() => toggleSourceSelection(src as Exclude<DebugSource, 'none'>)}
                    >
                        {displayLabel}
                    </button>
                {/each}
            </div>
            {#if activeSource !== 'none'}
                <div class="mt-1 text-[10px]">
                    <span class="text-green-400">{getLoadedCount(activeSource)} loaded</span>
                    {#if getPendingCount(activeSource) > 0}
                        <span class="text-yellow-400 ml-1"
                            >{getPendingCount(activeSource)} pending</span
                        >
                    {/if}
                    {#if getFailedCount(activeSource) > 0}
                        <span class="text-red-400 ml-1">{getFailedCount(activeSource)} failed</span>
                    {/if}
                    {#if getTileCount(activeSource) === 0}
                        <span class="text-white/40 ml-1">— no tiles fetched yet</span>
                    {/if}
                </div>
                {#if DEBUG_SOURCES[activeSource]?.canForceRefresh}
                    <div class="mt-1 text-[10px] text-white/50">
                        Click a tile to flush and refetch
                    </div>
                {/if}
            {/if}
            {#if pendingFlush}
                <div class="mt-1 p-1 rounded bg-white/10 text-[10px]">
                    <div class="text-orange-300">
                        Flush tile [{pendingFlush.tileKey}] {pendingFlush.source === 'highways'
                            ? 'highways'
                            : 'regions'}?
                    </div>
                    {#if pendingFlush.currentFeatureCount != null}
                        <div class="mt-0.5 text-white/60">
                            Current features: {pendingFlush.currentFeatureCount}
                        </div>
                    {/if}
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
            {#if refreshingTiles.length > 0}
                <div class="mt-1 space-y-1">
                    {#each refreshingTiles as tileKey (tileKey)}
                        <div class="text-[10px] text-yellow-300">⏳ Refreshing {tileKey}…</div>
                    {/each}
                </div>
            {/if}
            {#if refreshResults.length > 0}
                <div class="mt-1 space-y-1">
                    {#each refreshResults as result (result.id)}
                        <div
                            class="text-[10px] {result.kind === 'success'
                                ? 'text-green-300'
                                : 'text-red-300'}"
                        >
                            {result.message}
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    </div>
{/if}
