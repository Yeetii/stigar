import { MapPopup } from '$lib/components/map/map-popup';
import { library } from '$lib/logic/library';
import type { SavedPathGeometry } from '$lib/logic/library';
import type maplibregl from 'maplibre-gl';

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
        (v) => `way[highway=${v}](around:30,${lat},${lon});`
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

export class TrailMarkingLayer {
    private map: maplibregl.Map;
    private popup: MapPopup;
    private onClickBound = this.onClick.bind(this);
    private pending = false;

    constructor(map: maplibregl.Map) {
        this.map = map;
        this.popup = new MapPopup(map, {
            closeButton: false,
            focusAfterOpen: false,
            maxWidth: undefined,
            offset: 15,
        });
    }

    add() {
        this.map.on('click', this.onClickBound);
    }

    remove() {
        this.map.off('click', this.onClickBound);
        this.popup.remove();
    }

    private onClick(e: maplibregl.MapMouseEvent) {
        // Ignore if another interactive layer consumed the event
        if ((e as any)._defaultPrevented) return;

        // Only query at reasonable zoom levels
        if (this.map.getZoom() < 10) return;

        // Avoid overlapping queries
        if (this.pending) return;

        const { lat, lng } = e.lngLat;
        const query = buildOverpassQuery(lat, lng);
        const url = `${OVERPASS_URL}?data=${encodeURIComponent(query)}`;

        this.pending = true;
        fetch(url)
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((data) => {
                const ways: any[] = (data.elements ?? []).filter(
                    (el: any) => el.type === 'way' && (el.geometry?.length ?? 0) >= 2
                );

                if (ways.length === 0) return;

                // Pick the way whose midpoint is closest to the click
                ways.sort((a, b) => distanceSq(lat, lng, a) - distanceSq(lat, lng, b));
                const way = ways[0];

                const geometry = wayToLineString(way);
                if (!geometry) return;

                const osmId = `way:${way.id}`;
                const existing = library.findSavedPathByOsmId(osmId);
                const name: string =
                    way.tags?.name ?? way.tags?.['name:en'] ?? `Unnamed Trail (${way.id})`;

                const item: TrailMarkingPopupItem = {
                    _type: 'trail-marking',
                    osmId,
                    name,
                    lat,
                    lon: lng,
                    geometry,
                };

                if (existing) {
                    // Preserve the name the user may have customised via the library
                    item.name = existing.name;
                }

                this.popup.setItem({ item });
            })
            .catch(() => {})
            .finally(() => {
                this.pending = false;
            });
    }
}
