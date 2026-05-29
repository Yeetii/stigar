const EARTH_RADIUS_METERS = 6371008.8;

const TRAIL_HIGHWAY_TYPES = new Set([
    'path',
    'footway',
    'pedestrian',
    'cycleway',
    'bridleway',
    'steps',
]);

const TRACK_HIGHWAY_TYPES = new Set(['track']);

type Coordinate = [number, number];

type FeatureLike = {
    id?: unknown;
    properties?: Record<string, unknown> | null;
    geometry?: GeoJSON.Geometry | null;
};

export type HighwaySelectionBounds = {
    west: number;
    south: number;
    east: number;
    north: number;
};

export type HighwaySelectionStats = {
    totalLengthMeters: number;
    visitedLengthMeters: number;
    visitedPercent: number;
    totalTrailLengthMeters: number;
    visitedTrailLengthMeters: number;
    visitedTrailPercent: number;
    totalTrackLengthMeters: number;
    visitedTrackLengthMeters: number;
    visitedTrackPercent: number;
};

type AggregatedHighway = {
    highway: string;
    clippedLengthMeters: number;
    visited: boolean;
};

function normalizePathId(value: unknown): string | null {
    if (typeof value === 'bigint') {
        return value.toString();
    }

    if (typeof value !== 'string') {
        return null;
    }

    const trimmed = value.trim();
    if (trimmed.length === 0) {
        return null;
    }

    const withoutWayPrefix = trimmed.startsWith('way:') ? trimmed.slice('way:'.length) : trimmed;
    const compositeIdSuffix = withoutWayPrefix.match(/-(\d+)$/)?.[1];
    return compositeIdSuffix ?? withoutWayPrefix;
}

function resolveFeatureId(feature: FeatureLike): string | null {
    return (
        normalizePathId(feature.properties?.osmId) ??
        normalizePathId(feature.properties?.pathId) ??
        normalizePathId(feature.properties?.rawFeatureId) ??
        normalizePathId(feature.id)
    );
}

function resolveHighwayType(feature: FeatureLike): string {
    const highway = feature.properties?.highway;
    return typeof highway === 'string' && highway.trim().length > 0 ? highway : 'missing';
}

function clampPercent(numerator: number, denominator: number): number {
    if (denominator <= 0) {
        return 0;
    }

    return (numerator / denominator) * 100;
}

