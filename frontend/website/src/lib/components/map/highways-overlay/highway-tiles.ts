import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { sessionAuthHeaders } from '#lib/logic/session-auth.js';

export const HIGHWAYS_TILE_SOURCE_PATH = 'tiles/highways';
export const HIGHWAYS_TILE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days
export const HIGHWAY_TILE_PROTOCOL = 'idb-highways';

export type CachedHighwayTile = {
    z?: number;
    time: number;
    payload: ArrayBuffer;
    isComplete?: boolean;
    sourceWrittenAt?: string;
};

export type HighwayTileResult = {
    payload: ArrayBuffer;
    data: GeoJSON.FeatureCollection;
    isComplete: boolean;
    sourceWrittenAt?: string;
};

export type HighwayRefreshResponse = {
    tiles: Array<{
        z: number;
        x: number;
        y: number;
        refreshed: boolean;
        sourceWrittenAt?: string;
        error?: string;
    }>;
};

export type HighwayProtocolTileCoordinates = {
    z: number;
    x: number;
    y: number;
};

export function normalizeWrappedTileX(x: number, z: number): number {
    const zoomWidth = 2 ** z;
    if (!Number.isFinite(zoomWidth) || zoomWidth <= 0) {
        return x;
    }

    return ((x % zoomWidth) + zoomWidth) % zoomWidth;
}

export function parseHighwayProtocolTileUrl(url: string): HighwayProtocolTileCoordinates {
    const match = url.match(/^idb-highways:\/\/(-?\d+)\/(-?\d+)\/(-?\d+)(?:\?.*)?$/);
    if (!match) {
        throw new Error(`Invalid highway tile URL: ${url}`);
    }

    const z = Number(match[1]);
    const x = Number(match[2]);
    const y = Number(match[3]);

    if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || y < 0) {
        throw new Error(`Invalid highway tile coordinates in URL: ${url}`);
    }

    return { z, x: normalizeWrappedTileX(x, z), y };
}

export function getStoredHighwayTileCoordinates(
    z: number,
    x: number,
    y: number,
    _maxStoredZoom: number
): HighwayProtocolTileCoordinates {
    return {
        z,
        x: normalizeWrappedTileX(x, z),
        y,
    };
}

export function getDescendantHighwayTileCoordinates(
    z: number,
    x: number,
    y: number,
    maxZoom: number
): HighwayProtocolTileCoordinates[] {
    const descendants: HighwayProtocolTileCoordinates[] = [];

    for (let descendantZoom = z + 1; descendantZoom <= maxZoom; descendantZoom++) {
        const zoomDelta = descendantZoom - z;
        const scale = 2 ** zoomDelta;

        for (let dx = 0; dx < scale; dx++) {
            for (let dy = 0; dy < scale; dy++) {
                descendants.push({
                    z: descendantZoom,
                    x: normalizeWrappedTileX(x * scale + dx, descendantZoom),
                    y: y * scale + dy,
                });
            }
        }
    }

    return descendants;
}

function normalizeHighwayPathId(value: unknown): string | undefined {
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length === 0) {
            return undefined;
        }

        const withoutWayPrefix = trimmed.startsWith('way:')
            ? trimmed.slice('way:'.length)
            : trimmed;
        const compositeIdSuffix = withoutWayPrefix.match(/-(\d+)$/)?.[1];
        return compositeIdSuffix ?? withoutWayPrefix;
    }
    if (typeof value === 'bigint') {
        return value.toString();
    }
    return undefined;
}

function normalizeHighwayOsmId(value: unknown): string | undefined {
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length === 0) {
            return undefined;
        }

        const withoutWayPrefix = trimmed.startsWith('way:')
            ? trimmed.slice('way:'.length)
            : trimmed;
        const compositeIdSuffix = withoutWayPrefix.match(/-(\d+)$/)?.[1];
        const normalized = compositeIdSuffix ?? withoutWayPrefix;
        return `way:${normalized}`;
    }
    return undefined;
}

function isLineGeometry(
    geometry: GeoJSON.Geometry | null | undefined
): geometry is GeoJSON.LineString | GeoJSON.MultiLineString {
    return geometry?.type === 'LineString' || geometry?.type === 'MultiLineString';
}

export function buildHighwayTileUrl(
    apiUrl: string,
    z: number,
    x: number,
    y: number,
    options: { forceRefresh?: boolean } = {}
) {
    const url = new URL(`${HIGHWAYS_TILE_SOURCE_PATH}/${z}/${x}/${y}.pbf`, apiUrl);
    if (options.forceRefresh) {
        url.searchParams.set('forceRefresh', 'true');
    }
    return url.toString();
}

export function buildHighwayTileTemplateUrl(apiUrl: string) {
    return `${apiUrl}${HIGHWAYS_TILE_SOURCE_PATH}/{z}/{x}/{y}.pbf`;
}

export function hasHighwayFeatures(data: GeoJSON.FeatureCollection) {
    return data.features.length > 0;
}

