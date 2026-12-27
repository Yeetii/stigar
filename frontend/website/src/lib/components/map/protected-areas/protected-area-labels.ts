type Position = [number, number];
type LocalPoint = { x: number; y: number };
type LocalRing = LocalPoint[];
type LocalPolygon = LocalRing[];

type LabelGeometry = {
    position: Position;
    angle: number;
    sizeZ6: number;
};
type LabelPlacement = {
    position: Position;
    angle: number;
    fontSizeMeters: number;
};
type RectangleState = {
    anchor: LocalPoint;
    angle: number;
    fontSizeMeters: number;
};

// ─── Geometry / fitting constants ────────────────────────────────────────────
const METERS_PER_DEGREE_LAT = 111_320;
const DISTANCE_EPSILON = 1e-6;
const ROTATION_STEP_DEGREES = 5;
const MAX_FONT_BINARY_STEPS = 8;
const CENTER_OPTIMIZATION_MAX_ITERS = 20;
const CENTER_OPTIMIZATION_DIRECTIONS: LocalPoint[] = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
    { x: 0.707, y: 0.707 },
    { x: -0.707, y: 0.707 },
    { x: 0.707, y: -0.707 },
    { x: -0.707, y: -0.707 },
];

// ─── Text layout constants ───────────────────────────────────────────────────
// Must match `text-max-width` and `text-line-height` on the MapLibre label layer.
const CHAR_WIDTH_EM = 0.5; // average character advance width as a fraction of font-size
const TEXT_MAX_WIDTH_EM = 8;

// Cap height (visible glyph height) is ~0.72 of font-size for most fonts. To make text
// *visually* fill the rectangle, multiply font-size by 1/0.72 ≈ 1.4.
const VISUAL_FIT_MULTIPLIER = 1.4;

// ─── Label sizing / filtering ────────────────────────────────────────────────
const CAMERA_BASE_ZOOM = 6;
const MIN_LABEL_SIZE = 10;
const LABEL_FILTER_ZOOM = 10;

// Discrete LOD buckets: each bucket is a separate symbol layer with a pure-camera
// text-size expression (which re-interpolates per frame). Features are routed to the
// bucket whose representative size is closest to their desired size. Ratio ≈ √2 makes
// the size quantization visually imperceptible.
const LABEL_BUCKET_RATIO = Math.SQRT2;
const LABEL_BUCKET_MIN_Z6 = 0.5; // smallest per-line pixel size at zoom 6
const LABEL_BUCKET_COUNT = 14; // covers up to 0.5 * √2^13 ≈ 45px at zoom 6

export const LABEL_BUCKET_SIZES_Z6: readonly number[] = Array.from(
    { length: LABEL_BUCKET_COUNT },
    (_, i) => LABEL_BUCKET_MIN_Z6 * Math.pow(LABEL_BUCKET_RATIO, i)
);

// ─── Caches ──────────────────────────────────────────────────────────────────
const labelPlacementCache = new WeakMap<
    GeoJSON.Feature,
    { name: string; placement: LabelPlacement | null }
>();

function sizeToBucket(sizeZ6: number): number {
    const ratio = sizeZ6 / LABEL_BUCKET_MIN_Z6;
    if (ratio <= 1) return 0;
    const index = Math.round(Math.log(ratio) / Math.log(LABEL_BUCKET_RATIO));
    return Math.max(0, Math.min(LABEL_BUCKET_COUNT - 1, index));
}

export function buildProtectedAreaLabelData(
    data: GeoJSON.FeatureCollection
): GeoJSON.FeatureCollection<GeoJSON.Point> {
    return {
        type: 'FeatureCollection',
        features: data.features.flatMap((feature) => {
            const properties = (feature.properties ?? {}) as Record<string, unknown>;
            const name = typeof properties.name === 'string' ? properties.name.trim() : '';

            if (!name) {
                return [];
            }

            const geometry = buildLabelGeometry(feature, name);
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
                        labelAngle: -geometry.angle,
                        labelBucket: sizeToBucket(geometry.sizeZ6 * VISUAL_FIT_MULTIPLIER),
                    },
                } satisfies GeoJSON.Feature<GeoJSON.Point>,
            ];
        }),
    };
}

function getTextLines(chars: number): number {
    return Math.max(1, Math.ceil((chars * CHAR_WIDTH_EM) / TEXT_MAX_WIDTH_EM));
}

// Aspect ratio of the rendered text block (width / height), accounting for wrapping.
// fontSizeMeters from the fitting algorithm represents the total block height.
function getTextAspect(chars: number): number {
    const lines = getTextLines(chars);
    const charsPerLine = Math.ceil(chars / lines);
    return (charsPerLine * CHAR_WIDTH_EM) / lines;
}

function buildLabelGeometry(feature: GeoJSON.Feature, name: string): LabelGeometry | null {
    const cached = labelPlacementCache.get(feature);
    const placement =
        cached && cached.name === name ? cached.placement : createLabelPlacement(feature, name);
    if (!cached || cached.name !== name) {
        labelPlacementCache.set(feature, { name, placement });
    }

    if (!placement) {
        return null;
    }

    const metersPerPixelZ6 = getMetersPerPixel(placement.position[1], CAMERA_BASE_ZOOM);
    if (metersPerPixelZ6 <= DISTANCE_EPSILON) {
        return null;
    }

    // fontSizeMeters = total block height; divide by lines to get per-line (= text-size) value.
    const chars = Math.max(1, name.trim().length);
    const lines = getTextLines(chars);
    const perLineSizeZ6 = placement.fontSizeMeters / (metersPerPixelZ6 * lines);
    if (perLineSizeZ6 * Math.pow(2, LABEL_FILTER_ZOOM - CAMERA_BASE_ZOOM) < MIN_LABEL_SIZE) {
        return null;
    }

    return {
        position: placement.position,
        angle: placement.angle,
        sizeZ6: perLineSizeZ6,
    };
}

