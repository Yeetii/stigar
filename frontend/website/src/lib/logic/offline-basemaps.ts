import { resolve } from '$app/paths';
import { dev } from '$app/env';
import {
    basemaps,
    isCompositeBasemapDefinition,
    lookupBasemap,
    type BasemapId,
} from '#lib/assets/layers.js';
import {
    getCountryCodeAtLocation,
    resolveBasemapKeyForView,
} from '#lib/components/map/basemap-quick-switch.js';
import { db } from '#lib/db.js';
import { settings } from '#lib/logic/settings.js';
import { rewriteMapTilerUrl } from '#lib/maptiler.js';
import { get, writable } from 'svelte/store';

export type OfflineMapBounds = {
    west: number;
    south: number;
    east: number;
    north: number;
};

export type OfflineMapPack = {
    id: string;
    name: string;
    basemapId: string;
    bounds: OfflineMapBounds;
    selectionZoom?: number;
    selectedTiles?: OfflineBasemapTile[];
    minZoom: number;
    maxZoom: number;
    resourceCount: number;
    cachedResourceCount: number;
    estimatedBytes: number;
    actualBytes: number;
    urls?: string[];
    status: 'pending' | 'downloading' | 'ready' | 'partial' | 'failed';
    error?: string;
    createdAt: number;
    updatedAt: number;
    lastUsedAt: number;
};

export type OfflineBasemapTile = { z: number; x: number; y: number };

export type OfflineBasemapPlan = {
    pack: OfflineMapPack;
    urls: string[];
    warnings: string[];
};

type TileUrlSource = {
    id: string;
    tiles: string[];
    minzoom: number;
    maxzoom: number;
};

export const DEFAULT_OFFLINE_MIN_ZOOM = 8;
export const DEFAULT_OFFLINE_MAX_ZOOM = 15;
export const OFFLINE_TILE_SELECTION_ZOOM = 12;
export const OFFLINE_BASEMAP_CACHE_NAME = 'stigar-basemaps-v1';

const VECTOR_TILE_BYTES = 35_000;
const RASTER_TILE_BYTES = 28_000;
const STYLE_RESOURCE_BYTES = 250_000;
const WEB_MERCATOR_HALF_WORLD = 20_037_508.342789244;

function clampLatitude(lat: number) {
    return Math.max(-85.05112878, Math.min(85.05112878, lat));
}

function lngLatToTile(lng: number, lat: number, zoom: number) {
    const n = 2 ** zoom;
    const latRad = (clampLatitude(lat) * Math.PI) / 180;
    return {
        x: Math.floor(((lng + 180) / 360) * n),
        y: Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n),
    };
}

export function lngLatToOfflineSelectionTile(lng: number, lat: number): OfflineBasemapTile {
    return {
        z: OFFLINE_TILE_SELECTION_ZOOM,
        ...lngLatToTile(lng, lat, OFFLINE_TILE_SELECTION_ZOOM),
    };
}

export function offlineTileKey(tile: OfflineBasemapTile) {
    return `${tile.z}/${tile.x}/${tile.y}`;
}

