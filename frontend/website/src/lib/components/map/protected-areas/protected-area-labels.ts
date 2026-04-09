type Position = [number, number];
type LocalPoint = { x: number; y: number };
type LocalRing = LocalPoint[];
type LocalPolygon = LocalRing[];

type LabelGeometry = {
    position: Position;
    angle: number;
    size: number;
};

const METERS_PER_DEGREE_LAT = 111_320;
const MIN_LABEL_SIZE = 10;
const MAX_LABEL_SIZE = 64;
const LABEL_PADDING = 0.9;
const WIDTH_SAFETY_FACTOR = 1;
const HEIGHT_SAFETY_FACTOR = 0.8;
const GRID_STEPS = 10;
const DISTANCE_EPSILON = 1e-6;

export function buildProtectedAreaLabelData(
    data: GeoJSON.FeatureCollection,
    zoom: number
): GeoJSON.FeatureCollection<GeoJSON.Point> {
    return {
        type: 'FeatureCollection',
        features: data.features.flatMap((feature) => {
            const properties = (feature.properties ?? {}) as Record<string, unknown>;
            const name = typeof properties.name === 'string' ? properties.name.trim() : '';

            if (!name) {
                return [];
            }

            const geometry = buildLabelGeometry(feature, name, zoom);
            if (!geometry) {
                return [];
            }

            return [
                {
                    type: 'Feature',
                    id: feature.id,
                    geometry: {
                        type: 'Point',
                        coordinates: geometry.position,
                    },
                    properties: {
                        ...properties,
                        labelAngle: geometry.angle,
                        labelSize: geometry.size,
                    },
                } satisfies GeoJSON.Feature<GeoJSON.Point>,
            ];
        }),
    };
}

function buildLabelGeometry(
    feature: GeoJSON.Feature,
    name: string,
    zoom: number
): LabelGeometry | null {
    const polygon = getLargestPolygon(feature.geometry);
    if (!polygon) {
        return null;
    }

    const reference = getReferencePoint(polygon[0]);
    const metersPerDegreeLon = METERS_PER_DEGREE_LAT * Math.cos((reference[1] * Math.PI) / 180);

    if (!Number.isFinite(metersPerDegreeLon) || Math.abs(metersPerDegreeLon) < DISTANCE_EPSILON) {
        return null;
    }

    const localPolygon = polygon.map((ring) =>
        ring.map(([lng, lat]) => ({
            x: (lng - reference[0]) * metersPerDegreeLon,
            y: (lat - reference[1]) * METERS_PER_DEGREE_LAT,
        }))
    );

    const anchor = findLabelAnchor(localPolygon);
    if (!anchor) {
        return null;
    }

    let angle = normalizeTextAngle(getPrincipalAxisAngle(localPolygon[0]));
    let dimensions = getInteriorDimensions(localPolygon, anchor, angle);
    const rotatedDimensions = getInteriorDimensions(localPolygon, anchor, angle + 90);

    if (
        rotatedDimensions.width > dimensions.width &&
        rotatedDimensions.height >= dimensions.height
    ) {
        angle = normalizeTextAngle(angle + 90);
        dimensions = rotatedDimensions;
    }

    const labelSize = getLabelSizePx(name, dimensions, zoom, reference[1]);
    if (labelSize < MIN_LABEL_SIZE) {
        return null;
    }

    return {
        position: [
            reference[0] + anchor.x / metersPerDegreeLon,
            reference[1] + anchor.y / METERS_PER_DEGREE_LAT,
        ],
        angle,
        size: Math.round(labelSize * 10) / 10,
    };
}

function getLargestPolygon(geometry: GeoJSON.Geometry | null | undefined): Position[][] | null {
    if (!geometry) {
        return null;
    }

    if (geometry.type === 'Polygon') {
        return geometry.coordinates as Position[][];
    }

    if (geometry.type !== 'MultiPolygon') {
        return null;
    }

    let largestPolygon: Position[][] | null = null;
    let largestArea = 0;

    for (const polygon of geometry.coordinates) {
        const area = Math.abs(getRingArea(polygon[0] as Position[]));
        if (area > largestArea) {
            largestArea = area;
            largestPolygon = polygon as Position[][];
        }
    }

    return largestPolygon;
}

function getReferencePoint(ring: Position[]) {
    let lngSum = 0;
    let latSum = 0;

    for (const [lng, lat] of ring) {
        lngSum += lng;
        latSum += lat;
    }

    return [lngSum / ring.length, latSum / ring.length] as Position;
}