function createLabelPlacement(feature: GeoJSON.Feature, name: string): LabelPlacement | null {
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

    const best = findBestRectangleByGrowAndRotate(localPolygon, centroid, name);
    if (!best) {
        return null;
    }

    return {
        position: [
            reference[0] + best.anchor.x / metersPerDegreeLon,
            reference[1] + best.anchor.y / METERS_PER_DEGREE_LAT,
        ],
        angle: best.angle,
        fontSizeMeters: best.fontSizeMeters,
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

function findBestRectangleByGrowAndRotate(
    polygon: LocalPolygon,
    centroid: LocalPoint,
    name: string
) {
    const chars = Math.max(1, name.trim().length);
    const aspect = getTextAspect(chars);

    // First sweep at centroid to find a candidate angle, then optimize the anchor position.
    const initial = sweepAngles(polygon, centroid, aspect);
    if (!initial) return null;
    return optimizeAnchorForAngle(polygon, initial, aspect);
}

function sweepAngles(
    polygon: LocalPolygon,
    anchor: LocalPoint,
    aspect: number
): RectangleState | null {
    let best: RectangleState | null = null;
    for (let angle = -90; angle <= 90; angle += ROTATION_STEP_DEGREES) {
        const normalizedAngle = normalizeTextAngle(angle);
        const fontSizeMeters = getMaxFontSizeForAngle(polygon, anchor, normalizedAngle, aspect);
        if (fontSizeMeters <= DISTANCE_EPSILON) continue;
        if (!best || fontSizeMeters > best.fontSizeMeters + DISTANCE_EPSILON) {
            best = { anchor: { ...anchor }, angle: normalizedAngle, fontSizeMeters };
        }
    }
    return best;
}

function optimizeAnchorForAngle(polygon: LocalPolygon, initial: RectangleState, aspect: number) {
    let current: RectangleState = { ...initial, anchor: { ...initial.anchor } };
    let stepSize = Math.max(current.fontSizeMeters * 0.5, 1);

    for (let iteration = 0; iteration < CENTER_OPTIMIZATION_MAX_ITERS; iteration++) {
        let improved = false;
        let bestCandidate = current;

        for (const direction of CENTER_OPTIMIZATION_DIRECTIONS) {
            const candidateAnchor = {
                x: current.anchor.x + direction.x * stepSize,
                y: current.anchor.y + direction.y * stepSize,
            };
            const candidateFont = getMaxFontSizeForAngle(
                polygon,
                candidateAnchor,
                current.angle,
                aspect
            );

            if (candidateFont > bestCandidate.fontSizeMeters + DISTANCE_EPSILON) {
                bestCandidate = {
                    anchor: candidateAnchor,
                    angle: current.angle,
                    fontSizeMeters: candidateFont,
                };
                improved = true;
            }
        }

        if (improved) {
            current = bestCandidate;
        } else {
            stepSize *= 0.5;
            if (stepSize <= DISTANCE_EPSILON) {
                break;
            }
        }
    }

    return current;
}

function getMaxFontSizeForAngle(
    polygon: LocalPolygon,
    anchor: LocalPoint,
    angle: number,
    aspect: number
) {
    if (!isPointInsidePolygon(anchor, polygon)) {
        return 0;
    }

    const radians = (angle * Math.PI) / 180;
    const widthDirection = { x: Math.cos(radians), y: Math.sin(radians) };
    const heightDirection = { x: -Math.sin(radians), y: Math.cos(radians) };
    const widthBounds = getLineBounds(polygon, anchor, widthDirection);
    const heightBounds = getLineBounds(polygon, anchor, heightDirection);

    if (!widthBounds || !heightBounds) {
        return 0;
    }

    const halfWidthLimit = Math.min(widthBounds.positive, -widthBounds.negative);
    const halfHeightLimit = Math.min(heightBounds.positive, -heightBounds.negative);
    if (halfWidthLimit <= DISTANCE_EPSILON || halfHeightLimit <= DISTANCE_EPSILON) {
        return 0;
    }

    const maxByHeight = halfHeightLimit * 2;
    const maxByWidth = (halfWidthLimit * 2) / Math.max(DISTANCE_EPSILON, aspect);
    const upper = Math.min(maxByHeight, maxByWidth);
    if (upper <= DISTANCE_EPSILON) {
        return 0;
    }

    let low = 0;
    let high = upper;
    for (let iteration = 0; iteration < MAX_FONT_BINARY_STEPS; iteration++) {
        const mid = (low + high) / 2;
        if (rectangleFitsByFont(polygon, anchor, angle, mid, aspect)) {
            low = mid;
        } else {
            high = mid;
        }
    }

    return low;
}

function rectangleFitsByFont(
    polygon: LocalPolygon,
    anchor: LocalPoint,
    angle: number,
    fontSizeMeters: number,
    aspect: number
) {
    const radians = (normalizeTextAngle(angle) * Math.PI) / 180;
    const widthDirection = { x: Math.cos(radians), y: Math.sin(radians) };
    const heightDirection = { x: -Math.sin(radians), y: Math.cos(radians) };
    const halfHeight = fontSizeMeters / 2;
    const halfWidth = (fontSizeMeters * aspect) / 2;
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

function getMetersPerPixel(latitude: number, zoom: number) {
    return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}
