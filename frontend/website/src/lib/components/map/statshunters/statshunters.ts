import { tileToGeoJSON } from '@mapbox/tilebelt';
import { writable } from 'svelte/store';
import { STATSHUNTERS_TILE_ZOOM } from '#lib/components/map/zoom-constants.js';

export type StatsHuntersTile = {
    x: number;
    y: number;
};

export type StatsHuntersTileInsight = {
    clusterSize: number;
    connectedTileCount: number;
    maxSquareSize: number;
    maxSquareTileCount: number;
};

type StatsHuntersTileAnalysis = {
    clusterTiles: StatsHuntersTile[];
    connectedTileCount: number;
    maxSquare: StatsHuntersSquareDetails;
};

type StatsHuntersSquareDetails = {
    size: number;
    x1: number;
    y1: number;
};

type StatsHuntersSquare = {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
};

type StatsHuntersResponse = {
    tiles?: StatsHuntersTile[];
    square?: StatsHuntersSquare;
    cluster?: StatsHuntersTile[];
};

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
    return {
        type: 'FeatureCollection',
        features: [],
    };
}

function tilesToMultiPolygonCoordinates(
    tiles: StatsHuntersTile[]
): GeoJSON.MultiPolygon['coordinates'] {
    return tiles.map((tile) => {
        const polygon = tileToGeoJSON([tile.x, tile.y, STATSHUNTERS_TILE_ZOOM]) as GeoJSON.Polygon;
        return polygon.coordinates;
    });
}

function tileKey(tile: StatsHuntersTile): string {
    return `${tile.x},${tile.y}`;
}

function parseTileKey(key: string): StatsHuntersTile {
    const [x, y] = key.split(',').map(Number);
    return { x, y };
}

function compareTiles(left: StatsHuntersTile, right: StatsHuntersTile): number {
    return left.y - right.y || left.x - right.x;
}

function hasTile(visitedTileKeys: Set<string>, x: number, y: number): boolean {
    return visitedTileKeys.has(`${x},${y}`);
}

function getClusterTiles(tile: StatsHuntersTile, visitedTileKeys: Set<string>): StatsHuntersTile[] {
    const startKey = tileKey(tile);
    if (!visitedTileKeys.has(startKey) || !isClusterTile(tile, visitedTileKeys)) {
        return [tile];
    }

    const seen = new Set<string>([startKey]);
    const queue: StatsHuntersTile[] = [tile];

    for (let index = 0; index < queue.length; index++) {
        const current = queue[index];
        const neighbors = [
            { x: current.x - 1, y: current.y },
            { x: current.x + 1, y: current.y },
            { x: current.x, y: current.y - 1 },
            { x: current.x, y: current.y + 1 },
        ];

        for (const neighbor of neighbors) {
            const neighborKey = tileKey(neighbor);
            if (
                !visitedTileKeys.has(neighborKey) ||
                seen.has(neighborKey) ||
                !isClusterTile(neighbor, visitedTileKeys)
            ) {
                continue;
            }

            seen.add(neighborKey);
            queue.push(neighbor);
        }
    }

    return queue;
}

function getConnectedTileCount(tile: StatsHuntersTile, visitedTileKeys: Set<string>): number {
    return getConnectedRegionSize(tile, visitedTileKeys, true);
}

function getConnectedRegionSize(
    tile: StatsHuntersTile,
    visitedTileKeys: Set<string>,
    includeDiagonals: boolean
): number {
    const startKey = tileKey(tile);
    if (!visitedTileKeys.has(startKey)) {
        return 0;
    }

    const seen = new Set<string>([startKey]);
    const queue = [tile];

    for (let index = 0; index < queue.length; index++) {
        const current = queue[index];
        const neighbors = [
            { x: current.x - 1, y: current.y },
            { x: current.x + 1, y: current.y },
            { x: current.x, y: current.y - 1 },
            { x: current.x, y: current.y + 1 },
        ];

        if (includeDiagonals) {
            neighbors.push(
                { x: current.x - 1, y: current.y - 1 },
                { x: current.x + 1, y: current.y - 1 },
                { x: current.x - 1, y: current.y + 1 },
                { x: current.x + 1, y: current.y + 1 }
            );
        }

        for (const neighbor of neighbors) {
            const neighborKey = tileKey(neighbor);
            if (!visitedTileKeys.has(neighborKey) || seen.has(neighborKey)) {
                continue;
            }

            seen.add(neighborKey);
            queue.push(neighbor);
        }
    }

    return seen.size;
}

