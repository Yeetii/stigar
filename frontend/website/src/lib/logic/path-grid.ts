/**
 * Spatial helpers for matching route points to nearby OSM path features.
 */

const MATCH_THRESHOLD_M = 50;
const GRID_CELL_DEG = 0.005; // ~500 m

const DEG2RAD = Math.PI / 180;
const R_EARTH = 6_371_000;

type PathGeometry = GeoJSON.LineString | GeoJSON.MultiLineString;

function haversine(lon1: number, lat1: number, lon2: number, lat2: number): number {
    const dLat = (lat2 - lat1) * DEG2RAD;
    const dLon = (lon2 - lon1) * DEG2RAD;
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.sin(dLon / 2) ** 2;
    return R_EARTH * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointToSegmentDist(
    px: number,
    py: number,
    ax: number,
    ay: number,
    bx: number,
    by: number
): number {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return haversine(px, py, ax, ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    return haversine(px, py, ax + t * dx, ay + t * dy);
}

export type PathGrid = Map<string, GeoJSON.Feature[]>;

function isPathGeometry(geometry: GeoJSON.Geometry | null | undefined): geometry is PathGeometry {
    return geometry?.type === 'LineString' || geometry?.type === 'MultiLineString';
}

function getPathLines(geometry: PathGeometry): number[][][] {
    return geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
}

function getPathId(feature: GeoJSON.Feature): string | null {
    const rawFeatureId = feature.properties?.rawFeatureId;
    if (typeof rawFeatureId === 'string' && rawFeatureId.length > 0) {
        return rawFeatureId;
    }

    const osmId = feature.properties?.osmId;
    if (typeof osmId === 'string' && osmId.length > 0) {
        return osmId;
    }

    return feature.id == null ? null : String(feature.id);
}

function cellKey(lon: number, lat: number): string {
    return `${Math.floor(lon / GRID_CELL_DEG)},${Math.floor(lat / GRID_CELL_DEG)}`;
}

export function buildPathGrid(features: GeoJSON.Feature[]): PathGrid {
    const grid: PathGrid = new Map();
    for (const f of features) {
        if (!isPathGeometry(f.geometry)) continue;
        const seen = new Set<string>();
        for (const line of getPathLines(f.geometry)) {
            for (const coordinate of line) {
                const key = cellKey(coordinate[0], coordinate[1]);
                if (seen.has(key)) continue;
                seen.add(key);
                let bucket = grid.get(key);
                if (!bucket) {
                    bucket = [];
                    grid.set(key, bucket);
                }
                bucket.push(f);
            }
        }
    }
    return grid;
}

export function nearestPathId(lon: number, lat: number, grid: PathGrid): string | null {
    const cx = Math.floor(lon / GRID_CELL_DEG);
    const cy = Math.floor(lat / GRID_CELL_DEG);
    let bestDist = MATCH_THRESHOLD_M;
    let bestId: string | null = null;

    for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
            const bucket = grid.get(`${cx + dx},${cy + dy}`);
            if (!bucket) continue;
            for (const f of bucket) {
                if (!isPathGeometry(f.geometry)) continue;
                for (const line of getPathLines(f.geometry)) {
                    for (let i = 0; i < line.length - 1; i++) {
                        const d = pointToSegmentDist(
                            lon,
                            lat,
                            line[i][0],
                            line[i][1],
                            line[i + 1][0],
                            line[i + 1][1]
                        );
                        if (d < bestDist) {
                            bestDist = d;
                            bestId = getPathId(f);
                            if (d < 5) return bestId; // close enough, short-circuit
                        }
                    }
                }
            }
        }
    }
    return bestId;
}
