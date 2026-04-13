type Position = [number, number];
type LocalPoint = { x: number; y: number };
type LocalRing = LocalPoint[];
type LocalPolygon = LocalRing[];

type LabelGeometry = {
    position: Position;
    angle: number;
    size: number;
};
type LabelPlacement = {
    position: Position;
    angle: number;
    dimensions: { width: number; height: number };
};

const METERS_PER_DEGREE_LAT = 111_320;
const MIN_LABEL_SIZE = 10;
const MAX_LABEL_SIZE = 64;
const LABEL_PADDING = 0.9;
const WIDTH_FILL_FACTOR = 3;
const HEIGHT_SAFETY_FACTOR = 0.92;
const ANGLE_QUANTIZATION_DEGREES = 5;
const RECTANGLE_INITIAL_SCALE = 0.85;
const RECTANGLE_SHRINK_FACTOR = 0.88;
const MAX_RECTANGLE_SHRINK_ATTEMPTS = 4;
const DISTANCE_EPSILON = 1e-6;
const labelPlacementCache = new WeakMap<GeoJSON.Feature, LabelPlacement | null>();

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
    const cachedPlacement = labelPlacementCache.get(feature);
    const placement =
        cachedPlacement === undefined ? createLabelPlacement(feature) : cachedPlacement;

    if (cachedPlacement === undefined) {
        labelPlacementCache.set(feature, placement);
    }

    if (!placement) {
        return null;
    }

    const latitude = placement.position[1];
    const labelSize = getLabelSizePx(name, placement.dimensions, zoom, latitude);
    if (labelSize < MIN_LABEL_SIZE) {
        return null;
    }

    return {
        position: placement.position,
        angle: placement.angle,
        size: Math.round(labelSize * 10) / 10,
    };
}

