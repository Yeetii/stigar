import type { Coordinates } from 'gpx';
import { TrackPoint, distance } from 'gpx';
import { config } from '#lib/config.js';
import { highwaysData } from '#lib/components/map/highways-overlay/highways-overlay.js';
import { library, type SavedPathEntry, type SavedPathGeometry } from '#lib/logic/library.js';
import { hasTruthySnowmobileTag, hasTruthySnowmobileValue } from '#lib/snowmobile.js';
import { settings } from '#lib/logic/settings.js';
import { getElevation } from '#lib/utils.js';
import { get } from 'svelte/store';
import { routingProfiles } from './routing-profile-metadata';

export { routingProfiles } from './routing-profile-metadata';

const { routing, routingProfile, privateRoads } = settings;

export async function route(points: Coordinates[]): Promise<TrackPoint[]> {
    if (get(routing)) {
        const selectedProfile = get(routingProfile);
        const profile = routingProfiles[selectedProfile];

        if (selectedProfile === 'winter_running') {
            const winterOverlayRoute = await getWinterOverlayRoute(
                points,
                get(highwaysData).features
            );
            if (winterOverlayRoute) {
                return winterOverlayRoute;
            }
        }

        if (profile.engine === 'graphhopper') {
            return getGraphHopperRoute(
                points,
                profile.profile,
                get(privateRoads),
                selectedProfile === 'hike',
                selectedProfile
            );
        } else {
            return getBRouterRoute(points, profile.profile);
        }
    } else {
        return getIntermediatePoints(points);
    }
}

const graphhopperDetails = ['road_class', 'surface', 'hike_rating', 'mtb_rating'];
const hikeRatingToSACScale: { [key: string]: string } = {
    '1': 'hiking',
    '2': 'mountain_hiking',
    '3': 'demanding_mountain_hiking',
    '4': 'alpine_hiking',
    '5': 'demanding_alpine_hiking',
    '6': 'difficult_alpine_hiking',
};
const mtbRatingToScale: { [key: string]: string } = {
    '1': '0',
    '2': '1',
    '3': '2',
    '4': '3',
    '5': '4',
    '6': '5',
    '7': '6',
};

type GraphHopperStatement = {
    if?: string;
    else_if?: string;
    else?: string;
    multiply_by?: string;
    limit_to?: string;
};

type GraphHopperCustomModel = {
    priority?: GraphHopperStatement[];
    speed?: GraphHopperStatement[];
    distance_influence?: number;
    areas?: GeoJSON.FeatureCollection<GeoJSON.Polygon>;
};

type RoutingPreferenceArea = {
    id: string;
    mode: 'favorite' | 'avoid';
    feature: GeoJSON.Feature<GeoJSON.Polygon>;
};

const MAX_ROUTING_PREFERENCE_AREAS = 24;
const MAX_ROUTING_PREFERENCE_AREAS_PER_PATH = 12;
const ROUTING_PREFERENCE_BUFFER_METERS = 120;
const ROUTING_PREFERENCE_SIMPLIFY_METERS = 8;
const ROUTING_PREFERENCE_MAX_DISTANCE_METERS = 2000;
const FAVORITE_PRIORITY_MULTIPLIER = '6.0';
const AVOID_PRIORITY_MULTIPLIER = '0.1';
const ROUTING_PREFERENCE_DISTANCE_INFLUENCE = 1;
const FOOT_DISTANCE_INFLUENCE = 80;
const MAX_WINTER_SNAP_DISTANCE_METERS = 120;
const WINTER_NODE_CONNECTION_DISTANCE_METERS = 10;
const WINTER_NODE_CONNECTION_COST_MULTIPLIER = 3;

const graphhopperPrivateAccessConditions: { [key: string]: string } = {
    bike: 'bike_road_access == PRIVATE',
    racingbike: 'bike_road_access == PRIVATE',
    gravelbike: 'bike_road_access == PRIVATE',
    mtb: 'bike_road_access == PRIVATE',
    foot: 'foot_road_access == PRIVATE',
    hike: 'foot_road_access == PRIVATE',
    motorbike: 'road_access == PRIVATE',
};

const preferTrailsPriority: GraphHopperStatement[] = [
    {
        if: 'surface == COMPACTED || surface == GROUND || surface == DIRT',
        multiply_by: '2.0',
    },
    { if: 'surface == GRASS || surface == SAND', multiply_by: '1.7' },
    {
        if: 'surface == GRAVEL || surface == FINE_GRAVEL || surface == UNPAVED',
        multiply_by: '1.5',
    },
    {
        if: 'surface == ASPHALT || surface == PAVED || surface == CONCRETE',
        multiply_by: '0.7',
    },
    { if: 'road_class == PATH', multiply_by: '2.0' },
    { if: 'road_class == FOOTWAY || road_class == STEPS', multiply_by: '1.7' },
    { if: 'road_class == BRIDLEWAY', multiply_by: '1.3' },
    { if: 'road_class == TRACK', multiply_by: '1.2' },
    {
        if: 'road_class == PRIMARY || road_class == SECONDARY || road_class == TERTIARY',
        multiply_by: '0.65',
    },
    { if: 'road_class == RESIDENTIAL || road_class == SERVICE', multiply_by: '0.8' },
];

const footPriority: GraphHopperStatement[] = [
    { if: 'road_class == PATH || road_class == TRACK', multiply_by: '0.92' },
    { if: 'road_class == STEPS || road_class == BRIDLEWAY', multiply_by: '0.9' },
];