export function isHighwayTileResponseIncomplete(headers: Headers): boolean {
    return headers.get('x-tile-incomplete')?.trim().toLowerCase() === 'true';
}

export function getHighwayTileSourceWrittenAt(headers: Headers): string | undefined {
    const sourceWrittenAt = headers.get('x-tile-source-written-at')?.trim();
    return sourceWrittenAt ? sourceWrittenAt : undefined;
}

export function isUsableHighwayTileCacheEntry(
    tile: CachedHighwayTile | undefined,
    z: number,
    now = Date.now()
): tile is CachedHighwayTile {
    if (!tile) {
        return false;
    }

    if (tile.z != null && tile.z !== z) {
        return false;
    }

    if (tile.payload.byteLength === 0) {
        return false;
    }

    // Incomplete entries are served via stale-while-revalidate, not this fast path.
    if (tile.isComplete === false) {
        return false;
    }

    return now - tile.time < HIGHWAYS_TILE_TTL;
}

export function decodeHighwayVectorTilePayload(
    payload: ArrayBuffer,
    z: number,
    x: number,
    y: number
): GeoJSON.FeatureCollection {
    const tile = new VectorTile(new PbfReader(new Uint8Array(payload)));
    const features: GeoJSON.Feature[] = [];

    for (const layerName of Object.keys(tile.layers)) {
        const layer = tile.layers[layerName];
        for (let index = 0; index < layer.length; index++) {
            const feature = layer.feature(index).toGeoJSON(x, y, z) as GeoJSON.Feature;
            if (!isLineGeometry(feature.geometry)) {
                continue;
            }

            const osmId = normalizeHighwayOsmId(feature.properties?.osmId ?? feature.id);
            const pathId = normalizeHighwayPathId(
                feature.properties?.pathId ??
                    feature.properties?.rawFeatureId ??
                    osmId ??
                    feature.id
            );
            const rawFeatureId = pathId;
            features.push({
                ...feature,
                id: rawFeatureId ?? osmId ?? feature.id,
                properties: {
                    ...feature.properties,
                    pathId,
                    rawFeatureId,
                    osmId,
                    sourceLayer: layerName,
                },
            });
        }
    }

    return {
        type: 'FeatureCollection',
        features,
    };
}

export async function fetchHighwayTile(
    apiUrl: string,
    z: number,
    x: number,
    y: number,
    signal?: AbortSignal,
    options: { forceRefresh?: boolean; cache?: RequestCache } = {}
): Promise<HighwayTileResult> {
    const response = await fetch(buildHighwayTileUrl(apiUrl, z, x, y, options), {
        signal,
        credentials: 'include',
        cache: options.forceRefresh ? 'no-store' : options.cache,
        headers: sessionAuthHeaders(),
    });

    if (response.status === 401) {
        throw new HighwayRefreshUnauthorizedError();
    }

    if (response.status === 429) {
        throw new HighwayRefreshRateLimitedError(getRetryAfterSeconds(response.headers));
    }

    if (!response.ok) {
        throw new Error(`Failed to fetch highway tile ${z}/${x}/${y}: ${response.status}`);
    }

    const payload = await response.arrayBuffer();
    const isComplete = !isHighwayTileResponseIncomplete(response.headers);
    const sourceWrittenAt = getHighwayTileSourceWrittenAt(response.headers);
    return {
        payload,
        data: decodeHighwayVectorTilePayload(payload, z, x, y),
        isComplete,
        sourceWrittenAt,
    };
}

export class HighwayRefreshRateLimitedError extends Error {
    retryAfterSeconds: number;

    constructor(retryAfterSeconds: number) {
        super(`Highway refresh is rate limited; retry after ${retryAfterSeconds}s`);
        this.name = 'HighwayRefreshRateLimitedError';
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

function getRetryAfterSeconds(headers: Headers): number {
    const raw = headers.get('retry-after')?.trim();
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? Math.ceil(parsed) : 60;
}

export class HighwayRefreshUnauthorizedError extends Error {
    constructor() {
        super('Sign in to refresh highway tiles');
        this.name = 'HighwayRefreshUnauthorizedError';
    }
}

export async function refreshHighwayTiles(
    apiUrl: string,
    tiles: Array<{ z: number; x: number; y: number }>,
    signal?: AbortSignal
): Promise<HighwayRefreshResponse> {
    const response = await fetch(new URL('tiles/highways/refresh', apiUrl).toString(), {
        method: 'POST',
        signal,
        credentials: 'include',
        cache: 'no-store',
        headers: sessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ tiles }),
    });

    if (response.status === 401) {
        throw new HighwayRefreshUnauthorizedError();
    }
    if (response.status === 429) {
        throw new HighwayRefreshRateLimitedError(getRetryAfterSeconds(response.headers));
    }
    if (!response.ok) {
        throw new Error(`Failed to refresh highway tiles: ${response.status}`);
    }

    return (await response.json()) as HighwayRefreshResponse;
}