export function tileToLngLat(x: number, y: number, z: number): [number, number] {
    const n = 2 ** z;
    const lng = (x / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
    const lat = (latRad * 180) / Math.PI;
    return [lng, lat];
}

type OfflineTileSelectionState = {
    active: boolean;
    tiles: OfflineBasemapTile[];
    basemapId?: string;
    minZoom: number;
    maxZoom: number;
    maxSelectableZoom: number;
    completedAt: number;
};

function sortTiles(tiles: OfflineBasemapTile[]) {
    return [...tiles].sort((a, b) => a.z - b.z || a.x - b.x || a.y - b.y);
}

function uniqueTiles(tiles: OfflineBasemapTile[]) {
    return sortTiles([...new Map(tiles.map((tile) => [offlineTileKey(tile), tile])).values()]);
}

export const offlineTileSelection = writable<OfflineTileSelectionState>({
    active: false,
    tiles: [],
    minZoom: DEFAULT_OFFLINE_MIN_ZOOM,
    maxZoom: DEFAULT_OFFLINE_MAX_ZOOM,
    maxSelectableZoom: 22,
    completedAt: 0,
});

export function setOfflineTileSelectionActive(active: boolean) {
    offlineTileSelection.update((state) => ({ ...state, active }));
}

export function clearOfflineTileSelection() {
    offlineTileSelection.set({
        active: false,
        tiles: [],
        minZoom: DEFAULT_OFFLINE_MIN_ZOOM,
        maxZoom: DEFAULT_OFFLINE_MAX_ZOOM,
        maxSelectableZoom: 22,
        completedAt: 0,
    });
}

export function setOfflineTileSelection(
    tiles: OfflineBasemapTile[],
    active = true,
    basemapId?: string,
    minZoom = DEFAULT_OFFLINE_MIN_ZOOM,
    maxZoom = DEFAULT_OFFLINE_MAX_ZOOM,
    maxSelectableZoom = 22
) {
    offlineTileSelection.update((state) => ({
        ...state,
        active,
        tiles: uniqueTiles(tiles),
        basemapId,
        minZoom,
        maxZoom: Math.min(maxZoom, maxSelectableZoom),
        maxSelectableZoom,
        completedAt: active ? 0 : state.completedAt,
    }));
}

export function setOfflineTileSelectionZoomRange(minZoom: number, maxZoom: number) {
    offlineTileSelection.update((state) => ({
        ...state,
        minZoom,
        maxZoom: Math.min(maxZoom, state.maxSelectableZoom),
    }));
}

export function finishOfflineTileSelection() {
    offlineTileSelection.update((state) => ({
        ...state,
        active: false,
        completedAt: Date.now(),
    }));
}

export function toggleOfflineSelectionTile(tile: OfflineBasemapTile) {
    offlineTileSelection.update((state) => {
        const key = offlineTileKey(tile);
        const tilesByKey = new Map(
            state.tiles.map((selected) => [offlineTileKey(selected), selected])
        );
        if (tilesByKey.has(key)) {
            tilesByKey.delete(key);
        } else {
            tilesByKey.set(key, tile);
        }
        return { ...state, tiles: sortTiles([...tilesByKey.values()]) };
    });
}

export function estimateOfflineTileSelectionBytes(
    tiles: OfflineBasemapTile[],
    minZoom: number,
    maxZoom: number
) {
    if (tiles.length === 0 || minZoom > maxZoom) return 0;

    return (
        expandSelectedTiles(tiles, minZoom, maxZoom).length * VECTOR_TILE_BYTES +
        STYLE_RESOURCE_BYTES
    );
}

function normalizeBounds(bounds: OfflineMapBounds): OfflineMapBounds {
    return {
        west: Math.max(-180, Math.min(180, bounds.west)),
        south: clampLatitude(bounds.south),
        east: Math.max(-180, Math.min(180, bounds.east)),
        north: clampLatitude(bounds.north),
    };
}

function boundsAreValid(bounds: OfflineMapBounds | null): bounds is OfflineMapBounds {
    return (
        bounds !== null &&
        Number.isFinite(bounds.west) &&
        Number.isFinite(bounds.south) &&
        Number.isFinite(bounds.east) &&
        Number.isFinite(bounds.north) &&
        bounds.west < bounds.east &&
        bounds.south < bounds.north
    );
}

function getBoundsForTiles(tiles: OfflineBasemapTile[]): OfflineMapBounds | null {
    let bounds: OfflineMapBounds | null = null;
    for (const tile of tiles) {
        const [west, north] = tileToLngLat(tile.x, tile.y, tile.z);
        const [east, south] = tileToLngLat(tile.x + 1, tile.y + 1, tile.z);
        bounds = bounds
            ? {
                  west: Math.min(bounds.west, west),
                  south: Math.min(bounds.south, south),
                  east: Math.max(bounds.east, east),
                  north: Math.max(bounds.north, north),
              }
            : { west, south, east, north };
    }

    return boundsAreValid(bounds) ? normalizeBounds(bounds) : null;
}

function getUrlTemplate(url: string, z: number, x: number, y: number) {
    return rewriteMapTilerUrl(
        url
            .replace('{z}', String(z))
            .replace('{x}', String(x))
            .replace('{y}', String(y))
            .replace('{bbox-epsg-3857}', tileToWebMercatorBBox(x, y, z))
            .replace('{ratio}', '@2x')
    );
}

function isXyzTileTemplate(url: string) {
    return url.includes('{z}') && url.includes('{x}') && url.includes('{y}');
}

function isCacheableTileTemplate(url: string) {
    return isXyzTileTemplate(url) || url.includes('{bbox-epsg-3857}');
}

function tileToWebMercatorBBox(x: number, y: number, z: number) {
    const tileCount = 2 ** z;
    const tileSize = (WEB_MERCATOR_HALF_WORLD * 2) / tileCount;
    const west = -WEB_MERCATOR_HALF_WORLD + x * tileSize;
    const east = west + tileSize;
    const north = WEB_MERCATOR_HALF_WORLD - y * tileSize;
    const south = north - tileSize;
    return [west, south, east, north].join(',');
}

function expandSelectedTiles(tiles: OfflineBasemapTile[], minZoom: number, maxZoom: number) {
    const expanded = new Map<string, OfflineBasemapTile>();
    for (const tile of uniqueTiles(tiles)) {
        for (let z = minZoom; z <= maxZoom; z += 1) {
            if (z < tile.z) {
                const scale = 2 ** (tile.z - z);
                const expandedTile = {
                    z,
                    x: Math.floor(tile.x / scale),
                    y: Math.floor(tile.y / scale),
                };
                expanded.set(offlineTileKey(expandedTile), expandedTile);
            } else if (z === tile.z) {
                expanded.set(offlineTileKey(tile), tile);
            } else {
                const scale = 2 ** (z - tile.z);
                const minX = tile.x * scale;
                const minY = tile.y * scale;
                for (let x = minX; x < minX + scale; x += 1) {
                    for (let y = minY; y < minY + scale; y += 1) {
                        const expandedTile = { z, x, y };
                        expanded.set(offlineTileKey(expandedTile), expandedTile);
                    }
                }
            }
        }
    }

    return sortTiles([...expanded.values()]);
}

function tileUrlsForTiles(source: TileUrlSource, tiles: OfflineBasemapTile[]) {
    const urls: string[] = [];
    for (const tile of tiles) {
        const sourceTiles = getSourceTilesForTile(source, tile);
        for (const template of source.tiles) {
            if (!isCacheableTileTemplate(template)) continue;
            for (const sourceTile of sourceTiles) {
                urls.push(getUrlTemplate(template, sourceTile.z, sourceTile.x, sourceTile.y));
            }
        }
    }

    return urls;
}

function getSourceTilesForTile(source: TileUrlSource, tile: OfflineBasemapTile) {
    if (tile.z > source.maxzoom) {
        const scale = 2 ** (tile.z - source.maxzoom);
        return [
            {
                z: source.maxzoom,
                x: Math.floor(tile.x / scale),
                y: Math.floor(tile.y / scale),
            },
        ];
    }

    if (tile.z < source.minzoom) {
        const scale = 2 ** (source.minzoom - tile.z);
        const sourceTiles: OfflineBasemapTile[] = [];
        const minX = tile.x * scale;
        const minY = tile.y * scale;
        for (let x = minX; x < minX + scale; x += 1) {
            for (let y = minY; y < minY + scale; y += 1) {
                sourceTiles.push({ z: source.minzoom, x, y });
            }
        }
        return sourceTiles;
    }

    return [tile];
}

function glyphUrlsForStyle(style: maplibregl.StyleSpecification) {
    if (!style.glyphs) return [];
    const fonts = new Set<string>();
    for (const layer of style.layers ?? []) {
        if (layer.type !== 'symbol') continue;
        const textFont = layer.layout?.['text-font'];
        if (typeof textFont === 'string') {
            fonts.add(textFont);
        } else if (Array.isArray(textFont)) {
            textFont.filter((font) => typeof font === 'string').forEach((font) => fonts.add(font));
        }
    }

    return [...fonts].map((font) =>
        rewriteMapTilerUrl(
            style
                .glyphs!.replace('{fontstack}', encodeURIComponent(font))
                .replace('{range}', '0-255')
        )
    );
}

function spriteUrlsForStyle(style: maplibregl.StyleSpecification) {
    if (!style.sprite || Array.isArray(style.sprite)) return [];
    const sprite = rewriteMapTilerUrl(style.sprite);
    return [`${sprite}.json`, `${sprite}.png`, `${sprite}@2x.json`, `${sprite}@2x.png`];
}

async function sourceUrlsForStyle(
    style: maplibregl.StyleSpecification,
    expandedTiles: OfflineBasemapTile[]
) {
    const urls: string[] = [];
    for (const [sourceId, source] of Object.entries(style.sources ?? {})) {
        if (source.type !== 'raster' && source.type !== 'raster-dem' && source.type !== 'vector') {
            continue;
        }
        if ('url' in source && source.url && typeof source.url === 'string') {
            const tileJsonUrl = rewriteMapTilerUrl(source.url);
            urls.push(tileJsonUrl);
            try {
                const response = await fetch(tileJsonUrl);
                if (response.ok) {
                    const tileJson = (await response.json()) as {
                        tiles?: string[];
                        minzoom?: number;
                        maxzoom?: number;
                    };

                    if (Array.isArray(tileJson.tiles)) {
                        urls.push(
                            ...tileUrlsForTiles(
                                {
                                    id: sourceId,
                                    tiles: tileJson.tiles.filter(isCacheableTileTemplate),
                                    minzoom:
                                        typeof tileJson.minzoom === 'number' ? tileJson.minzoom : 0,
                                    maxzoom:
                                        typeof tileJson.maxzoom === 'number'
                                            ? tileJson.maxzoom
                                            : 22,
                                },
                                expandedTiles
                            )
                        );
                    }
                }
            } catch {
                // Keep the TileJSON URL cached even if preview extraction fails.
            }
        }
        if (!('tiles' in source) || !Array.isArray(source.tiles)) continue;
        if (!source.tiles.some(isCacheableTileTemplate)) continue;

        const tileSource: TileUrlSource = {
            id: sourceId,
            tiles: source.tiles.filter(isCacheableTileTemplate),
            minzoom: typeof source.minzoom === 'number' ? source.minzoom : 0,
            maxzoom: typeof source.maxzoom === 'number' ? source.maxzoom : 22,
        };
        urls.push(...tileUrlsForTiles(tileSource, expandedTiles));
    }

    return urls;
}

async function loadStyle(styleInfo: string | maplibregl.StyleSpecification) {
    if (typeof styleInfo !== 'string') {
        return { style: styleInfo, styleUrl: null };
    }

    const styleUrl = rewriteMapTilerUrl(styleInfo);
    const response = await fetch(styleUrl);
    if (!response.ok) {
        throw new Error(`Failed to load basemap style: ${response.status}`);
    }

    return {
        style: (await response.json()) as maplibregl.StyleSpecification,
        styleUrl,
    };
}

function resolveBasemapForBounds(basemapId: string, bounds: OfflineMapBounds) {
    const basemap = lookupBasemap(basemapId) ?? get(settings.customLayers)[basemapId]?.value;
    if (!basemap || !isCompositeBasemapDefinition(basemap)) return basemapId;

    const centerLng = (bounds.west + bounds.east) / 2;
    const centerLat = (bounds.south + bounds.north) / 2;
    const countryCode = getCountryCodeAtLocation(centerLng, centerLat);
    if (countryCode) {
        return basemap.countryBasemaps[countryCode] ?? basemap.defaultBasemap;
    }

    return resolveBasemapKeyForView(basemapId, DEFAULT_OFFLINE_MAX_ZOOM, centerLng, centerLat);
}

function getBasemapName(basemapId: string) {
    return get(settings.customLayers)[basemapId]?.name ?? basemapId;
}

async function maxZoomForStyle(style: maplibregl.StyleSpecification) {
    const sourceMaxZooms: number[] = [];
    for (const source of Object.values(style.sources ?? {})) {
        if ('maxzoom' in source && typeof source.maxzoom === 'number') {
            sourceMaxZooms.push(source.maxzoom);
            continue;
        }

        if (!('url' in source) || !source.url || typeof source.url !== 'string') continue;
        try {
            const response = await fetch(rewriteMapTilerUrl(source.url));
            if (!response.ok) continue;
            const tileJson = (await response.json()) as { maxzoom?: number };
            if (typeof tileJson.maxzoom === 'number') {
                sourceMaxZooms.push(tileJson.maxzoom);
            }
        } catch {
            // Missing TileJSON should not block tile selection.
        }
    }

    return Math.min(22, Math.max(0, ...(sourceMaxZooms.length > 0 ? sourceMaxZooms : [22])));
}

async function maxSelectableZoomForBasemap(basemapId: string) {
    const customLayer = get(settings.customLayers)[basemapId];
    if (customLayer) return Math.min(22, customLayer.maxZoom);

    const basemap = lookupBasemap(basemapId);
    if (!basemap || isCompositeBasemapDefinition(basemap)) return 22;

    if (typeof basemap !== 'string') return maxZoomForStyle(basemap);

    try {
        const { style } = await loadStyle(basemap);
        return await maxZoomForStyle(style);
    } catch {
        return 22;
    }
}

export async function getOfflineBasemapPackForBasemap(basemapId: string) {
    const packs = await db.offlinemappacks.where('basemapId').equals(basemapId).toArray();
    const pack = packs.sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (pack) return pack;

    const basemap = lookupBasemap(basemapId) ?? get(settings.customLayers)[basemapId]?.value;
    if (!basemap || !isCompositeBasemapDefinition(basemap)) return undefined;

    const candidateIds = new Set([
        basemap.defaultBasemap,
        ...Object.values(basemap.countryBasemaps),
    ]);
    return (await db.offlinemappacks.toArray())
        .filter((candidate) => candidateIds.has(candidate.basemapId))
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

export async function startOfflineTileSelectionForBasemap(basemapId: string) {
    const pack = await getOfflineBasemapPackForBasemap(basemapId);
    const targetBasemapId = pack?.basemapId ?? basemapId;
    const maxSelectableZoom = await maxSelectableZoomForBasemap(targetBasemapId);
    setOfflineTileSelection(
        pack?.selectedTiles ?? [],
        true,
        targetBasemapId,
        pack?.minZoom ?? DEFAULT_OFFLINE_MIN_ZOOM,
        pack?.maxZoom ?? Math.min(DEFAULT_OFFLINE_MAX_ZOOM, maxSelectableZoom),
        maxSelectableZoom
    );
    return { basemapId: targetBasemapId, pack };
}

export async function createOfflineBasemapPlan(options: {
    basemapId?: string;
    minZoom?: number;
    maxZoom?: number;
    selectedTiles?: OfflineBasemapTile[];
}): Promise<OfflineBasemapPlan> {
    const selectedTiles = uniqueTiles(options.selectedTiles ?? get(offlineTileSelection).tiles);
    const bounds = getBoundsForTiles(selectedTiles);
    if (!bounds) {
        throw new Error('Select one or more offline basemap tiles before creating a pack.');
    }

    const basemapId = options.basemapId ?? get(settings.currentBasemap);
    const resolvedBasemapId = resolveBasemapForBounds(basemapId, bounds);
    const basemap =
        lookupBasemap(resolvedBasemapId) ?? get(settings.customLayers)[resolvedBasemapId]?.value;
    if (!basemap || isCompositeBasemapDefinition(basemap)) {
        throw new Error(`Basemap ${basemapId} cannot be cached for offline use.`);
    }

    const minZoom = options.minZoom ?? DEFAULT_OFFLINE_MIN_ZOOM;
    const maxZoom = options.maxZoom ?? DEFAULT_OFFLINE_MAX_ZOOM;
    const expandedTiles = expandSelectedTiles(selectedTiles, minZoom, maxZoom);
    const { style, styleUrl } = await loadStyle(basemap as string | maplibregl.StyleSpecification);
    const urls = new Set<string>();
    if (styleUrl) urls.add(styleUrl);
    spriteUrlsForStyle(style).forEach((url) => urls.add(url));
    glyphUrlsForStyle(style).forEach((url) => urls.add(url));
    (await sourceUrlsForStyle(style, expandedTiles)).forEach((url) => urls.add(url));

    const urlList = [...urls];
    const estimatedBytes = estimatePlanBytes(style, urlList);
    const warnings: string[] = [];
    if (urlList.length > 2_000) {
        warnings.push('This pack contains many resources and may take a long time on mobile.');
    }

    const now = Date.now();
    const existingPacks = await db.offlinemappacks
        .where('basemapId')
        .equals(resolvedBasemapId)
        .toArray();
    const existingPack = existingPacks.sort((a, b) => b.updatedAt - a.updatedAt)[0];
    return {
        pack: {
            id: existingPack?.id ?? `basemap:${resolvedBasemapId}`,
            name: getBasemapName(resolvedBasemapId),
            basemapId: resolvedBasemapId,
            bounds,
            selectionZoom: OFFLINE_TILE_SELECTION_ZOOM,
            selectedTiles,
            minZoom,
            maxZoom,
            resourceCount: urlList.length,
            cachedResourceCount: 0,
            estimatedBytes,
            actualBytes: 0,
            urls: urlList,
            status: 'pending',
            createdAt: existingPack?.createdAt ?? now,
            updatedAt: now,
            lastUsedAt: now,
        },
        urls: urlList,
        warnings,
    };
}

export async function refreshOfflineBasemapPack(pack: OfflineMapPack) {
    const snapshot = snapshotOfflineMapPack(pack);
    if (!snapshot.selectedTiles || snapshot.selectedTiles.length === 0) {
        await db.offlinemappacks.put({
            ...snapshot,
            status: 'failed',
            error: 'This pack was created before tile selections were stored.',
            updatedAt: Date.now(),
        });
        return;
    }

    const plan = await createOfflineBasemapPlan({
        basemapId: snapshot.basemapId,
        minZoom: snapshot.minZoom,
        maxZoom: snapshot.maxZoom,
        selectedTiles: snapshot.selectedTiles,
    });
    const nextPack: OfflineMapPack = {
        ...plan.pack,
        id: snapshot.id,
        createdAt: snapshot.createdAt,
        lastUsedAt: Date.now(),
        status: 'downloading',
        updatedAt: Date.now(),
    };
    await db.offlinemappacks.put(nextPack);
    await downloadOfflineBasemapPack(nextPack, plan.urls);
}

function estimatePlanBytes(style: maplibregl.StyleSpecification, urls: string[]) {
    const hasVectorSources = Object.values(style.sources ?? {}).some(
        (source) => source.type === 'vector'
    );
    const tileBytes = hasVectorSources ? VECTOR_TILE_BYTES : RASTER_TILE_BYTES;

    return urls.reduce((sum, url) => {
        if (/\/(\d+)\/(\d+)\/(\d+)(\.|$|\?)/.test(url) || url.includes('/tiles/')) {
            return sum + tileBytes;
        }
        return sum + STYLE_RESOURCE_BYTES;
    }, 0);
}

export function formatOfflineBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = bytes;
    let unitIndex = -1;
    do {
        value /= 1024;
        unitIndex += 1;
    } while (value >= 1024 && unitIndex < units.length - 1);
    return `${value.toFixed(1)} ${units[unitIndex]}`;
}

function snapshotOfflineMapPack(pack: OfflineMapPack): OfflineMapPack {
    return {
        id: pack.id,
        name: pack.name,
        basemapId: pack.basemapId,
        bounds: { ...pack.bounds },
        selectionZoom: pack.selectionZoom,
        selectedTiles: pack.selectedTiles?.map((tile) => ({ ...tile })),
        minZoom: pack.minZoom,
        maxZoom: pack.maxZoom,
        resourceCount: pack.resourceCount,
        cachedResourceCount: pack.cachedResourceCount,
        estimatedBytes: pack.estimatedBytes,
        actualBytes: pack.actualBytes,
        urls: pack.urls ? [...pack.urls] : undefined,
        status: pack.status,
        error: pack.error,
        createdAt: pack.createdAt,
        updatedAt: pack.updatedAt,
        lastUsedAt: pack.lastUsedAt,
    };
}

export async function saveAndDownloadOfflineBasemapPack(plan: OfflineBasemapPlan) {
    const existingPacks = await db.offlinemappacks
        .where('basemapId')
        .equals(plan.pack.basemapId)
        .toArray();
    const stalePacks = existingPacks.filter((pack) => pack.id !== plan.pack.id);
    for (const stalePack of stalePacks) {
        await deleteOfflineBasemapPack(stalePack);
    }

    const previousPack = existingPacks.find((pack) => pack.id === plan.pack.id);
    if (previousPack?.urls) {
        const nextUrls = new Set(plan.urls);
        await deleteCachedUrlsInWindow(previousPack.urls.filter((url) => !nextUrls.has(url)));
    }

    const pack: OfflineMapPack = {
        ...plan.pack,
        status: 'downloading',
        updatedAt: Date.now(),
    };
    await db.offlinemappacks.put(pack);
    await downloadOfflineBasemapPack(pack, plan.urls);
}

export async function retryOfflineBasemapPack(pack: OfflineMapPack) {
    const snapshot = snapshotOfflineMapPack(pack);
    const urls = snapshot.urls ?? [];
    if (urls.length === 0) {
        await db.offlinemappacks.put({
            ...snapshot,
            status: 'failed',
            error: 'This pack has no stored resource list to retry.',
            updatedAt: Date.now(),
        });
        return;
    }

    const nextPack: OfflineMapPack = {
        ...snapshot,
        status: 'downloading',
        cachedResourceCount: 0,
        actualBytes: 0,
        error: undefined,
        updatedAt: Date.now(),
    };
    await db.offlinemappacks.put(nextPack);
    await downloadOfflineBasemapPack(nextPack, urls);
}

async function downloadOfflineBasemapPack(pack: OfflineMapPack, urls: string[]) {
    if (urls.length === 0) {
        await db.offlinemappacks.put({
            ...pack,
            status: 'failed',
            error: 'No cacheable basemap resources were found for this selection.',
            updatedAt: Date.now(),
        });
        return;
    }

    const worker = await getReadyServiceWorker();
    if (!worker) {
        void cacheUrlsInWindow(pack, urls);
        return;
    }

    worker.postMessage({
        type: 'CACHE_BASEMAP_PACK',
        packId: pack.id,
        cacheName: OFFLINE_BASEMAP_CACHE_NAME,
        urls,
    });
}

async function getReadyServiceWorker(): Promise<ServiceWorker | null> {
    if (dev) return null;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;

    try {
        const registration = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 3_000)),
        ]);
        if (!registration) return null;
        return registration.active ?? registration.waiting ?? registration.installing ?? null;
    } catch {
        return null;
    }
}