const winterRunningPriority: GraphHopperStatement[] = [
    {
        if: 'road_class == PATH || road_class == TRACK',
        multiply_by: '0.82',
    },
    {
        if: 'road_class == FOOTWAY || road_class == BRIDLEWAY || road_class == STEPS',
        multiply_by: '0.88',
    },
    {
        if: 'surface == DIRT || surface == GROUND || surface == UNPAVED || surface == GRASS || surface == SAND',
        multiply_by: '0.9',
    },
];

type WinterEdgeMetadata = {
    highway?: string;
    surface?: string;
    snowmobile?: string;
    osmId?: string;
    pathId?: string;
};

type WinterGraphEdge = {
    id: string;
    from: string;
    to: string;
    fromCoordinates: Coordinates;
    toCoordinates: Coordinates;
    lengthMeters: number;
    cost: number;
    metadata: WinterEdgeMetadata;
};

type WinterDirectionalEdge = {
    from: string;
    to: string;
    cost: number;
    coordinates: Coordinates[];
    metadata: WinterEdgeMetadata;
};

type WinterOverlayGraph = {
    adjacency: Map<string, WinterDirectionalEdge[]>;
    edges: WinterGraphEdge[];
};

type WinterSnap = {
    edge: WinterGraphEdge;
    projected: Coordinates;
    ratio: number;
    distanceMeters: number;
};

type WinterOverlayRoutePoint = {
    coordinates: Coordinates;
    metadata: WinterEdgeMetadata;
};

function hasSnowmobileMetadata(metadata: WinterEdgeMetadata): boolean {
    return hasTruthySnowmobileValue(metadata.snowmobile);
}

function getWinterEdgeMetadata(feature: GeoJSON.Feature): WinterEdgeMetadata {
    const snowmobile =
        typeof feature.properties?.snowmobile === 'string' && feature.properties.snowmobile !== ''
            ? feature.properties.snowmobile
            : undefined;
    const hasSnowmobile = hasTruthySnowmobileValue(snowmobile);

    return {
        highway: hasSnowmobile
            ? 'snowmobile'
            : typeof feature.properties?.highway === 'string' && feature.properties.highway !== ''
              ? feature.properties.highway
              : undefined,
        surface: hasSnowmobile
            ? 'snow'
            : typeof feature.properties?.surface === 'string' && feature.properties.surface !== ''
              ? feature.properties.surface
              : undefined,
        snowmobile,
        osmId:
            typeof feature.properties?.osmId === 'string' && feature.properties.osmId !== ''
                ? feature.properties.osmId
                : undefined,
        pathId:
            typeof feature.properties?.pathId === 'string' && feature.properties.pathId !== ''
                ? feature.properties.pathId
                : undefined,
    };
}

function winterEdgeCostMultiplier(metadata: WinterEdgeMetadata): number {
    if (metadata.snowmobile && metadata.snowmobile !== 'no') {
        return 0.35;
    }

    switch (metadata.highway) {
        case 'path':
        case 'track':
            return 1.15;
        case 'footway':
        case 'pedestrian':
        case 'bridleway':
        case 'steps':
        case 'cycleway':
            return 1.08;
        case 'primary':
        case 'secondary':
        case 'tertiary':
        case 'residential':
        case 'living_street':
        case 'service':
        case 'unclassified':
        case 'road':
            return 1;
        default:
            return 1.05;
    }
}

function coordinateKey(coordinates: Coordinates): string {
    return `${coordinates.lon.toFixed(6)},${coordinates.lat.toFixed(6)}`;
}

function winterNodeBucketKey(coordinates: Coordinates): string {
    return `${Math.floor(coordinates.lon / 0.0002)},${Math.floor(coordinates.lat / 0.0002)}`;
}

function addDirectionalEdge(
    adjacency: Map<string, WinterDirectionalEdge[]>,
    edge: WinterDirectionalEdge
) {
    let edges = adjacency.get(edge.from);
    if (!edges) {
        edges = [];
        adjacency.set(edge.from, edges);
    }
    edges.push(edge);
}

function connectNearbyWinterNodes(
    adjacency: Map<string, WinterDirectionalEdge[]>,
    nodes: Map<string, Coordinates>
) {
    const buckets = new Map<string, Array<{ id: string; coordinates: Coordinates }>>();
    const connectedPairs = new Set<string>();

    for (const [id, coordinates] of nodes.entries()) {
        const bucketKey = winterNodeBucketKey(coordinates);
        let bucket = buckets.get(bucketKey);
        if (!bucket) {
            bucket = [];
            buckets.set(bucketKey, bucket);
        }
        bucket.push({ id, coordinates });
    }

    for (const [id, coordinates] of nodes.entries()) {
        const [bucketX, bucketY] = winterNodeBucketKey(coordinates).split(',').map(Number);

        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const bucket = buckets.get(`${bucketX + dx},${bucketY + dy}`);
                if (!bucket) {
                    continue;
                }

                for (const candidate of bucket) {
                    if (candidate.id === id) {
                        continue;
                    }

                    const pairKey =
                        id < candidate.id ? `${id}|${candidate.id}` : `${candidate.id}|${id}`;
                    if (connectedPairs.has(pairKey)) {
                        continue;
                    }

                    const distanceMeters = planarDistanceMeters(coordinates, candidate.coordinates);
                    if (
                        distanceMeters <= 0 ||
                        distanceMeters > WINTER_NODE_CONNECTION_DISTANCE_METERS
                    ) {
                        continue;
                    }

                    connectedPairs.add(pairKey);
                    const cost = distanceMeters * WINTER_NODE_CONNECTION_COST_MULTIPLIER;
                    const metadata: WinterEdgeMetadata = {};

                    addDirectionalEdge(adjacency, {
                        from: id,
                        to: candidate.id,
                        cost,
                        coordinates: [coordinates, candidate.coordinates],
                        metadata,
                    });
                    addDirectionalEdge(adjacency, {
                        from: candidate.id,
                        to: id,
                        cost,
                        coordinates: [candidate.coordinates, coordinates],
                        metadata,
                    });
                }
            }
        }
    }
}

