import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

export const HIGHWAYS_TILE_SOURCE_PATH = 'tiles/highways';
export const HIGHWAYS_TILE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days
export const HIGHWAY_TILE_PROTOCOL = 'idb-highways';

export type CachedHighwayTile = {
    z?: number;
    time: number;
    payload: ArrayBuffer;
};

export type HighwayTileResult = {
    payload: ArrayBuffer;
    data: GeoJSON.FeatureCollection;
};

function normalizeHighwayOsmId(value: unknown): string | undefined {
    if (typeof value === 'string') {
        return value.startsWith('way:') ? value : `way:${value}`;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        return `way:${value}`;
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

    return now - tile.time < HIGHWAYS_TILE_TTL;
}

export function decodeHighwayVectorTilePayload(
    payload: ArrayBuffer,
    z: number,
    x: number,
    y: number
): GeoJSON.FeatureCollection {
    const tile = new VectorTile(new Pbf(new Uint8Array(payload)));
    const features: GeoJSON.Feature[] = [];

    for (const layerName of Object.keys(tile.layers)) {
        const layer = tile.layers[layerName];
        for (let index = 0; index < layer.length; index++) {
            const feature = layer.feature(index).toGeoJSON(x, y, z) as GeoJSON.Feature;
            if (!isLineGeometry(feature.geometry)) {
                continue;
            }

            const rawFeatureId = normalizeHighwayOsmId(
                feature.properties?.rawFeatureId ?? feature.properties?.osmId ?? feature.id
            );
            const osmId = normalizeHighwayOsmId(feature.properties?.osmId ?? rawFeatureId);
            features.push({
                ...feature,
                id: rawFeatureId ?? osmId ?? feature.id,
                properties: {
                    ...feature.properties,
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
    options: { forceRefresh?: boolean; adminKey?: string | null } = {}
): Promise<HighwayTileResult> {
    const response = await fetch(buildHighwayTileUrl(apiUrl, z, x, y, options), {
        signal,
        headers:
            options.forceRefresh && options.adminKey
                ? { 'x-admin-key': options.adminKey }
                : undefined,
    });

    if (!response.ok) {
        throw new Error(`Failed to fetch highway tile ${z}/${x}/${y}: ${response.status}`);
    }

    const payload = await response.arrayBuffer();
    return {
        payload,
        data: decodeHighwayVectorTilePayload(payload, z, x, y),
    };
}