function isClusterTile(tile: StatsHuntersTile, visitedTileKeys: Set<string>): boolean {
    return (
        hasTile(visitedTileKeys, tile.x - 1, tile.y) &&
        hasTile(visitedTileKeys, tile.x + 1, tile.y) &&
        hasTile(visitedTileKeys, tile.x, tile.y - 1) &&
        hasTile(visitedTileKeys, tile.x, tile.y + 1)
    );
}

function canExpandSquare(
    x1: number,
    y1: number,
    size: number,
    mode: 'same' | 'left' | 'up' | 'diagonal',
    visitedTileKeys: Set<string>
): boolean {
    if (mode === 'same') {
        const eastX = x1 + size - 1;
        const southY = y1 + size - 1;

        for (let y = y1; y < southY; y++) {
            if (!hasTile(visitedTileKeys, eastX, y)) {
                return false;
            }
        }

        for (let x = x1; x <= eastX; x++) {
            if (!hasTile(visitedTileKeys, x, southY)) {
                return false;
            }
        }

        return true;
    }

    if (mode === 'left') {
        const eastX = x1 + size - 1;
        const southY = y1 + size - 1;

        for (let y = y1; y <= southY; y++) {
            if (!hasTile(visitedTileKeys, x1, y)) {
                return false;
            }
        }

        for (let x = x1 + 1; x <= eastX; x++) {
            if (!hasTile(visitedTileKeys, x, southY)) {
                return false;
            }
        }

        return true;
    }

    if (mode === 'up') {
        const eastX = x1 + size - 1;
        const southY = y1 + size - 1;

        for (let x = x1; x <= eastX; x++) {
            if (!hasTile(visitedTileKeys, x, y1)) {
                return false;
            }
        }

        for (let y = y1 + 1; y <= southY; y++) {
            if (!hasTile(visitedTileKeys, eastX, y)) {
                return false;
            }
        }

        return true;
    }

    const eastX = x1 + size - 1;
    const southY = y1 + size - 1;

    for (let x = x1; x <= eastX; x++) {
        if (!hasTile(visitedTileKeys, x, y1)) {
            return false;
        }
    }

    for (let y = y1 + 1; y <= southY; y++) {
        if (!hasTile(visitedTileKeys, x1, y)) {
            return false;
        }
    }

    return true;
}

function getSquareTilesFromDetails(square: StatsHuntersSquareDetails): StatsHuntersTile[] {
    const tiles: StatsHuntersTile[] = [];

    for (let x = square.x1; x < square.x1 + square.size; x++) {
        for (let y = square.y1; y < square.y1 + square.size; y++) {
            tiles.push({ x, y });
        }
    }

    return tiles;
}