function buildWinterOverlayGraph(features: GeoJSON.Feature[]): WinterOverlayGraph {
    const adjacency = new Map<string, WinterDirectionalEdge[]>();
    const edges: WinterGraphEdge[] = [];
    const nodes = new Map<string, Coordinates>();

    for (const feature of features) {
        if (!feature.geometry) {
            continue;
        }

        const lineGroups =
            feature.geometry.type === 'LineString'
                ? [feature.geometry.coordinates]
                : feature.geometry.type === 'MultiLineString'
                  ? feature.geometry.coordinates
                  : [];

        if (lineGroups.length === 0) {
            continue;
        }

        const metadata = getWinterEdgeMetadata(feature);

        for (const line of lineGroups) {
            for (let index = 0; index < line.length - 1; index++) {
                const fromCoordinates = {
                    lon: line[index][0],
                    lat: line[index][1],
                } satisfies Coordinates;
                const toCoordinates = {
                    lon: line[index + 1][0],
                    lat: line[index + 1][1],
                } satisfies Coordinates;
                const lengthMeters = planarDistanceMeters(fromCoordinates, toCoordinates);
                if (lengthMeters <= 0) {
                    continue;
                }

                const edge: WinterGraphEdge = {
                    id: `${feature.id ?? metadata.pathId ?? metadata.osmId ?? 'edge'}-${index}-${edges.length}`,
                    from: coordinateKey(fromCoordinates),
                    to: coordinateKey(toCoordinates),
                    fromCoordinates,
                    toCoordinates,
                    lengthMeters,
                    cost: lengthMeters * winterEdgeCostMultiplier(metadata),
                    metadata,
                };

                nodes.set(edge.from, edge.fromCoordinates);
                nodes.set(edge.to, edge.toCoordinates);
                edges.push(edge);
                addDirectionalEdge(adjacency, {
                    from: edge.from,
                    to: edge.to,
                    cost: edge.cost,
                    coordinates: [edge.fromCoordinates, edge.toCoordinates],
                    metadata: edge.metadata,
                });
                addDirectionalEdge(adjacency, {
                    from: edge.to,
                    to: edge.from,
                    cost: edge.cost,
                    coordinates: [edge.toCoordinates, edge.fromCoordinates],
                    metadata: edge.metadata,
                });
            }
        }
    }

    connectNearbyWinterNodes(adjacency, nodes);

    return { adjacency, edges };
}

function getWinterPreferredPaths(features: GeoJSON.Feature[]): SavedPathEntry[] {
    return features.flatMap((feature, index) => {
        const geometry = feature.geometry;
        if (
            !hasTruthySnowmobileTag(feature.properties) ||
            !geometry ||
            (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString')
        ) {
            return [];
        }

        return [
            {
                id: `winter-snowmobile-${feature.id ?? index}`,
                name:
                    typeof feature.properties?.name === 'string' &&
                    feature.properties.name.trim() !== ''
                        ? feature.properties.name
                        : 'Snowmobile corridor',
                mode: 'favorite',
                hidden: false,
                geometry,
                osmId:
                    typeof feature.properties?.osmId === 'string' && feature.properties.osmId !== ''
                        ? feature.properties.osmId
                        : undefined,
                highway: 'snowmobile',
                surface: 'snow',
            } satisfies SavedPathEntry,
        ];
    });
}

function projectPointOntoSegment(
    point: Coordinates,
    start: Coordinates,
    end: Coordinates
): { projected: Coordinates; ratio: number; distanceMeters: number } {
    const latitude = (point.lat + start.lat + end.lat) / 3;
    const metersPerLongitudeDegree = getMetersPerLongitudeDegree(latitude);

    const px = point.lon * metersPerLongitudeDegree;
    const py = point.lat * 111320;
    const ax = start.lon * metersPerLongitudeDegree;
    const ay = start.lat * 111320;
    const bx = end.lon * metersPerLongitudeDegree;
    const by = end.lat * 111320;

    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared === 0) {
        return {
            projected: start,
            ratio: 0,
            distanceMeters: Math.hypot(px - ax, py - ay),
        };
    }

    const ratio = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
    const projectedX = ax + ratio * dx;
    const projectedY = ay + ratio * dy;

    return {
        projected: {
            lon: projectedX / metersPerLongitudeDegree,
            lat: projectedY / 111320,
        },
        ratio,
        distanceMeters: Math.hypot(px - projectedX, py - projectedY),
    };
}

