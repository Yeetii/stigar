import { distance, type Coordinates, type TrackPoint } from 'gpx';

export type AutoRouteCandidate = {
    waypoints: Coordinates[];
    bearingSpread: number;
    areaMetersSquared: number;
    radiusScale: number;
    source: 'intersections' | 'random';
};

export type AutoRouteResult = {
    points: TrackPoint[];
    anchors: Coordinates[];
    distanceKilometers: number;
};

const EARTH_RADIUS_METERS = 6_371_000;
const MIN_DISTANCE_RATIO = 0.55;
const MAX_DISTANCE_RATIO = 1.65;
const HARD_MIN_DISTANCE_RATIO = 0.35;
const HARD_MAX_DISTANCE_RATIO = 2.5;

type PlanarPoint = {
    x: number;
    y: number;
};

type CandidatePoint = Coordinates & {
    weight: number;
    bearing: number;
    distanceMeters: number;
};

type IntersectionCandidate = CandidatePoint & {
    key: string;
    pathIds: Set<string>;
    highways: Set<string>;
    surfaces: Set<string>;
    snowmobile: boolean;
};

type IntersectionProfile =
    | 'foot'
    | 'hike'
    | 'winter_running'
    | 'bike'
    | 'racing_bike'
    | 'gravel_bike'
    | 'mountain_bike'
    | 'motorbike'
    | string;

function randomBetween(min: number, max: number, random: () => number) {
    return min + (max - min) * random();
}

function normalizeDegrees(degrees: number) {
    return ((degrees % 360) + 360) % 360;
}

function circularDifferenceDegrees(a: number, b: number) {
    const difference = Math.abs(normalizeDegrees(a) - normalizeDegrees(b));
    return Math.min(difference, 360 - difference);
}

function getBearingDegrees(start: Coordinates, point: Coordinates) {
    const lat1 = (start.lat * Math.PI) / 180;
    const lat2 = (point.lat * Math.PI) / 180;
    const dLon = ((point.lon - start.lon) * Math.PI) / 180;
    const y = Math.sin(dLon) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    return normalizeDegrees((Math.atan2(y, x) * 180) / Math.PI);
}

export function destinationPoint(
    start: Coordinates,
    bearingDegrees: number,
    distanceMeters: number
): Coordinates {
    const bearing = (bearingDegrees * Math.PI) / 180;
    const angularDistance = distanceMeters / EARTH_RADIUS_METERS;
    const lat1 = (start.lat * Math.PI) / 180;
    const lon1 = (start.lon * Math.PI) / 180;

    const lat2 = Math.asin(
        Math.sin(lat1) * Math.cos(angularDistance) +
            Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const lon2 =
        lon1 +
        Math.atan2(
            Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(lat1),
            Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2)
        );

    return {
        lat: (lat2 * 180) / Math.PI,
        lon: normalizeDegrees((lon2 * 180) / Math.PI + 540) - 180,
    };
}

export function getRouteDistanceKilometers(points: TrackPoint[]) {
    let distanceMeters = 0;
    for (let index = 1; index < points.length; index++) {
        distanceMeters += distance(points[index - 1], points[index]);
    }
    return distanceMeters / 1000;
}

function getPlanarProjection(origin: Coordinates) {
    const metersPerLon = Math.cos((origin.lat / 180) * Math.PI) * 111_320;
    const metersPerLat = 111_320;

    return (point: Coordinates): PlanarPoint => ({
        x: (point.lon - origin.lon) * metersPerLon,
        y: (point.lat - origin.lat) * metersPerLat,
    });
}

function getFeaturePathId(feature: GeoJSON.Feature) {
    const value =
        feature.properties?.pathId ??
        feature.properties?.rawFeatureId ??
        feature.properties?.osmId ??
        feature.id;
    return value == null ? undefined : String(value);
}

function getFeatureLines(feature: GeoJSON.Feature): GeoJSON.Position[][] {
    if (feature.geometry?.type === 'LineString') {
        return [feature.geometry.coordinates];
    }
    if (feature.geometry?.type === 'MultiLineString') {
        return feature.geometry.coordinates;
    }
    return [];
}

