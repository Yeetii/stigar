import { library } from '#lib/logic/library.js';
import type { SavedPathGeometry } from '#lib/logic/library.js';
import { fetchOverpassJson } from '#lib/components/map/overpass.js';

export type TrailMarkingPopupItem = {
    _type: 'trail-marking';
    osmId: string;
    name: string;
    highway?: string;
    surface?: string;
    lat: number;
    lon: number;
    geometry: SavedPathGeometry;
};

const HIGHWAY_DISPLAY_NAMES: Record<string, string> = {
    path: 'Trail',
    footway: 'Footway',
    track: 'Track',
    bridleway: 'Bridleway',
    cycleway: 'Cycleway',
    steps: 'Stairs',
    via_ferrata: 'Via ferrata',
    pedestrian: 'Pedestrian path',
    hiking: 'Hiking path',
    service: 'Service road',
    residential: 'Residential road',
    tertiary: 'Tertiary road',
    secondary: 'Secondary road',
    primary: 'Primary road',
    motorway: 'Motorway',
};

function buildBBox(lat: number, lon: number, meters = 60) {
    const latDegrees = meters / 111000;
    const lonDegrees = meters / (111000 * Math.cos((lat * Math.PI) / 180));
    return {
        minLat: lat - latDegrees,
        minLon: lon - lonDegrees,
        maxLat: lat + latDegrees,
        maxLon: lon + lonDegrees,
    };
}

function buildOverpassQuery(lat: number, lon: number) {
    const { minLat, minLon, maxLat, maxLon } = buildBBox(lat, lon, 60);
    return `[out:json];way[highway](${minLat},${minLon},${maxLat},${maxLon});out tags geom;`;
}

function highwayPriority(highway: string | undefined) {
    const priority: Record<string, number> = {
        path: 0,
        footway: 0,
        track: 0,
        bridleway: 0,
        cycleway: 1,
        steps: 1,
        via_ferrata: 1,
        hiking: 1,
        service: 2,
        residential: 2,
        tertiary: 2,
        secondary: 3,
        primary: 3,
        motorway: 4,
    };
    return highway && priority[highway] !== undefined ? priority[highway] : 5;
}

function wayToLineString(element: any): GeoJSON.LineString | null {
    const coordinates: GeoJSON.Position[] = (element.geometry ?? []).map((point: any) => [
        point.lon,
        point.lat,
    ]);
    if (coordinates.length < 2) return null;
    return { type: 'LineString', coordinates };
}

function distanceSq(lat: number, lon: number, way: any): number {
    const points: { lat: number; lon: number }[] = way.geometry ?? [];
    if (points.length === 0) return Infinity;
    const mid = points[Math.floor(points.length / 2)];
    const dlat = mid.lat - lat;
    const dlon = mid.lon - lon;
    return dlat * dlat + dlon * dlon;
}

export async function fetchNearestTrail(
    lat: number,
    lon: number
): Promise<TrailMarkingPopupItem | null> {
    const query = buildOverpassQuery(lat, lon);
    const data = await fetchOverpassJson(query);

    const ways: any[] = (data.elements ?? []).filter(
        (element: any) => element.type === 'way' && (element.geometry?.length ?? 0) >= 2
    );

    if (ways.length === 0) return null;

    ways.sort((a, b) => {
        const pa = highwayPriority(a.tags?.highway);
        const pb = highwayPriority(b.tags?.highway);
        if (pa !== pb) {
            return pa - pb;
        }
        return distanceSq(lat, lon, a) - distanceSq(lat, lon, b);
    });
    const way = ways[0];
    const geometry = wayToLineString(way);
    if (!geometry) return null;

    const osmId = `way:${way.id}`;
    const existing = library.findSavedPathByOsmId(osmId);
    const highway = way.tags?.highway;
    const surface = way.tags?.surface;
    const defaultName = highway
        ? (HIGHWAY_DISPLAY_NAMES[highway] ??
          highway.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
        : undefined;
    const unnamedName = highway === 'path' ? 'Trail' : (defaultName ?? 'Unnamed way');
    const name: string = way.tags?.name ?? way.tags?.['name:en'] ?? unnamedName;

    return {
        _type: 'trail-marking',
        osmId,
        name: existing?.name ?? name,
        highway,
        surface,
        lat,
        lon,
        geometry,
    };
}