function findWinterSnap(
    point: Coordinates,
    graph: WinterOverlayGraph,
    maxDistanceMeters = MAX_WINTER_SNAP_DISTANCE_METERS,
    preferSnowmobile = false
): WinterSnap | null {
    let bestSnap: WinterSnap | null = null;
    let bestSnowmobileSnap: WinterSnap | null = null;

    for (const edge of graph.edges) {
        const projection = projectPointOntoSegment(point, edge.fromCoordinates, edge.toCoordinates);
        const candidate: WinterSnap = {
            edge,
            projected: projection.projected,
            ratio: projection.ratio,
            distanceMeters: projection.distanceMeters,
        };

        if (
            bestSnap === null ||
            projection.distanceMeters < bestSnap.distanceMeters ||
            (projection.distanceMeters === bestSnap.distanceMeters &&
                edge.cost < bestSnap.edge.cost)
        ) {
            bestSnap = candidate;
        }

        if (
            hasSnowmobileMetadata(edge.metadata) &&
            (bestSnowmobileSnap === null ||
                projection.distanceMeters < bestSnowmobileSnap.distanceMeters ||
                (projection.distanceMeters === bestSnowmobileSnap.distanceMeters &&
                    edge.cost < bestSnowmobileSnap.edge.cost))
        ) {
            bestSnowmobileSnap = candidate;
        }
    }

    const preferredSnap = preferSnowmobile ? (bestSnowmobileSnap ?? bestSnap) : bestSnap;
    return preferredSnap && preferredSnap.distanceMeters <= maxDistanceMeters
        ? preferredSnap
        : null;
}

export function snapWinterOverlayPoint(
    point: Coordinates,
    features: GeoJSON.Feature[]
): Coordinates | null {
    if (features.length === 0) {
        return null;
    }

    const graph = buildWinterOverlayGraph(features);
    if (graph.edges.length === 0) {
        return null;
    }

    return findWinterSnap(point, graph, Number.POSITIVE_INFINITY)?.projected ?? null;
}

function sameCoordinates(a: Coordinates, b: Coordinates): boolean {
    return Math.abs(a.lon - b.lon) < 1e-7 && Math.abs(a.lat - b.lat) < 1e-7;
}

function pushRouteEdgePoints(
    target: WinterOverlayRoutePoint[],
    coordinates: Coordinates[],
    metadata: WinterEdgeMetadata
) {
    coordinates.forEach((coordinates, index) => {
        if (
            index > 0 &&
            target.length > 0 &&
            sameCoordinates(target[target.length - 1].coordinates, coordinates)
        ) {
            return;
        }

        target.push({
            coordinates,
            metadata,
        });
    });
}

function buildWinterRouteSegment(
    start: Coordinates,
    end: Coordinates,
    graph: WinterOverlayGraph,
    preferSnowmobile = false
): WinterOverlayRoutePoint[] | null {
    const startSnap = findWinterSnap(
        start,
        graph,
        MAX_WINTER_SNAP_DISTANCE_METERS,
        preferSnowmobile
    );
    const endSnap = findWinterSnap(end, graph, MAX_WINTER_SNAP_DISTANCE_METERS, preferSnowmobile);

    if (!startSnap || !endSnap) {
        return null;
    }

    const startId = '__winter_start__';
    const endId = '__winter_end__';
    const extraAdjacency = new Map<string, WinterDirectionalEdge[]>();

    addDirectionalEdge(extraAdjacency, {
        from: startId,
        to: startSnap.edge.from,
        cost: startSnap.distanceMeters + startSnap.edge.cost * startSnap.ratio,
        coordinates: [start, startSnap.projected, startSnap.edge.fromCoordinates],
        metadata: startSnap.edge.metadata,
    });
    addDirectionalEdge(extraAdjacency, {
        from: startId,
        to: startSnap.edge.to,
        cost: startSnap.distanceMeters + startSnap.edge.cost * (1 - startSnap.ratio),
        coordinates: [start, startSnap.projected, startSnap.edge.toCoordinates],
        metadata: startSnap.edge.metadata,
    });
    addDirectionalEdge(extraAdjacency, {
        from: endSnap.edge.from,
        to: endId,
        cost: endSnap.distanceMeters + endSnap.edge.cost * endSnap.ratio,
        coordinates: [endSnap.edge.fromCoordinates, endSnap.projected, end],
        metadata: endSnap.edge.metadata,
    });
    addDirectionalEdge(extraAdjacency, {
        from: endSnap.edge.to,
        to: endId,
        cost: endSnap.distanceMeters + endSnap.edge.cost * (1 - endSnap.ratio),
        coordinates: [endSnap.edge.toCoordinates, endSnap.projected, end],
        metadata: endSnap.edge.metadata,
    });

    if (startSnap.edge.id === endSnap.edge.id) {
        addDirectionalEdge(extraAdjacency, {
            from: startId,
            to: endId,
            cost:
                startSnap.distanceMeters +
                endSnap.distanceMeters +
                startSnap.edge.cost * Math.abs(endSnap.ratio - startSnap.ratio),
            coordinates: [start, startSnap.projected, endSnap.projected, end],
            metadata: startSnap.edge.metadata,
        });
    }

    const distances = new Map<string, number>([[startId, 0]]);
    const previous = new Map<string, { from: string; edge: WinterDirectionalEdge }>();
    const queue: Array<{ node: string; cost: number }> = [{ node: startId, cost: 0 }];
    const visited = new Set<string>();

    while (queue.length > 0) {
        let bestIndex = 0;
        for (let index = 1; index < queue.length; index++) {
            if (queue[index].cost < queue[bestIndex].cost) {
                bestIndex = index;
            }
        }

        const current = queue.splice(bestIndex, 1)[0];
        if (visited.has(current.node)) {
            continue;
        }
        visited.add(current.node);

        if (current.node === endId) {
            break;
        }

        const edges = [
            ...(graph.adjacency.get(current.node) ?? []),
            ...(extraAdjacency.get(current.node) ?? []),
        ];

        for (const edge of edges) {
            const nextCost = current.cost + edge.cost;
            if (nextCost >= (distances.get(edge.to) ?? Infinity)) {
                continue;
            }

            distances.set(edge.to, nextCost);
            previous.set(edge.to, { from: current.node, edge });
            queue.push({ node: edge.to, cost: nextCost });
        }
    }

    if (!previous.has(endId)) {
        return null;
    }

    const edgePath: WinterDirectionalEdge[] = [];
    let currentNode = endId;
    while (currentNode !== startId) {
        const step = previous.get(currentNode);
        if (!step) {
            return null;
        }
        edgePath.push(step.edge);
        currentNode = step.from;
    }
    edgePath.reverse();

    const routePoints: WinterOverlayRoutePoint[] = [];
    for (const edge of edgePath) {
        pushRouteEdgePoints(routePoints, edge.coordinates, edge.metadata);
    }

    return routePoints;
}

