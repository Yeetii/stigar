import { library } from '$lib/logic/library';
import type { SavedPathGeometry } from '$lib/logic/library';

/** Highway values that represent hikeable / bikeable trails */
const TRAIL_HIGHWAY_VALUES = [
    'path',
    'footway',
    'track',
    'bridleway',
    'cycleway',
    'steps',
    'via_ferrata',
    'hiking',
];

const OVERPASS_URL = 'https://overpass.private.coffee/api/interpreter';

/**
 * Shape stored on a popup item so MapPopup.svelte can route it to TrailMarkingPopup.
 */
export type TrailMarkingPopupItem = {
    _type: 'trail-marking';
    osmId: string;
    name: string;
    lat: number;
    lon: number;
    geometry: SavedPathGeometry;
};

function buildOverpassQuery(lat: number, lon: number) {
    const filter = TRAIL_HIGHWAY_VALUES.map(
        (v) => `way[highway=${v}](around:50,${lat},${lon});`
    ).join('');
    return `[out:json];(${filter});out geom;`;
}

function wayToLineString(element: any): GeoJSON.LineString | null {
    const coords: GeoJSON.Position[] = (element.geometry ?? []).map((pt: any) => [pt.lon, pt.lat]);
    if (coords.length < 2) return null;
    return { type: 'LineString', coordinates: coords };
}

function distanceSq(lat: number, lon: number, way: any): number {
    // Use the midpoint of the way for a cheap proximity sort
    const pts: { lat: number; lon: number }[] = way.geometry ?? [];
    if (pts.length === 0) return Infinity;
    const mid = pts[Math.floor(pts.length / 2)];
    const dlat = mid.lat - lat;
    const dlon = mid.lon - lon;
    return dlat * dlat + dlon * dlon;
}

/**
 * Queries Overpass for the nearest hikeable trail within 50 m of the given
 * coordinates and returns a TrailMarkingPopupItem, or null if nothing was found.
 */
export async function fetchNearestTrail(
    lat: number,
    lon: number
): Promise<TrailMarkingPopupItem | null> {
    const query = buildOverpassQuery(lat, lon);
    const url = `${OVERPASS_URL}?data=${encodeURIComponent(query)}`;

    const data = await fetch(url).then((r) => (r.ok ? r.json() : Promise.reject()));

    const ways: any[] = (data.elements ?? []).filter(
        (el: any) => el.type === 'way' && (el.geometry?.length ?? 0) >= 2
    );

    if (ways.length === 0) return null;

    ways.sort((a, b) => distanceSq(lat, lon, a) - distanceSq(lat, lon, b));
    const way = ways[0];

    const geometry = wayToLineString(way);
    if (!geometry) return null;

    const osmId = `way:${way.id}`;
    const existing = library.findSavedPathByOsmId(osmId);
    const name: string = way.tags?.name ?? way.tags?.['name:en'] ?? `Unnamed Trail (${way.id})`;

    return {
        _type: 'trail-marking',
        osmId,
        name: existing?.name ?? name,
        lat,
        lon,
        geometry,
    };
}