export function getAutoRouteHighwayWeight(
    profile: IntersectionProfile,
    highway: string | undefined
) {
    if (!highway || highway === 'missing' || highway === 'unknown') {
        return 0.7;
    }

    const trailFriendly = ['path', 'footway', 'bridleway', 'steps', 'track'];
    const bikeFriendly = ['cycleway', 'path', 'track', 'service', 'residential', 'tertiary'];
    const footRoadFriendly = ['residential', 'living_street', 'service', 'pedestrian', 'tertiary'];
    const roadBikeFriendly = ['cycleway', 'residential', 'tertiary', 'secondary', 'service'];
    const gravelFriendly = ['track', 'path', 'cycleway', 'service', 'residential'];
    const mtbFriendly = ['path', 'track', 'bridleway'];

    if (profile === 'foot') {
        if (footRoadFriendly.includes(highway)) {
            return 2.1;
        }
        if (highway === 'footway' || highway === 'cycleway') {
            return 1.35;
        }
        if (highway === 'path' || highway === 'track') {
            return 0.85;
        }
        return 0.5;
    }
    if (profile === 'hike') {
        return trailFriendly.includes(highway) ? 2.4 : highway === 'cycleway' ? 1.4 : 0.45;
    }
    if (profile === 'winter_running') {
        if (footRoadFriendly.includes(highway) || ['primary', 'secondary'].includes(highway)) {
            return 2;
        }
        if (highway === 'footway' || highway === 'cycleway') {
            return 1.15;
        }
        if (highway === 'path' || highway === 'track') {
            return 0.72;
        }
        return 0.45;
    }
    if (profile === 'gravel_bike') {
        return gravelFriendly.includes(highway) ? (highway === 'track' ? 2.6 : 1.8) : 0.55;
    }
    if (profile === 'mountain_bike') {
        return mtbFriendly.includes(highway) ? 2.6 : bikeFriendly.includes(highway) ? 1.2 : 0.35;
    }
    if (profile === 'racing_bike') {
        return roadBikeFriendly.includes(highway) ? 2.2 : highway === 'track' ? 0.25 : 0.7;
    }
    if (profile === 'bike') {
        return bikeFriendly.includes(highway) ? 2 : 0.65;
    }
    if (profile === 'motorbike') {
        return ['primary', 'secondary', 'tertiary', 'residential', 'service'].includes(highway)
            ? 2
            : 0.25;
    }

    return 1;
}

function getProfileSurfaceWeight(profile: IntersectionProfile, surface: string | undefined) {
    if (!surface || surface === 'missing' || surface === 'unknown') {
        return 1;
    }

    const unpaved = ['gravel', 'fine_gravel', 'compacted', 'dirt', 'ground', 'earth', 'grass'];
    const paved = ['asphalt', 'paved', 'concrete', 'paving_stones'];

    if (profile === 'hike' || profile === 'gravel_bike' || profile === 'mountain_bike') {
        return unpaved.includes(surface) ? 1.45 : paved.includes(surface) ? 0.85 : 1;
    }
    if (profile === 'foot') {
        return paved.includes(surface) ? 1.15 : unpaved.includes(surface) ? 0.9 : 1;
    }
    if (profile === 'racing_bike') {
        return paved.includes(surface) ? 1.35 : unpaved.includes(surface) ? 0.35 : 1;
    }

    return 1;
}

function getIntersectionWeight(intersection: IntersectionCandidate, profile: IntersectionProfile) {
    let total = 0;
    for (const highway of intersection.highways) {
        total += getAutoRouteHighwayWeight(profile, highway);
    }
    for (const surface of intersection.surfaces) {
        total += getProfileSurfaceWeight(profile, surface) * 0.5;
    }

    if (profile === 'winter_running' && intersection.snowmobile) {
        total += 4;
    }

    return Math.max(0.1, total / Math.max(1, intersection.highways.size));
}