function createLabelPlacement(feature: GeoJSON.Feature): LabelPlacement | null {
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

    const centroid = getPolygonCentroid(localPolygon[0]);

    const best = findBestCenteredRectangle(localPolygon, centroid);
    if (!best) {
        return null;
    }

    return {
        position: [
            reference[0] + centroid.x / metersPerDegreeLon,
            reference[1] + centroid.y / METERS_PER_DEGREE_LAT,
        ],
        angle: best.angle,
        dimensions: best.dimensions,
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

function findBestCenteredRectangle(polygon: LocalPolygon, anchor: LocalPoint) {
    let best: { angle: number; dimensions: { width: number; height: number }; area: number } | null = null;
    const candidateAngles = getCandidateAngles(polygon[0]);

    for (const candidateAngle of candidateAngles) {
        const normalizedAngle = normalizeTextAngle(candidateAngle);
        const dimensions = maximizeCenteredRectangleForAngle(polygon, anchor, normalizedAngle);
        const area = dimensions.width * dimensions.height;

        if (area <= DISTANCE_EPSILON) {
            continue;
        }

        if (
            !best ||
            area > best.area + DISTANCE_EPSILON ||
            (Math.abs(area - best.area) <= DISTANCE_EPSILON &&
                dimensions.width > best.dimensions.width + DISTANCE_EPSILON)
        ) {
            best = {
                angle: normalizedAngle,
                dimensions,
                area,
            };
        }
    }

    return best;
}

function getCandidateAngles(ring: LocalRing) {
    const quantizedAngles = new Set<number>([0, 45, -45, 90]);

    for (let index = 0; index < ring.length - 1; index++) {
        const start = ring[index];
        const end = ring[index + 1];
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.hypot(dx, dy);

        if (length <= DISTANCE_EPSILON) {
            continue;
        }

        const edgeAngle = normalizeTextAngle((Math.atan2(dy, dx) * 180) / Math.PI);
        quantizedAngles.add(quantizeAngle(edgeAngle));
        quantizedAngles.add(quantizeAngle(edgeAngle + 90));
    }

    return [...quantizedAngles];
}

function quantizeAngle(angle: number) {
    const normalizedAngle = normalizeTextAngle(angle);
    return normalizeTextAngle(
        Math.round(normalizedAngle / ANGLE_QUANTIZATION_DEGREES) * ANGLE_QUANTIZATION_DEGREES
    );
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

function maximizeCenteredRectangleForAngle(polygon: LocalPolygon, anchor: LocalPoint, angle: number) {
    const radians = (angle * Math.PI) / 180;
    const widthDirection = { x: Math.cos(radians), y: Math.sin(radians) };
    const heightDirection = { x: -Math.sin(radians), y: Math.cos(radians) };
    const widthBounds = getLineBounds(polygon, anchor, widthDirection);
    const heightBounds = getLineBounds(polygon, anchor, heightDirection);

    if (!widthBounds || !heightBounds) {
        return { width: 0, height: 0 };
    }

    const halfWidthMax = Math.min(widthBounds.positive, -widthBounds.negative);
    const halfHeightMax = Math.min(heightBounds.positive, -heightBounds.negative);

    if (halfWidthMax <= DISTANCE_EPSILON || halfHeightMax <= DISTANCE_EPSILON) {
        return { width: 0, height: 0 };
    }

    let halfWidth = halfWidthMax * RECTANGLE_INITIAL_SCALE;
    let halfHeight = halfHeightMax * RECTANGLE_INITIAL_SCALE;

    for (let attempt = 0; attempt <= MAX_RECTANGLE_SHRINK_ATTEMPTS; attempt++) {
        if (rectangleFits(polygon, anchor, widthDirection, heightDirection, halfWidth, halfHeight)) {
            break;
        }

        halfWidth *= RECTANGLE_SHRINK_FACTOR;
        halfHeight *= RECTANGLE_SHRINK_FACTOR;
    }

    return {
        width: halfWidth * 2,
        height: halfHeight * 2,
    };
}

function rectangleFits(
    polygon: LocalPolygon,
    anchor: LocalPoint,
    widthDirection: LocalPoint,
    heightDirection: LocalPoint,
    halfWidth: number,
    halfHeight: number
) {
    const corners: LocalPoint[] = [
        {
            x: anchor.x + widthDirection.x * halfWidth + heightDirection.x * halfHeight,
            y: anchor.y + widthDirection.y * halfWidth + heightDirection.y * halfHeight,
        },
        {
            x: anchor.x + widthDirection.x * halfWidth - heightDirection.x * halfHeight,
            y: anchor.y + widthDirection.y * halfWidth - heightDirection.y * halfHeight,
        },
        {
            x: anchor.x - widthDirection.x * halfWidth + heightDirection.x * halfHeight,
            y: anchor.y - widthDirection.y * halfWidth + heightDirection.y * halfHeight,
        },
        {
            x: anchor.x - widthDirection.x * halfWidth - heightDirection.x * halfHeight,
            y: anchor.y - widthDirection.y * halfWidth - heightDirection.y * halfHeight,
        },
    ];

    return corners.every((corner) => isPointInsidePolygon(corner, polygon));
}

function getLineBounds(polygon: LocalPolygon, anchor: LocalPoint, direction: LocalPoint) {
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
        return null;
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
        return null;
    }

    return { negative, positive };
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

    const estimatedTextLength = estimateTextLength(name);
    if (estimatedTextLength <= DISTANCE_EPSILON || widthPx < 24 || heightPx < 12) {
        return 0;
    }

    // Rough edge-to-edge sizing: width / text length ~= font size.
    const sizeByWidth = (widthPx * WIDTH_FILL_FACTOR) / estimatedTextLength;
    const sizeByHeight = heightPx * HEIGHT_SAFETY_FACTOR;
    return Math.min(MAX_LABEL_SIZE, Math.max(0, Math.min(sizeByWidth, sizeByHeight)));
}

function getMetersPerPixel(latitude: number, zoom: number) {
    return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}

function estimateTextLength(text: string) {
    let length = 0;

    for (const character of text) {
        if (character === ' ') {
            length += 0.42;
            continue;
        }

        if (character === '-' || character === '/' || character === '_') {
            length += 0.5;
            continue;
        }

        if (/[MW@#]/.test(character)) {
            length += 1.05;
            continue;
        }

        if (/[mw]/.test(character)) {
            length += 0.9;
            continue;
        }

        if (/[A-Z]/.test(character)) {
            length += 0.78;
            continue;
        }

        if (/[0-9]/.test(character)) {
            length += 0.68;
            continue;
        }

        length += 0.64;
    }

    return length;
}
