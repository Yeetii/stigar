import type { Coordinates } from 'gpx';
import { TrackPoint, distance } from 'gpx';
import { config } from '$lib/config';
import { library, type SavedPathEntry, type SavedPathGeometry } from '$lib/logic/library';
import { settings } from '$lib/logic/settings';
import { getElevation } from '$lib/utils';
import { get } from 'svelte/store';
import { routingProfiles } from './routing-profile-metadata';

export { routingProfiles } from './routing-profile-metadata';

const { routing, routingProfile, privateRoads } = settings;

export function route(points: Coordinates[]): Promise<TrackPoint[]> {
    if (get(routing)) {
        const selectedProfile = get(routingProfile);
        const profile = routingProfiles[selectedProfile];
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
        if: 'snowmobile == YES',
        multiply_by: '8.0',
    },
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
    selectedProfile?: string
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

    if (isWinterRunning) {
        priority.push(...winterRunningPriority);
    } else if (preferTrails) {
        priority.push(...preferTrailsPriority);
    }

    const relevantSavedPaths = savedPaths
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

async function getGraphHopperRoute(
    points: Coordinates[],
    graphHopperProfile: string,
    privateRoads: boolean,
    preferTrails: boolean,
    selectedProfile?: string
): Promise<TrackPoint[]> {
    const savedPaths = Object.values(get(library).savedPaths);
    const customModel = buildGraphHopperCustomModel(
        graphHopperProfile,
        privateRoads,
        preferTrails,
        savedPaths,
        points,
        selectedProfile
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

        if (selectedProfile === 'winter_running' && errorContainsSnowmobileValidationIssue(error)) {
            return getGraphHopperRoute(
                points,
                graphHopperProfile,
                privateRoads,
                preferTrails,
                undefined
            );
        }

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

    let json = await response.json();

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

function errorContainsSnowmobileValidationIssue(error: any): boolean {
    const parts = [
        error?.message,
        ...(error?.hints?.map((hint: any) => hint?.message || hint?.details) ?? []),
    ]
        .filter((value): value is string => typeof value === 'string')
        .map((value) => value.toLowerCase());

    return parts.some((value) => value.includes('snowmobile'));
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