function getMetersPerLongitudeDegree(latitude: number): number {
    return Math.max(1e-6, Math.cos((latitude * Math.PI) / 180) * 111320);
}

function planarDistanceMeters(a: Coordinates, b: Coordinates): number {
    const latitude = (a.lat + b.lat) / 2;
    const metersPerLongitudeDegree = getMetersPerLongitudeDegree(latitude);
    const dx = (a.lon - b.lon) * metersPerLongitudeDegree;
    const dy = (a.lat - b.lat) * 111320;
    return Math.hypot(dx, dy);
}

function perpendicularDistanceMeters(
    start: Coordinates,
    end: Coordinates,
    point: Coordinates
): number {
    const latitude = (start.lat + end.lat + point.lat) / 3;
    const metersPerLongitudeDegree = getMetersPerLongitudeDegree(latitude);

    const x1 = start.lon * metersPerLongitudeDegree;
    const y1 = start.lat * 111320;
    const x2 = end.lon * metersPerLongitudeDegree;
    const y2 = end.lat * 111320;
    const x3 = point.lon * metersPerLongitudeDegree;
    const y3 = point.lat * 111320;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const segmentLengthSquared = dx * dx + dy * dy;

    if (segmentLengthSquared === 0) {
        return Math.hypot(x3 - x1, y3 - y1);
    }

    const t = Math.max(0, Math.min(1, ((x3 - x1) * dx + (y3 - y1) * dy) / segmentLengthSquared));
    const projX = x1 + t * dx;
    const projY = y1 + t * dy;
    return Math.hypot(x3 - projX, y3 - projY);
}

function simplifyLineCoordinates(
    coordinates: GeoJSON.Position[],
    epsilonMeters: number,
    maxPoints: number
): GeoJSON.Position[] {
    if (coordinates.length <= 2) {
        return coordinates;
    }

    const points = coordinates.map(([lon, lat]) => ({ lon, lat }) satisfies Coordinates);
    const keep = new Set<number>([0, points.length - 1]);

    function recurse(startIndex: number, endIndex: number) {
        let largestDistance = 0;
        let largestIndex = -1;

        for (let index = startIndex + 1; index < endIndex; index++) {
            const currentDistance = perpendicularDistanceMeters(
                points[startIndex],
                points[endIndex],
                points[index]
            );
            if (currentDistance > largestDistance) {
                largestDistance = currentDistance;
                largestIndex = index;
            }
        }

        if (largestIndex !== -1 && largestDistance > epsilonMeters) {
            keep.add(largestIndex);
            recurse(startIndex, largestIndex);
            recurse(largestIndex, endIndex);
        }
    }

    recurse(0, points.length - 1);

    let simplified = Array.from(keep)
        .sort((a, b) => a - b)
        .map((index) => coordinates[index]);

    if (simplified.length <= maxPoints) {
        return simplified;
    }

    const resampled: GeoJSON.Position[] = [];
    for (let index = 0; index < maxPoints; index++) {
        const sourceIndex = Math.round((index * (simplified.length - 1)) / (maxPoints - 1));
        const point = simplified[sourceIndex];
        if (resampled.length === 0 || resampled[resampled.length - 1] !== point) {
            resampled.push(point);
        }
    }

    if (resampled.length === 1) {
        return [coordinates[0], coordinates[coordinates.length - 1]];
    }

    return resampled;
}

function toLineCoordinateGroups(geometry: SavedPathGeometry): GeoJSON.Position[][] {
    return geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
}

function toCoordinates(position: GeoJSON.Position): Coordinates {
    return {
        lon: position[0],
        lat: position[1],
    };
}

function getPathDistanceToRouteMeters(path: SavedPathEntry, routePoints: Coordinates[]): number {
    if (routePoints.length === 0) {
        return Infinity;
    }

    let minDistance = Infinity;
    const lineGroups = toLineCoordinateGroups(path.geometry);

    for (const line of lineGroups) {
        for (const position of line) {
            const point = toCoordinates(position);

            if (routePoints.length === 1) {
                minDistance = Math.min(minDistance, planarDistanceMeters(point, routePoints[0]));
                continue;
            }

            for (let index = 0; index < routePoints.length - 1; index++) {
                minDistance = Math.min(
                    minDistance,
                    perpendicularDistanceMeters(routePoints[index], routePoints[index + 1], point)
                );
            }
        }
    }

    return minDistance;
}