function pickWeighted<T extends { weight: number }>(items: T[], random: () => number) {
    const totalWeight = items.reduce((sum, item) => sum + Math.max(0, item.weight), 0);
    if (totalWeight <= 0) {
        return items[Math.floor(random() * items.length)];
    }

    let threshold = random() * totalWeight;
    for (const item of items) {
        threshold -= Math.max(0, item.weight);
        if (threshold <= 0) {
            return item;
        }
    }

    return items[items.length - 1];
}

function buildIntersectionCandidates(
    start: Coordinates,
    features: GeoJSON.Feature[],
    profile: IntersectionProfile,
    targetDistanceKilometers: number,
    radiusScale: number
): IntersectionCandidate[] {
    const intersections = new Map<string, IntersectionCandidate>();
    const minDistanceMeters = Math.max(250, targetDistanceKilometers * 1000 * 0.045 * radiusScale);
    const maxDistanceMeters = Math.max(900, targetDistanceKilometers * 1000 * 0.32 * radiusScale);
    const sampleSpacingMeters = Math.max(
        120,
        Math.min(350, targetDistanceKilometers * 1000 * 0.035)
    );

    function addCandidatePoint(
        point: Coordinates,
        pathId: string,
        highway: string | undefined,
        surface: string | undefined,
        snowmobile: boolean
    ) {
        const distanceMeters = distance(start, point);
        if (distanceMeters < minDistanceMeters || distanceMeters > maxDistanceMeters) {
            return;
        }

        const key = `${point.lon.toFixed(5)},${point.lat.toFixed(5)}`;
        let intersection = intersections.get(key);
        if (!intersection) {
            intersection = {
                ...point,
                key,
                weight: 1,
                bearing: getBearingDegrees(start, point),
                distanceMeters,
                pathIds: new Set(),
                highways: new Set(),
                surfaces: new Set(),
                snowmobile: false,
            };
            intersections.set(key, intersection);
        }
        intersection.pathIds.add(pathId);
        if (highway) {
            intersection.highways.add(highway);
        }
        if (surface) {
            intersection.surfaces.add(surface);
        }
        intersection.snowmobile ||= snowmobile;
    }

    for (const feature of features) {
        const highway =
            typeof feature.properties?.highway === 'string'
                ? feature.properties.highway
                : undefined;
        const surface =
            typeof feature.properties?.surface === 'string'
                ? feature.properties.surface
                : undefined;
        const snowmobile =
            typeof feature.properties?.snowmobile === 'string' &&
            feature.properties.snowmobile !== 'no' &&
            feature.properties.snowmobile !== 'false' &&
            feature.properties.snowmobile !== '0';
        const pathId = getFeaturePathId(feature);
        if (!pathId) {
            continue;
        }

        for (const line of getFeatureLines(feature)) {
            for (let index = 0; index < line.length; index++) {
                const position = line[index];
                const segmentStart = { lon: position[0], lat: position[1] };
                addCandidatePoint(segmentStart, pathId, highway, surface, snowmobile);

                const next = line[index + 1];
                if (!next) {
                    continue;
                }

                const segmentEnd = { lon: next[0], lat: next[1] };
                const segmentDistanceMeters = distance(segmentStart, segmentEnd);
                const samples = Math.floor(segmentDistanceMeters / sampleSpacingMeters);
                for (let sample = 1; sample <= samples; sample++) {
                    const ratio = sample / (samples + 1);
                    addCandidatePoint(
                        {
                            lon: segmentStart.lon + (segmentEnd.lon - segmentStart.lon) * ratio,
                            lat: segmentStart.lat + (segmentEnd.lat - segmentStart.lat) * ratio,
                        },
                        pathId,
                        highway,
                        surface,
                        snowmobile
                    );
                }
            }
        }
    }

    return [...intersections.values()].map((intersection) => ({
        ...intersection,
        weight:
            getIntersectionWeight(intersection, profile) *
            (intersection.pathIds.size >= 2 ? Math.min(1.35, intersection.pathIds.size / 2) : 1),
    }));
}