function getMaxSquareDetails(
    tile: StatsHuntersTile,
    visitedTileKeys: Set<string>
): StatsHuntersSquareDetails {
    const startKey = tileKey(tile);
    if (!visitedTileKeys.has(startKey)) {
        return {
            size: 0,
            x1: tile.x,
            y1: tile.y,
        };
    }

    let largest = 1;
    let currentStarts = new Set<string>([startKey]);

    for (let size = 2; ; size++) {
        const nextStarts = new Set<string>();

        for (const key of currentStarts) {
            const start = parseTileKey(key);

            if (canExpandSquare(start.x, start.y, size, 'same', visitedTileKeys)) {
                nextStarts.add(tileKey(start));
            }

            if (canExpandSquare(start.x - 1, start.y, size, 'left', visitedTileKeys)) {
                nextStarts.add(`${start.x - 1},${start.y}`);
            }

            if (canExpandSquare(start.x, start.y - 1, size, 'up', visitedTileKeys)) {
                nextStarts.add(`${start.x},${start.y - 1}`);
            }

            if (canExpandSquare(start.x - 1, start.y - 1, size, 'diagonal', visitedTileKeys)) {
                nextStarts.add(`${start.x - 1},${start.y - 1}`);
            }
        }

        if (nextStarts.size === 0) {
            const [bestStart] = Array.from(currentStarts).map(parseTileKey).sort(compareTiles);

            return {
                size: largest,
                x1: bestStart?.x ?? tile.x,
                y1: bestStart?.y ?? tile.y,
            };
        }

        largest = size;
        currentStarts = nextStarts;
    }
}

function getStatsHuntersTileAnalysis(
    tile: StatsHuntersTile,
    visitedTileKeys: Set<string>
): StatsHuntersTileAnalysis | null {
    if (!visitedTileKeys.has(tileKey(tile))) {
        return null;
    }

    return {
        clusterTiles: getClusterTiles(tile, visitedTileKeys),
        connectedTileCount: getConnectedTileCount(tile, visitedTileKeys),
        maxSquare: getMaxSquareDetails(tile, visitedTileKeys),
    };
}

export function getStatsHuntersTileInsight(
    tile: StatsHuntersTile,
    visitedTileKeys: Set<string>
): StatsHuntersTileInsight | null {
    const analysis = getStatsHuntersTileAnalysis(tile, visitedTileKeys);
    if (!analysis) {
        return null;
    }

    return {
        clusterSize: analysis.clusterTiles.length,
        connectedTileCount: analysis.connectedTileCount,
        maxSquareSize: analysis.maxSquare.size,
        maxSquareTileCount: analysis.maxSquare.size * analysis.maxSquare.size,
    };
}

export function getStatsHuntersTileHighlightData(
    tile: StatsHuntersTile,
    visitedTileKeys: Set<string>
): GeoJSON.FeatureCollection {
    const analysis = getStatsHuntersTileAnalysis(tile, visitedTileKeys);
    if (!analysis) {
        return emptyFeatureCollection();
    }

    const features: GeoJSON.Feature[] = [];
    const squareTiles =
        analysis.maxSquare.size > 0 ? getSquareTilesFromDetails(analysis.maxSquare) : [];
    const squareKeys = new Set(squareTiles.map(tileKey));
    const clusterTiles = excludeTiles(analysis.clusterTiles, squareKeys);

    if (squareTiles.length > 0) {
        features.push({
            type: 'Feature',
            geometry: {
                type: 'MultiPolygon',
                coordinates: tilesToMultiPolygonCoordinates(squareTiles),
            },
            properties: {
                kind: 'active-square',
                tileCount: squareTiles.length,
            },
        });
        features.push({
            type: 'Feature',
            geometry: squareToPolygon({
                x1: analysis.maxSquare.x1,
                y1: analysis.maxSquare.y1,
                x2: analysis.maxSquare.x1 + analysis.maxSquare.size - 1,
                y2: analysis.maxSquare.y1 + analysis.maxSquare.size - 1,
            }),
            properties: {
                kind: 'active-square-border',
            },
        });
    }

    if (clusterTiles.length > 0) {
        features.push({
            type: 'Feature',
            geometry: {
                type: 'MultiPolygon',
                coordinates: tilesToMultiPolygonCoordinates(clusterTiles),
            },
            properties: {
                kind: 'active-cluster',
                tileCount: clusterTiles.length,
            },
        });
        features.push({
            type: 'Feature',
            geometry: {
                type: 'MultiLineString',
                coordinates: tilesToExternalEdges(clusterTiles),
            },
            properties: {
                kind: 'active-cluster-outline',
            },
        });
    }

    return {
        type: 'FeatureCollection',
        features,
    };
}