function createSegmentCorridorPolygon(
    start: GeoJSON.Position,
    end: GeoJSON.Position,
    bufferMeters: number
): GeoJSON.Polygon {
    const [startLon, startLat] = start;
    const [endLon, endLat] = end;
    const latitude = (startLat + endLat) / 2;
    const metersPerLongitudeDegree = getMetersPerLongitudeDegree(latitude);
    const metersPerLatitudeDegree = 111320;

    const startX = startLon * metersPerLongitudeDegree;
    const startY = startLat * metersPerLatitudeDegree;
    const endX = endLon * metersPerLongitudeDegree;
    const endY = endLat * metersPerLatitudeDegree;

    const dx = endX - startX;
    const dy = endY - startY;
    const length = Math.hypot(dx, dy);

    let offsetX = bufferMeters;
    let offsetY = 0;

    if (length > 0) {
        offsetX = (-dy / length) * bufferMeters;
        offsetY = (dx / length) * bufferMeters;
    }

    const toCoordinate = (x: number, y: number): GeoJSON.Position => [
        x / metersPerLongitudeDegree,
        y / metersPerLatitudeDegree,
    ];

    const ring = [
        toCoordinate(startX + offsetX, startY + offsetY),
        toCoordinate(endX + offsetX, endY + offsetY),
        toCoordinate(endX - offsetX, endY - offsetY),
        toCoordinate(startX - offsetX, startY - offsetY),
        toCoordinate(startX + offsetX, startY + offsetY),
    ];

    return {
        type: 'Polygon',
        coordinates: [ring],
    };
}

function buildRoutingPreferenceAreas(savedPaths: SavedPathEntry[]): RoutingPreferenceArea[] {
    const areas: RoutingPreferenceArea[] = [];
    let areaIndex = 0;

    for (const path of savedPaths) {
        const lineGroups = toLineCoordinateGroups(path.geometry);
        let areasForPath = 0;

        for (const line of lineGroups) {
            if (areas.length >= MAX_ROUTING_PREFERENCE_AREAS) {
                return areas;
            }
            if (line.length < 2) {
                continue;
            }

            const simplified = simplifyLineCoordinates(
                line,
                ROUTING_PREFERENCE_SIMPLIFY_METERS,
                MAX_ROUTING_PREFERENCE_AREAS_PER_PATH + 1
            );

            for (let index = 0; index < simplified.length - 1; index++) {
                if (areas.length >= MAX_ROUTING_PREFERENCE_AREAS) {
                    return areas;
                }
                if (areasForPath >= MAX_ROUTING_PREFERENCE_AREAS_PER_PATH) {
                    break;
                }

                const id = `${path.mode}_${areaIndex++}`;
                areas.push({
                    id,
                    mode: path.mode,
                    feature: {
                        type: 'Feature',
                        id,
                        geometry: createSegmentCorridorPolygon(
                            simplified[index],
                            simplified[index + 1],
                            ROUTING_PREFERENCE_BUFFER_METERS
                        ),
                        properties: {},
                    },
                });
                areasForPath++;
            }
        }
    }

    return areas;
}

function buildAreaCondition(areaIds: string[]): string | undefined {
    if (areaIds.length === 0) {
        return undefined;
    }

    return areaIds.map((id) => `in_${id}`).join(' || ');
}

export function buildGraphHopperCustomModel(
    graphHopperProfile: string,
    privateRoads: boolean,
    preferTrails: boolean,
    savedPaths: SavedPathEntry[],
    routePoints: Coordinates[],
    selectedProfile?: string,
    includeSnowmobileTagPriority = true,
    winterPreferredPaths: SavedPathEntry[] = []
): GraphHopperCustomModel {
    const priority: GraphHopperStatement[] = [];
    const prefersDirectFootRoutes = graphHopperProfile === 'foot' && !preferTrails;
    const isWinterRunning = selectedProfile === 'winter_running';

    if (!privateRoads && graphhopperPrivateAccessConditions[graphHopperProfile]) {
        priority.push({
            if: graphhopperPrivateAccessConditions[graphHopperProfile],
            multiply_by: '0.0',
        });
    }

    if (prefersDirectFootRoutes && !isWinterRunning) {
        priority.push(...footPriority);
    }

    if (isWinterRunning && includeSnowmobileTagPriority) {
        priority.push(...winterRunningPriority);
    } else if (isWinterRunning) {
        priority.push(
            ...winterRunningPriority.filter(
                (statement) =>
                    statement.if !==
                    'snowmobile == YES || snowmobile == DESIGNATED || snowmobile == PERMISSIVE || snowmobile == OFFICIAL'
            )
        );
    } else if (preferTrails) {
        priority.push(...preferTrailsPriority);
    }

    const candidateSavedPaths = isWinterRunning
        ? [...winterPreferredPaths, ...savedPaths]
        : savedPaths;

    const relevantSavedPaths = candidateSavedPaths
        .filter((path) => !path.hidden && (path.mode === 'favorite' || path.mode === 'avoid'))
        .map((path) => ({
            path,
            distance: getPathDistanceToRouteMeters(path, routePoints),
        }))
        .filter(({ distance }) => distance <= ROUTING_PREFERENCE_MAX_DISTANCE_METERS)
        .sort((a, b) => a.distance - b.distance)
        .map(({ path }) => path);
    const preferenceAreas = buildRoutingPreferenceAreas(relevantSavedPaths);

    const avoidCondition = buildAreaCondition(
        preferenceAreas.filter((area) => area.mode === 'avoid').map((area) => area.id)
    );
    const favoriteCondition = buildAreaCondition(
        preferenceAreas.filter((area) => area.mode === 'favorite').map((area) => area.id)
    );

    if (avoidCondition && favoriteCondition) {
        priority.push(
            {
                if: avoidCondition,
                multiply_by: AVOID_PRIORITY_MULTIPLIER,
            },
            {
                else_if: favoriteCondition,
                multiply_by: FAVORITE_PRIORITY_MULTIPLIER,
            }
        );
    } else if (avoidCondition) {
        priority.push({
            if: avoidCondition,
            multiply_by: AVOID_PRIORITY_MULTIPLIER,
        });
    } else if (favoriteCondition) {
        priority.push({
            if: favoriteCondition,
            multiply_by: FAVORITE_PRIORITY_MULTIPLIER,
        });
    }

    if (priority.length === 0 && preferenceAreas.length === 0) {
        return {};
    }

    const customModel: GraphHopperCustomModel = {};
    if (priority.length > 0) {
        customModel.priority = priority;
    }
    if (preferenceAreas.length > 0) {
        customModel.distance_influence = ROUTING_PREFERENCE_DISTANCE_INFLUENCE;
        customModel.areas = {
            type: 'FeatureCollection',
            features: preferenceAreas.map((area) => area.feature),
        };
    } else if (prefersDirectFootRoutes && !isWinterRunning) {
        customModel.distance_influence = FOOT_DISTANCE_INFLUENCE;
    }

    return customModel;
}