function selectIntersectionWaypoints(
    candidates: IntersectionCandidate[],
    random: () => number
): CandidatePoint[] | null {
    if (candidates.length < 3) {
        return null;
    }

    for (let attempt = 0; attempt < 40; attempt++) {
        const first = pickWeighted(candidates, random);
        const secondOptions = candidates.filter(
            (candidate) => circularDifferenceDegrees(first.bearing, candidate.bearing) >= 55
        );
        const second = pickWeighted(secondOptions.length > 0 ? secondOptions : candidates, random);
        const thirdOptions = candidates.filter((candidate) => {
            const fromFirst = circularDifferenceDegrees(first.bearing, candidate.bearing);
            const fromSecond = circularDifferenceDegrees(second.bearing, candidate.bearing);
            return fromFirst >= 45 && fromSecond >= 45;
        });
        const third = pickWeighted(thirdOptions.length > 0 ? thirdOptions : candidates, random);
        const uniqueKeys = new Set([first.key, second.key, third.key]);
        if (uniqueKeys.size < 3) {
            continue;
        }

        return [first, second, third].sort((a, b) => a.bearing - b.bearing);
    }

    return null;
}

function polygonAreaMetersSquared(points: PlanarPoint[]) {
    if (points.length < 3) {
        return 0;
    }

    let area = 0;
    for (let index = 0; index < points.length; index++) {
        const current = points[index];
        const next = points[(index + 1) % points.length];
        area += current.x * next.y - next.x * current.y;
    }

    return Math.abs(area / 2);
}

function triangleAreaMetersSquared(a: Coordinates, b: Coordinates, c: Coordinates) {
    const project = getPlanarProjection(a);
    const start = project(a);
    const first = project(b);
    const second = project(c);

    return polygonAreaMetersSquared([start, first, second]);
}

export function createAutoRouteCandidate(
    start: Coordinates,
    targetDistanceKilometers: number,
    radiusScale: number = 1,
    random: () => number = Math.random
): AutoRouteCandidate {
    const targetMeters = targetDistanceKilometers * 1000;
    const baseBearing = randomBetween(0, 360, random);
    const turnDirection = random() < 0.5 ? -1 : 1;
    const firstTurn = randomBetween(65, 105, random);
    const secondTurn = randomBetween(65, 115, random);
    const bearings = [
        baseBearing,
        normalizeDegrees(baseBearing + turnDirection * firstTurn),
        normalizeDegrees(baseBearing + turnDirection * (firstTurn + secondTurn)),
    ];
    const baseRadiusRatio = targetDistanceKilometers <= 10 ? 0.105 : 0.13;
    const radiusJitter = randomBetween(0.78, 1.18, random);
    const radius = Math.max(350, targetMeters * baseRadiusRatio * radiusScale * radiusJitter);
    const waypoints = bearings.map((bearing, index) => {
        const legScale =
            index === 1 ? randomBetween(0.9, 1.25, random) : randomBetween(0.8, 1.12, random);
        return destinationPoint(start, bearing, radius * legScale);
    });
    const bearingSpread = Math.min(
        circularDifferenceDegrees(bearings[0], bearings[1]),
        circularDifferenceDegrees(bearings[1], bearings[2]),
        circularDifferenceDegrees(bearings[2], bearings[0])
    );

    return {
        waypoints: [start, ...waypoints, start],
        bearingSpread,
        areaMetersSquared: triangleAreaMetersSquared(start, waypoints[0], waypoints[2]),
        radiusScale,
        source: 'random',
    };
}

export function createAutoRouteCandidateFromHighways(
    start: Coordinates,
    targetDistanceKilometers: number,
    features: GeoJSON.Feature[],
    profile: IntersectionProfile,
    radiusScale: number = 1,
    random: () => number = Math.random
): AutoRouteCandidate | null {
    const intersections = buildIntersectionCandidates(
        start,
        features,
        profile,
        targetDistanceKilometers,
        radiusScale
    );
    const waypoints = selectIntersectionWaypoints(intersections, random);
    if (!waypoints) {
        return null;
    }

    const bearingSpread = Math.min(
        circularDifferenceDegrees(waypoints[0].bearing, waypoints[1].bearing),
        circularDifferenceDegrees(waypoints[1].bearing, waypoints[2].bearing),
        circularDifferenceDegrees(waypoints[2].bearing, waypoints[0].bearing)
    );

    return {
        waypoints: [start, ...waypoints.map(({ lat, lon }) => ({ lat, lon })), start],
        bearingSpread,
        areaMetersSquared: triangleAreaMetersSquared(start, waypoints[0], waypoints[2]),
        radiusScale,
        source: 'intersections',
    };
}