async function cacheUrlsInWindow(pack: OfflineMapPack, urls: string[]) {
    if (typeof caches === 'undefined') {
        await db.offlinemappacks.put({
            ...pack,
            status: 'failed',
            error: 'Cache Storage is not available in this browser.',
            updatedAt: Date.now(),
        });
        return;
    }

    const cache = await caches.open(OFFLINE_BASEMAP_CACHE_NAME);
    let completed = 0;
    let failed = 0;
    let actualBytes = 0;
    let nextIndex = 0;

    async function persistProgress(status: OfflineMapPack['status']) {
        await db.offlinemappacks.put({
            ...pack,
            cachedResourceCount: completed,
            actualBytes,
            status,
            error: failed > 0 ? `${failed} resources failed to cache.` : undefined,
            updatedAt: Date.now(),
        });
    }

    await persistProgress('downloading');

    async function fetchForCache(url: string) {
        try {
            return await fetch(new Request(url, { mode: 'cors', credentials: 'omit' }));
        } catch {
            return fetch(new Request(url, { mode: 'no-cors', credentials: 'omit' }));
        }
    }

    async function cacheNext(): Promise<void> {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= urls.length) return;

        const url = urls[index];
        try {
            const cached = await cache.match(url, { ignoreVary: true });
            if (cached) {
                actualBytes += Number(cached.headers.get('content-length') ?? 0);
            } else {
                const response = await fetchForCache(url);
                if (!response.ok && response.type !== 'opaque') {
                    throw new Error(`HTTP ${response.status}`);
                }
                actualBytes += Number(response.headers.get('content-length') ?? 0);
                await cache.put(url, response.clone());
            }
            completed += 1;
        } catch {
            failed += 1;
        }

        if (completed + failed === urls.length || (completed + failed) % 3 === 0) {
            await persistProgress('downloading');
        }

        await cacheNext();
    }

    await Promise.all(Array.from({ length: Math.min(4, urls.length) }, () => cacheNext()));
    await persistProgress(failed > 0 ? 'partial' : 'ready');
}