/**
 * Compute only the external (non-shared) edges of a set of grid-aligned tiles.
 * For each tile, an edge is external if there is no adjacent tile on that side.
 */
function tilesToExternalEdges(tiles: StatsHuntersTile[]): GeoJSON.MultiLineString['coordinates'] {
    const tileSet = new Set(tiles.map(tileKey));
    const edges: GeoJSON.Position[][] = [];

    for (const tile of tiles) {
        const polygon = tileToGeoJSON([tile.x, tile.y, STATSHUNTERS_TILE_ZOOM]) as GeoJSON.Polygon;
        const ring = polygon.coordinates[0]; // [NW, SW, SE, NE, NW]

        // West edge (NW→SW): no neighbor at x-1
        if (!tileSet.has(`${tile.x - 1},${tile.y}`)) {
            edges.push([ring[0], ring[1]]);
        }
        // South edge (SW→SE): no neighbor at y+1
        if (!tileSet.has(`${tile.x},${tile.y + 1}`)) {
            edges.push([ring[1], ring[2]]);
        }
        // East edge (SE→NE): no neighbor at x+1
        if (!tileSet.has(`${tile.x + 1},${tile.y}`)) {
            edges.push([ring[2], ring[3]]);
        }
        // North edge (NE→NW): no neighbor at y-1
        if (!tileSet.has(`${tile.x},${tile.y - 1}`)) {
            edges.push([ring[3], ring[0]]);
        }
    }

    return edges;
}

function getSquareTiles(square: StatsHuntersSquare): StatsHuntersTile[] {
    const tiles: StatsHuntersTile[] = [];

    for (let x = square.x1; x <= square.x2; x++) {
        for (let y = square.y1; y <= square.y2; y++) {
            tiles.push({ x, y });
        }
    }

    return tiles;
}

function excludeTiles(tiles: StatsHuntersTile[], blockedKeys: Set<string>): StatsHuntersTile[] {
    return tiles.filter((tile) => !blockedKeys.has(tileKey(tile)));
}

function squareToPolygon(square: StatsHuntersSquare): GeoJSON.Polygon {
    const northWest = tileToGeoJSON([
        square.x1,
        square.y1,
        STATSHUNTERS_TILE_ZOOM,
    ]) as GeoJSON.Polygon;
    const northEast = tileToGeoJSON([
        square.x2,
        square.y1,
        STATSHUNTERS_TILE_ZOOM,
    ]) as GeoJSON.Polygon;
    const southWest = tileToGeoJSON([
        square.x1,
        square.y2,
        STATSHUNTERS_TILE_ZOOM,
    ]) as GeoJSON.Polygon;

    const minLng = northWest.coordinates[0][0][0];
    const maxLng = northEast.coordinates[0][2][0];
    const maxLat = northWest.coordinates[0][0][1];
    const minLat = southWest.coordinates[0][2][1];

    return {
        type: 'Polygon',
        coordinates: [
            [
                [minLng, maxLat],
                [maxLng, maxLat],
                [maxLng, minLat],
                [minLng, minLat],
                [minLng, maxLat],
            ],
        ],
    };
}