export function getRouteShapeMetrics(points: TrackPoint[], start: Coordinates) {
    if (points.length < 3) {
        return {
            areaMetersSquared: 0,
            maxDistanceFromStartMeters: 0,
            averageDistanceFromStartMeters: 0,
            directness: 1,
        };
    }

    const project = getPlanarProjection(start);
    const projected = points.map((point) => project(point.getCoordinates()));
    const sampleCount = Math.min(32, projected.length);
    const sampled: PlanarPoint[] = [];
    for (let index = 0; index < sampleCount; index++) {
        sampled.push(projected[Math.round((index * (projected.length - 1)) / (sampleCount - 1))]);
    }

    let maxDistanceFromStartMeters = 0;
    let totalDistanceFromStartMeters = 0;
    let chordDistanceMeters = 0;
    let routeDistanceMeters = 0;
    for (let index = 0; index < projected.length; index++) {
        const current = projected[index];
        const distanceFromStart = Math.hypot(current.x, current.y);
        maxDistanceFromStartMeters = Math.max(maxDistanceFromStartMeters, distanceFromStart);
        totalDistanceFromStartMeters += distanceFromStart;

        if (index > 0) {
            const previous = projected[index - 1];
            routeDistanceMeters += Math.hypot(current.x - previous.x, current.y - previous.y);
            chordDistanceMeters = Math.max(chordDistanceMeters, distanceFromStart);
        }
    }

    return {
        areaMetersSquared: polygonAreaMetersSquared(sampled),
        maxDistanceFromStartMeters,
        averageDistanceFromStartMeters: totalDistanceFromStartMeters / projected.length,
        directness: routeDistanceMeters > 0 ? chordDistanceMeters / routeDistanceMeters : 1,
    };
}

export function scoreAutoRouteCandidate(
    actualDistanceKilometers: number,
    targetDistanceKilometers: number,
    candidate: AutoRouteCandidate,
    shapeMetrics?: ReturnType<typeof getRouteShapeMetrics>
) {
    const ratio = actualDistanceKilometers / targetDistanceKilometers;
    if (ratio < HARD_MIN_DISTANCE_RATIO || ratio > HARD_MAX_DISTANCE_RATIO) {
        return Infinity;
    }

    const distancePenalty = Math.abs(actualDistanceKilometers - targetDistanceKilometers);
    const ratioPenalty =
        Math.max(0, MIN_DISTANCE_RATIO - ratio, ratio - MAX_DISTANCE_RATIO) *
        targetDistanceKilometers *
        1.5;
    const areaTarget = Math.max(1, Math.pow(targetDistanceKilometers * 1000 * 0.18, 2));
    const intendedShapeReward = Math.min(candidate.areaMetersSquared / areaTarget, 1.2);
    const actualShapeReward = shapeMetrics
        ? Math.min(shapeMetrics.areaMetersSquared / areaTarget, 1.8)
        : 0;
    const spreadReward = Math.min(candidate.bearingSpread / 85, 1.2);
    const directnessPenalty = shapeMetrics ? Math.max(0, shapeMetrics.directness - 0.32) * 8 : 0;
    const shortReachPenalty = shapeMetrics
        ? Math.max(
              0,
              targetDistanceKilometers * 1000 * 0.08 - shapeMetrics.maxDistanceFromStartMeters
          ) / 1000
        : 0;

    return (
        distancePenalty +
        ratioPenalty +
        directnessPenalty +
        shortReachPenalty -
        intendedShapeReward * targetDistanceKilometers * 0.05 -
        actualShapeReward * targetDistanceKilometers * 0.16 -
        spreadReward * 0.4
    );
}