function getRingArea(ring: Position[]) {
    let area = 0;

    for (let index = 0; index < ring.length - 1; index++) {
        const current = ring[index];
        const next = ring[index + 1];
        area += current[0] * next[1] - next[0] * current[1];
    }

    return area / 2;
}

function findLabelAnchor(polygon: LocalPolygon) {
    const outerRing = polygon[0];
    const centroid = getPolygonCentroid(outerRing);
    const bbox = getRingBounds(outerRing);
    const candidates: LocalPoint[] = [
        centroid,
        { x: (bbox.minX + bbox.maxX) / 2, y: (bbox.minY + bbox.maxY) / 2 },
    ];

    for (let xStep = 0; xStep <= GRID_STEPS; xStep++) {
        const x = bbox.minX + ((bbox.maxX - bbox.minX) * xStep) / GRID_STEPS;
        for (let yStep = 0; yStep <= GRID_STEPS; yStep++) {
            const y = bbox.minY + ((bbox.maxY - bbox.minY) * yStep) / GRID_STEPS;
            candidates.push({ x, y });
        }
    }

    let bestCandidate: LocalPoint | null = null;
    let bestScore = -Infinity;

    for (const candidate of candidates) {
        if (!isPointInsidePolygon(candidate, polygon)) {
            continue;
        }

        const distance = getDistanceToBoundary(candidate, polygon);
        if (distance > bestScore) {
            bestScore = distance;
            bestCandidate = candidate;
        }
    }

    return bestCandidate;
}

function getPolygonCentroid(ring: LocalRing) {
    let area = 0;
    let x = 0;
    let y = 0;

    for (let index = 0; index < ring.length - 1; index++) {
        const current = ring[index];
        const next = ring[index + 1];
        const cross = current.x * next.y - next.x * current.y;
        area += cross;
        x += (current.x + next.x) * cross;
        y += (current.y + next.y) * cross;
    }

    if (Math.abs(area) < DISTANCE_EPSILON) {
        return { ...ring[0] };
    }

    return {
        x: x / (3 * area),
        y: y / (3 * area),
    };
}

function getRingBounds(ring: LocalRing) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const point of ring) {
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);
    }

    return { minX, minY, maxX, maxY };
}

function isPointInsidePolygon(point: LocalPoint, polygon: LocalPolygon) {
    if (!isPointInsideRing(point, polygon[0])) {
        return false;
    }

    for (let index = 1; index < polygon.length; index++) {
        if (isPointInsideRing(point, polygon[index])) {
            return false;
        }
    }

    return true;
}

function isPointInsideRing(point: LocalPoint, ring: LocalRing) {
    let inside = false;

    for (
        let currentIndex = 0, previousIndex = ring.length - 1;
        currentIndex < ring.length;
        previousIndex = currentIndex++
    ) {
        const current = ring[currentIndex];
        const previous = ring[previousIndex];
        const intersects =
            current.y > point.y !== previous.y > point.y &&
            point.x <
                ((previous.x - current.x) * (point.y - current.y)) /
                    (previous.y - current.y + DISTANCE_EPSILON) +
                    current.x;

        if (intersects) {
            inside = !inside;
        }
    }

    return inside;
}

function getDistanceToBoundary(point: LocalPoint, polygon: LocalPolygon) {
    let bestDistance = Infinity;

    for (const ring of polygon) {
        for (let index = 0; index < ring.length - 1; index++) {
            bestDistance = Math.min(
                bestDistance,
                getDistanceToSegment(point, ring[index], ring[index + 1])
            );
        }
    }

    return bestDistance;
}

function getDistanceToSegment(point: LocalPoint, start: LocalPoint, end: LocalPoint) {
    const deltaX = end.x - start.x;
    const deltaY = end.y - start.y;
    const lengthSquared = deltaX * deltaX + deltaY * deltaY;

    if (lengthSquared < DISTANCE_EPSILON) {
        return Math.hypot(point.x - start.x, point.y - start.y);
    }

    const t = Math.max(
        0,
        Math.min(1, ((point.x - start.x) * deltaX + (point.y - start.y) * deltaY) / lengthSquared)
    );

    const projectionX = start.x + deltaX * t;
    const projectionY = start.y + deltaY * t;
    return Math.hypot(point.x - projectionX, point.y - projectionY);
}