function buildRouteFromGraphHopperResponse(json: any): TrackPoint[] {
    let route: TrackPoint[] = [];
    let coordinates = json.paths[0].points.coordinates;
    let details = json.paths[0].details;

    for (let i = 0; i < coordinates.length; i++) {
        route.push(
            new TrackPoint({
                attributes: {
                    lat: coordinates[i][1],
                    lon: coordinates[i][0],
                },
                ele: coordinates[i][2] ?? (i > 0 ? route[i - 1].ele : 0),
                extensions: {},
            })
        );
    }

    for (let key of graphhopperDetails) {
        let detail = details[key];
        for (let i = 0; i < detail.length; i++) {
            for (let j = detail[i][0]; j < detail[i][1] + (i == detail.length - 1); j++) {
                if (detail[i][2] !== undefined && detail[i][2] !== 'missing') {
                    if (key === 'road_class') {
                        route[j].setExtension('highway', detail[i][2]);
                    } else if (key === 'hike_rating') {
                        const sacScale = hikeRatingToSACScale[detail[i][2]];
                        if (sacScale) {
                            route[j].setExtension('sac_scale', sacScale);
                        }
                    } else if (key === 'mtb_rating') {
                        const mtbScale = mtbRatingToScale[detail[i][2]];
                        if (mtbScale) {
                            route[j].setExtension('mtb_scale', mtbScale);
                        }
                    } else if (key === 'surface' && detail[i][2] !== 'other') {
                        route[j].setExtension('surface', detail[i][2]);
                    }
                }
            }
        }
    }

    return route;
}

function buildWinterRouteGeometryFromFeatures(
    points: Coordinates[],
    features: GeoJSON.Feature[],
    preferSnowmobile = false
): WinterOverlayRoutePoint[] | null {
    if (points.length < 2 || features.length === 0) {
        return null;
    }

    const graph = buildWinterOverlayGraph(features);
    if (graph.edges.length === 0) {
        return null;
    }

    if (preferSnowmobile && !graph.edges.some((edge) => hasSnowmobileMetadata(edge.metadata))) {
        return null;
    }

    const routePoints: WinterOverlayRoutePoint[] = [];

    for (let index = 0; index < points.length - 1; index++) {
        const segment = buildWinterRouteSegment(
            points[index],
            points[index + 1],
            graph,
            preferSnowmobile
        );
        if (!segment) {
            return null;
        }

        segment.forEach((point) => {
            if (
                routePoints.length > 0 &&
                sameCoordinates(routePoints[routePoints.length - 1].coordinates, point.coordinates)
            ) {
                return;
            }

            routePoints.push(point);
        });
    }

    return routePoints;
}

export function buildWinterOverlayRouteGeometry(
    points: Coordinates[],
    features: GeoJSON.Feature[]
): Coordinates[] | null {
    const snowmobileFeatures = features.filter((feature) =>
        hasTruthySnowmobileTag(feature.properties)
    );
    const preferredRoute = buildWinterRouteGeometryFromFeatures(points, snowmobileFeatures, true);
    if (preferredRoute) {
        return preferredRoute.map((point) => point.coordinates);
    }

    const fallbackRoute = buildWinterRouteGeometryFromFeatures(points, features);
    return fallbackRoute ? fallbackRoute.map((point) => point.coordinates) : null;
}

async function getWinterOverlayRoute(
    points: Coordinates[],
    features: GeoJSON.Feature[]
): Promise<TrackPoint[] | null> {
    const snowmobileFeatures = features.filter((feature) =>
        hasTruthySnowmobileTag(feature.properties)
    );
    const routePoints =
        buildWinterRouteGeometryFromFeatures(points, snowmobileFeatures, true) ??
        buildWinterRouteGeometryFromFeatures(points, features);

    if (!routePoints) {
        return null;
    }

    const route = routePoints.map((point) => {
        const trackPoint = new TrackPoint({
            attributes: {
                lat: point.coordinates.lat,
                lon: point.coordinates.lon,
            },
            extensions: {},
        });

        Object.entries(point.metadata).forEach(([key, value]) => {
            if (value) {
                trackPoint.setExtension(key, value);
            }
        });

        return trackPoint;
    });

    const elevations = await getElevation(route);
    route.forEach((point, index) => {
        point.ele = elevations[index];
    });

    return route;
}