function toFeatureCollection(
    tiles: StatsHuntersTile[],
    square?: StatsHuntersSquare,
    cluster: StatsHuntersTile[] = []
): GeoJSON.FeatureCollection {
    const features: GeoJSON.Feature[] = [];
    const squareTiles = square ? getSquareTiles(square) : [];
    const squareKeys = new Set(squareTiles.map(tileKey));
    const clusterTiles = excludeTiles(cluster, squareKeys);
    const clusterKeys = new Set(clusterTiles.map(tileKey));
    const collectedTiles = excludeTiles(tiles, new Set([...squareKeys, ...clusterKeys]));

    if (collectedTiles.length > 0) {
        features.push({
            type: 'Feature',
            geometry: {
                type: 'MultiPolygon',
                coordinates: tilesToMultiPolygonCoordinates(collectedTiles),
            },
            properties: {
                kind: 'all',
                tileCount: collectedTiles.length,
            },
        });
        features.push({
            type: 'Feature',
            geometry: {
                type: 'MultiLineString',
                coordinates: tilesToExternalEdges(collectedTiles),
            },
            properties: {
                kind: 'all-outline',
            },
        });
    }

    if (square && squareTiles.length > 0) {
        features.push({
            type: 'Feature',
            geometry: {
                type: 'MultiPolygon',
                coordinates: tilesToMultiPolygonCoordinates(squareTiles),
            },
            properties: {
                kind: 'square',
                borderKind: 'square-border',
                tileCount: squareTiles.length,
                width: square.x2 - square.x1 + 1,
                height: square.y2 - square.y1 + 1,
            },
        });

        features.push({
            type: 'Feature',
            geometry: squareToPolygon(square),
            properties: {
                kind: 'square-border',
            },
        });
    }

    if (clusterTiles.length > 0) {
        features.push({
            type: 'Feature',
            geometry: {
                type: 'MultiPolygon',
                coordinates: tilesToMultiPolygonCoordinates(clusterTiles),
            },
            properties: {
                kind: 'cluster',
                tileCount: clusterTiles.length,
            },
        });
        features.push({
            type: 'Feature',
            geometry: {
                type: 'MultiLineString',
                coordinates: tilesToExternalEdges(clusterTiles),
            },
            properties: {
                kind: 'cluster-outline',
            },
        });
    }

    return {
        type: 'FeatureCollection',
        features,
    };
}

/**
 * Generate tile grid lines for z14 tiles within the given bounds.
 * Uses one vertical line per column boundary and one horizontal line per row
 * boundary for efficiency (O(columns + rows) instead of O(columns * rows)).
 */
export function generateTileGridLines(bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
}): GeoJSON.FeatureCollection {
    const features: GeoJSON.Feature[] = [];
    const z = STATSHUNTERS_TILE_ZOOM;
    const count = Math.pow(2, z);

    function lngToTileX(lng: number): number {
        return Math.floor(((lng + 180) / 360) * count);
    }

    function latToTileY(lat: number): number {
        const latRad = (lat * Math.PI) / 180;
        return Math.floor(
            ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * count
        );
    }

    function tileXToLng(x: number): number {
        return (x / count) * 360 - 180;
    }

    function tileYToLat(y: number): number {
        const a = Math.PI - (2 * Math.PI * y) / count;
        return (180 / Math.PI) * Math.atan(Math.sinh(a));
    }

    // y_min = northernmost tile index (smaller number), y_max = southernmost
    const x_min = Math.max(0, lngToTileX(bounds.west));
    const x_max = Math.min(count - 1, lngToTileX(bounds.east));
    const y_min = Math.max(0, latToTileY(bounds.north));
    const y_max = Math.min(count - 1, latToTileY(bounds.south));

    // Cap to avoid generating too many lines at extreme zoom-out
    const MAX_LINES = 400;
    const x_end = Math.min(x_max, x_min + MAX_LINES - 1);
    const y_end = Math.min(y_max, y_min + MAX_LINES - 1);

    const south_lat = tileYToLat(y_end + 1);
    const north_lat = tileYToLat(y_min);
    const west_lng = tileXToLng(x_min);
    const east_lng = tileXToLng(x_end + 1);

    // One vertical line per column boundary
    for (let x = x_min; x <= x_end + 1; x++) {
        const lng = tileXToLng(x);
        features.push({
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: [
                    [lng, south_lat],
                    [lng, north_lat],
                ],
            },
            properties: { kind: 'grid' },
        });
    }

    // One horizontal line per row boundary
    for (let y = y_min; y <= y_end + 1; y++) {
        const lat = tileYToLat(y);
        features.push({
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: [
                    [west_lng, lat],
                    [east_lng, lat],
                ],
            },
            properties: { kind: 'grid' },
        });
    }

    return {
        type: 'FeatureCollection',
        features,
    };
}