function getPrincipalAxisAngle(ring: LocalRing) {
    const centroid = getPolygonCentroid(ring);
    let xx = 0;
    let yy = 0;
    let xy = 0;
    let count = 0;

    for (const point of ring) {
        const deltaX = point.x - centroid.x;
        const deltaY = point.y - centroid.y;
        xx += deltaX * deltaX;
        yy += deltaY * deltaY;
        xy += deltaX * deltaY;
        count++;
    }

    if (count === 0) {
        return 0;
    }

    return (Math.atan2(2 * xy, xx - yy) * 90) / Math.PI;
}

function normalizeTextAngle(angle: number) {
    let normalized = ((angle % 180) + 180) % 180;
    if (normalized > 90) {
        normalized -= 180;
    }
    if (normalized < -90) {
        normalized += 180;
    }
    return normalized;
}

function getInteriorDimensions(polygon: LocalPolygon, anchor: LocalPoint, angle: number) {
    const radians = (angle * Math.PI) / 180;
    const width = getLineSpan(polygon, anchor, { x: Math.cos(radians), y: Math.sin(radians) });
    const height = getLineSpan(polygon, anchor, { x: -Math.sin(radians), y: Math.cos(radians) });

    return { width, height };
}

function getLineSpan(polygon: LocalPolygon, anchor: LocalPoint, direction: LocalPoint) {
    const intersections: number[] = [];

    for (const ring of polygon) {
        for (let index = 0; index < ring.length - 1; index++) {
            const start = ring[index];
            const end = ring[index + 1];
            const segment = { x: end.x - start.x, y: end.y - start.y };
            const denominator = cross(direction, segment);

            if (Math.abs(denominator) < DISTANCE_EPSILON) {
                continue;
            }

            const delta = { x: start.x - anchor.x, y: start.y - anchor.y };
            const t = cross(delta, segment) / denominator;
            const u = cross(delta, direction) / denominator;

            if (u >= -DISTANCE_EPSILON && u <= 1 + DISTANCE_EPSILON) {
                intersections.push(t);
            }
        }
    }

    if (intersections.length < 2) {
        return 0;
    }

    intersections.sort((left, right) => left - right);

    let negative = -Infinity;
    let positive = Infinity;

    for (const value of intersections) {
        if (value <= DISTANCE_EPSILON) {
            negative = Math.max(negative, value);
        }
        if (value >= -DISTANCE_EPSILON) {
            positive = Math.min(positive, value);
        }
    }

    if (!Number.isFinite(negative) || !Number.isFinite(positive)) {
        return 0;
    }

    return Math.max(0, positive - negative);
}

function cross(left: LocalPoint, right: LocalPoint) {
    return left.x * right.y - left.y * right.x;
}

function getLabelSizePx(
    name: string,
    dimensions: { width: number; height: number },
    zoom: number,
    latitude: number
) {
    const metersPerPixel = getMetersPerPixel(latitude, zoom);
    if (metersPerPixel <= DISTANCE_EPSILON) {
        return 0;
    }

    const widthPx = (dimensions.width * LABEL_PADDING) / metersPerPixel;
    const heightPx = (dimensions.height * LABEL_PADDING) / metersPerPixel;

    if (!Number.isFinite(widthPx) || !Number.isFinite(heightPx)) {
        return 0;
    }

    const estimatedTextWidth = estimateTextWidth(name);
    if (estimatedTextWidth <= DISTANCE_EPSILON || widthPx < 24 || heightPx < 12) {
        return 0;
    }

    const sizeByWidth = (widthPx * WIDTH_SAFETY_FACTOR) / estimatedTextWidth;
    const sizeByHeight = heightPx * HEIGHT_SAFETY_FACTOR;
    return Math.min(MAX_LABEL_SIZE, Math.max(0, Math.min(sizeByWidth, sizeByHeight)));
}

function getMetersPerPixel(latitude: number, zoom: number) {
    return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}

function estimateTextWidth(text: string) {
    let width = 0;

    for (const character of text) {
        if (character === ' ') {
            width += 0.34;
            continue;
        }

        if (character === '-' || character === '/' || character === '_') {
            width += 0.4;
            continue;
        }

        if (/[MW]/.test(character)) {
            width += 0.95;
            continue;
        }

        if (/[mw]/.test(character)) {
            width += 0.82;
            continue;
        }

        if (/[A-Z]/.test(character)) {
            width += 0.72;
            continue;
        }

        if (/[0-9]/.test(character)) {
            width += 0.62;
            continue;
        }

        width += 0.58;
    }

    return width;
}