function haversineDistanceMeters(start: Coordinate, end: Coordinate): number {
    const [startLon, startLat] = start;
    const [endLon, endLat] = end;
    const lat1 = (startLat * Math.PI) / 180;
    const lat2 = (endLat * Math.PI) / 180;
    const dLat = ((endLat - startLat) * Math.PI) / 180;
    const dLon = ((endLon - startLon) * Math.PI) / 180;
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const a = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
    return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

function computeOutCode(point: Coordinate, bounds: HighwaySelectionBounds): number {
    const [x, y] = point;
    let code = 0;

    if (x < bounds.west) code |= 1;
    else if (x > bounds.east) code |= 2;

    if (y < bounds.south) code |= 4;
    else if (y > bounds.north) code |= 8;

    return code;
}

function clipSegmentToBounds(
    start: Coordinate,
    end: Coordinate,
    bounds: HighwaySelectionBounds
): [Coordinate, Coordinate] | null {
    let [x0, y0] = start;
    let [x1, y1] = end;
    let outCode0 = computeOutCode(start, bounds);
    let outCode1 = computeOutCode(end, bounds);

    while (true) {
        if ((outCode0 | outCode1) === 0) {
            return [
                [x0, y0],
                [x1, y1],
            ];
        }

        if ((outCode0 & outCode1) !== 0) {
            return null;
        }

        const outCode = outCode0 !== 0 ? outCode0 : outCode1;
        let x = 0;
        let y = 0;

        if (outCode & 8) {
            x = x0 + ((x1 - x0) * (bounds.north - y0)) / (y1 - y0);
            y = bounds.north;
        } else if (outCode & 4) {
            x = x0 + ((x1 - x0) * (bounds.south - y0)) / (y1 - y0);
            y = bounds.south;
        } else if (outCode & 2) {
            y = y0 + ((y1 - y0) * (bounds.east - x0)) / (x1 - x0);
            x = bounds.east;
        } else {
            y = y0 + ((y1 - y0) * (bounds.west - x0)) / (x1 - x0);
            x = bounds.west;
        }

        if (outCode === outCode0) {
            x0 = x;
            y0 = y;
            outCode0 = computeOutCode([x0, y0], bounds);
        } else {
            x1 = x;
            y1 = y;
            outCode1 = computeOutCode([x1, y1], bounds);
        }
    }
}

function clippedLineLengthMeters(
    coordinates: Coordinate[],
    bounds: HighwaySelectionBounds
): number {
    let total = 0;

    for (let index = 0; index < coordinates.length - 1; index++) {
        const clipped = clipSegmentToBounds(coordinates[index], coordinates[index + 1], bounds);
        if (!clipped) {
            continue;
        }

        total += haversineDistanceMeters(clipped[0], clipped[1]);
    }

    return total;
}

function clippedGeometryLengthMeters(
    geometry: GeoJSON.Geometry | null | undefined,
    bounds: HighwaySelectionBounds
): number {
    if (!geometry) {
        return 0;
    }

    if (geometry.type === 'LineString') {
        return clippedLineLengthMeters(geometry.coordinates as Coordinate[], bounds);
    }

    if (geometry.type === 'MultiLineString') {
        return geometry.coordinates.reduce(
            (total, line) => total + clippedLineLengthMeters(line as Coordinate[], bounds),
            0
        );
    }

    return 0;
}

export function computeVisitedHighwaySelectionStats(
    features: FeatureLike[],
    visitedPathIds: Set<string>,
    bounds: HighwaySelectionBounds
): HighwaySelectionStats {
    const highways = new Map<string, AggregatedHighway>();

    for (const feature of features) {
        const featureId = resolveFeatureId(feature);
        if (!featureId) {
            continue;
        }

        const clippedLengthMeters = clippedGeometryLengthMeters(feature.geometry, bounds);
        if (clippedLengthMeters <= 0) {
            continue;
        }

        const current = highways.get(featureId);
        if (current) {
            current.clippedLengthMeters += clippedLengthMeters;
            continue;
        }

        highways.set(featureId, {
            highway: resolveHighwayType(feature),
            clippedLengthMeters,
            visited: visitedPathIds.has(featureId),
        });
    }

    let totalLengthMeters = 0;
    let visitedLengthMeters = 0;
    let totalTrailLengthMeters = 0;
    let visitedTrailLengthMeters = 0;
    let totalTrackLengthMeters = 0;
    let visitedTrackLengthMeters = 0;

    for (const highway of highways.values()) {
        totalLengthMeters += highway.clippedLengthMeters;
        if (highway.visited) {
            visitedLengthMeters += highway.clippedLengthMeters;
        }

        if (TRAIL_HIGHWAY_TYPES.has(highway.highway)) {
            totalTrailLengthMeters += highway.clippedLengthMeters;
            if (highway.visited) {
                visitedTrailLengthMeters += highway.clippedLengthMeters;
            }
        }

        if (TRACK_HIGHWAY_TYPES.has(highway.highway)) {
            totalTrackLengthMeters += highway.clippedLengthMeters;
            if (highway.visited) {
                visitedTrackLengthMeters += highway.clippedLengthMeters;
            }
        }
    }

    return {
        totalLengthMeters,
        visitedLengthMeters,
        visitedPercent: clampPercent(visitedLengthMeters, totalLengthMeters),
        totalTrailLengthMeters,
        visitedTrailLengthMeters,
        visitedTrailPercent: clampPercent(visitedTrailLengthMeters, totalTrailLengthMeters),
        totalTrackLengthMeters,
        visitedTrackLengthMeters,
        visitedTrackPercent: clampPercent(visitedTrackLengthMeters, totalTrackLengthMeters),
    };
}