async function getGraphHopperRoute(
    points: Coordinates[],
    graphHopperProfile: string,
    privateRoads: boolean,
    preferTrails: boolean,
    selectedProfile?: string
): Promise<TrackPoint[]> {
    const savedPaths = Object.values(get(library).savedPaths);
    const winterPreferredPaths = getWinterPreferredPaths(get(highwaysData).features);
    const customModel = buildGraphHopperCustomModel(
        graphHopperProfile,
        privateRoads,
        preferTrails,
        savedPaths,
        points,
        selectedProfile,
        false,
        winterPreferredPaths
    );

    let response = await fetch(`${config.apiUrl}route`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            points: points.map((point) => [point.lon, point.lat]),
            profile: graphHopperProfile,
            elevation: true,
            points_encoded: false,
            details: graphhopperDetails,
            ...(Object.keys(customModel).length > 0
                ? { custom_model: customModel, 'ch.disable': true }
                : {}),
        }),
    });

    if (!response.ok) {
        const error = await response.json();

        if (error.message.includes('Cannot find point 0')) {
            throw new Error('toolbar.routing.error.from');
        } else if (error.message.includes('Cannot find point 1')) {
            if (points.length == 3) {
                throw new Error('toolbar.routing.error.via');
            } else {
                throw new Error('toolbar.routing.error.to');
            }
        } else if (error.hints[0].details.includes('PointDistanceExceededException')) {
            throw new Error('toolbar.routing.error.distance');
        } else if (error.hints[0].details.includes('ConnectionNotFoundException')) {
            throw new Error('toolbar.routing.error.connection');
        } else {
            throw new Error(error.message);
        }
    }

    return buildRouteFromGraphHopperResponse(await response.json());
}

async function getBRouterRoute(
    points: Coordinates[],
    brouterProfile: string
): Promise<TrackPoint[]> {
    let url = `https://brouter.de/brouter?lonlats=${points.map((point) => `${point.lon.toFixed(8)},${point.lat.toFixed(8)}`).join('|')}&profile=${brouterProfile}&format=geojson&alternativeidx=0`;

    let response = await fetch(url);

    if (!response.ok) {
        const error = await response.text();
        if (error.includes('from-position not mapped in existing datafile')) {
            throw new Error('toolbar.routing.error.from');
        } else if (error.includes('via1-position not mapped in existing datafile')) {
            throw new Error('toolbar.routing.error.via');
        } else if (error.includes('to-position not mapped in existing datafile')) {
            throw new Error('toolbar.routing.error.to');
        } else if (error.includes('Time-out')) {
            throw new Error('toolbar.routing.error.timeout');
        } else {
            throw new Error(error);
        }
    }

    let geojson = await response.json();

    let route: TrackPoint[] = [];
    let coordinates = geojson.features[0].geometry.coordinates;
    let messages = geojson.features[0].properties.messages;

    const lngIdx = messages[0].indexOf('Longitude');
    const latIdx = messages[0].indexOf('Latitude');
    const tagIdx = messages[0].indexOf('WayTags');
    let messageIdx = 1;
    let tags = messageIdx < messages.length ? getTags(messages[messageIdx][tagIdx]) : {};

    for (let i = 0; i < coordinates.length; i++) {
        route.push(
            new TrackPoint({
                attributes: {
                    lat: coordinates[i][1],
                    lon: coordinates[i][0],
                },
                ele: coordinates[i][2] ?? (i > 0 ? route[i - 1].ele : 0),
            })
        );

        if (
            messageIdx < messages.length &&
            coordinates[i][0] == Number(messages[messageIdx][lngIdx]) / 1000000 &&
            coordinates[i][1] == Number(messages[messageIdx][latIdx]) / 1000000
        ) {
            messageIdx++;

            if (messageIdx == messages.length) tags = {};
            else tags = getTags(messages[messageIdx][tagIdx]);
        }

        route[route.length - 1].setExtensions(tags);
    }

    return route;
}

function getTags(message: string): { [key: string]: string } {
    const fields = message.split(' ');
    let tags: { [key: string]: string } = {};
    for (let i = 0; i < fields.length; i++) {
        let [key, value] = fields[i].split('=');
        key = key.replace(/:/g, '_');
        tags[key] = value;
    }
    return tags;
}

function getIntermediatePoints(points: Coordinates[]): Promise<TrackPoint[]> {
    let route: TrackPoint[] = [];
    let step = 0.05;

    for (let i = 0; i < points.length - 1; i++) {
        // Add intermediate points between each pair of points
        let dist = distance(points[i], points[i + 1]) / 1000;
        for (let d = 0; d < dist; d += step) {
            let lat = points[i].lat + (d / dist) * (points[i + 1].lat - points[i].lat);
            let lon = points[i].lon + (d / dist) * (points[i + 1].lon - points[i].lon);
            route.push(
                new TrackPoint({
                    attributes: {
                        lat: lat,
                        lon: lon,
                    },
                })
            );
        }
    }

    route.push(
        new TrackPoint({
            attributes: {
                lat: points[points.length - 1].lat,
                lon: points[points.length - 1].lon,
            },
        })
    );

    return getElevation(route).then((elevations) => {
        route.forEach((point, i) => {
            point.ele = elevations[i];
        });
        return route;
    });
}