let lastLoadedKey = '';
let currentRequest: AbortController | null = null;

export const statsHuntersData = writable<GeoJSON.FeatureCollection>(emptyFeatureCollection());
export const statsHuntersLoading = writable(false);
export const statsHuntersError = writable<string | null>(null);
export const statsHuntersTileCount = writable(0);
export const statsHuntersVisitedTileKeys = writable<Set<string>>(new Set());

export function routeTilesToFeatureCollection(
    tiles: StatsHuntersTile[]
): GeoJSON.FeatureCollection {
    if (tiles.length === 0) {
        return emptyFeatureCollection();
    }

    return {
        type: 'FeatureCollection',
        features: [
            {
                type: 'Feature',
                geometry: {
                    type: 'MultiPolygon',
                    coordinates: tilesToMultiPolygonCoordinates(tiles),
                },
                properties: {
                    kind: 'route-new',
                    tileCount: tiles.length,
                },
            },
            {
                type: 'Feature',
                geometry: {
                    type: 'MultiLineString',
                    coordinates: tilesToExternalEdges(tiles),
                },
                properties: {
                    kind: 'route-new-outline',
                },
            },
        ],
    };
}

function getAllVisitedTileKeys(
    tiles: StatsHuntersTile[],
    square?: StatsHuntersSquare,
    cluster: StatsHuntersTile[] = []
): Set<string> {
    const keys = new Set<string>();

    for (const tile of tiles) {
        keys.add(tileKey(tile));
    }

    for (const tile of cluster) {
        keys.add(tileKey(tile));
    }

    if (square) {
        for (const tile of getSquareTiles(square)) {
            keys.add(tileKey(tile));
        }
    }

    return keys;
}

export function resetStatsHuntersTiles() {
    currentRequest?.abort();
    currentRequest = null;
    lastLoadedKey = '';
    statsHuntersData.set(emptyFeatureCollection());
    statsHuntersLoading.set(false);
    statsHuntersError.set(null);
    statsHuntersTileCount.set(0);
    statsHuntersVisitedTileKeys.set(new Set());
}

export async function loadStatsHuntersTiles(apiKey: string) {
    const trimmedApiKey = apiKey.trim();
    if (trimmedApiKey.length === 0) {
        resetStatsHuntersTiles();
        return;
    }

    if (trimmedApiKey === lastLoadedKey && currentRequest === null) {
        return;
    }

    currentRequest?.abort();
    const controller = new AbortController();
    currentRequest = controller;

    statsHuntersLoading.set(true);
    statsHuntersError.set(null);

    try {
        const response = await fetch(
            `https://www.statshunters.com/api/${encodeURIComponent(trimmedApiKey)}/tiles`,
            {
                signal: controller.signal,
                cache: 'no-store',
            }
        );

        if (!response.ok) {
            throw new Error(`StatsHunters request failed with ${response.status}`);
        }

        const payload = (await response.json()) as StatsHuntersResponse;
        const tiles = Array.isArray(payload.tiles) ? payload.tiles : [];
        const cluster = Array.isArray(payload.cluster) ? payload.cluster : [];

        statsHuntersData.set(toFeatureCollection(tiles, payload.square, cluster));
        statsHuntersVisitedTileKeys.set(getAllVisitedTileKeys(tiles, payload.square, cluster));
        statsHuntersTileCount.set(tiles.length);
        lastLoadedKey = trimmedApiKey;
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
            return;
        }

        statsHuntersData.set(emptyFeatureCollection());
        statsHuntersTileCount.set(0);
        statsHuntersVisitedTileKeys.set(new Set());
        statsHuntersError.set(
            error instanceof Error ? error.message : 'Failed to load StatsHunters tiles.'
        );
        lastLoadedKey = '';
    } finally {
        if (currentRequest === controller) {
            currentRequest = null;
            statsHuntersLoading.set(false);
        }
    }
}