export async function deleteOfflineBasemapPack(pack: OfflineMapPack) {
    const urls = [...(pack.urls ?? [])];
    const worker = await getReadyServiceWorker();
    if (worker) {
        try {
            worker.postMessage({
                type: 'DELETE_BASEMAP_PACK',
                cacheName: OFFLINE_BASEMAP_CACHE_NAME,
                urls,
            });
        } catch {
            await deleteCachedUrlsInWindow(urls);
        }
    } else {
        await deleteCachedUrlsInWindow(urls);
    }

    await db.offlinemappacks.delete(pack.id);
}

async function deleteCachedUrlsInWindow(urls: string[]) {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(OFFLINE_BASEMAP_CACHE_NAME);
    await Promise.all(urls.map((url) => cache.delete(url)));
}

export const availableOfflineBasemapIds = Object.keys(basemaps).filter(
    (id) => !isCompositeBasemapDefinition(basemaps[id as BasemapId])
);

let serviceWorkerRegistered = false;
let serviceWorkerMessageListenerRegistered = false;

export function registerOfflineBasemapServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
        return;
    }

    if (!dev && !serviceWorkerRegistered) {
        serviceWorkerRegistered = true;
        navigator.serviceWorker.register(resolve(`service-worker.js`)).catch((error) => {
            console.error('Failed to register offline basemap service worker', error);
        });
    }

    if (serviceWorkerMessageListenerRegistered) return;
    serviceWorkerMessageListenerRegistered = true;

    navigator.serviceWorker.addEventListener('message', (event) => {
        const data = event.data as {
            type?: string;
            packId?: string;
            completed?: number;
            failed?: number;
            total?: number;
            actualBytes?: number;
        };

        if (!data.packId) return;
        if (data.type !== 'BASEMAP_PACK_PROGRESS' && data.type !== 'BASEMAP_PACK_COMPLETE') return;

        void db.offlinemappacks.get(data.packId).then((pack) => {
            if (!pack) return;
            const failed = data.failed ?? 0;
            const completed = data.completed ?? pack.cachedResourceCount;
            const total = data.total ?? pack.resourceCount;
            const complete = data.type === 'BASEMAP_PACK_COMPLETE';
            void db.offlinemappacks.put({
                ...pack,
                cachedResourceCount: completed,
                actualBytes: data.actualBytes ?? pack.actualBytes,
                status: complete ? (failed > 0 ? 'partial' : 'ready') : 'downloading',
                error: failed > 0 ? `${failed} resources failed to cache.` : undefined,
                resourceCount: total,
                updatedAt: Date.now(),
            });
        });
    });
}
