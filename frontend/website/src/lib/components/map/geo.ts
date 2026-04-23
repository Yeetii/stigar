const bboxCache = new WeakMap<GeoJSON.Feature, [number, number, number, number] | null>();

function getFeatureBbox(feature: GeoJSON.Feature): [number, number, number, number] | null {
    let bbox = bboxCache.get(feature);
    if (bbox !== undefined) return bbox;
    const geom = feature.geometry;
    if (!geom) {
        bboxCache.set(feature, null);
        return null;
    }
    let minLng = Infinity,
        minLat = Infinity,
        maxLng = -Infinity,
        maxLat = -Infinity;

    function scanRing(ring: number[][]) {
        for (const [x, y] of ring) {
            if (x < minLng) minLng = x;
            if (x > maxLng) maxLng = x;
            if (y < minLat) minLat = y;
            if (y > maxLat) maxLat = y;
        }
    }

    if (geom.type === 'Polygon') {
        for (const ring of geom.coordinates) scanRing(ring);
    } else if (geom.type === 'MultiPolygon') {
        for (const polygon of geom.coordinates)
            for (const ring of polygon) scanRing(ring);
    } else {
        bboxCache.set(feature, null);
        return null;
    }
    bbox = [minLng, minLat, maxLng, maxLat];
    bboxCache.set(feature, bbox);
    return bbox;
}

export function pointInFeature(lng: number, lat: number, feature: GeoJSON.Feature) {
    const bbox = getFeatureBbox(feature);
    if (!bbox) return false;
    if (lng < bbox[0] || lng > bbox[2] || lat < bbox[1] || lat > bbox[3]) return false;
    const geom = feature.geometry;
    if (geom.type === 'Polygon') {
        return pointInPolygon(lng, lat, geom.coordinates);
    }
    if (geom.type === 'MultiPolygon') {
        for (const polygon of geom.coordinates) {
            if (pointInPolygon(lng, lat, polygon)) return true;
        }
    }
    return false;
}

function pointInPolygon(lng: number, lat: number, rings: number[][][]): boolean {
    if (rings.length === 0) return false;
    if (!pointInRing(lng, lat, rings[0])) return false;
    for (let index = 1; index < rings.length; index++) {
        if (pointInRing(lng, lat, rings[index])) return false;
    }
    return true;
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
    let inside = false;
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
        const [x1, y1] = ring[index];
        const [x2, y2] = ring[previous];
        const intersects =
            y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1 + 1e-12) + x1;
        if (intersects) inside = !inside;
    }
    return inside;
}

export function findContainingFeature(
    data: GeoJSON.FeatureCollection,
    lng: number,
    lat: number
): GeoJSON.Feature | null {
    for (const feature of data.features) {
        if (pointInFeature(lng, lat, feature)) return feature;
    }
    return null;
}

export function lngLatToTileIndices(lng: number, lat: number, zoom: number) {
    const normalizedLat = Math.max(Math.min(lat, 85.05112878), -85.05112878);
    const scale = 2 ** zoom;
    const maxIndex = scale - 1;
    const rawX = Math.floor(((lng + 180) / 360) * scale);
    const rawY = Math.floor(
        ((1 -
            Math.log(
                Math.tan((normalizedLat * Math.PI) / 180) +
                    1 / Math.cos((normalizedLat * Math.PI) / 180)
            ) /
                Math.PI) /
            2) *
            scale
    );

    return {
        x: Math.min(maxIndex, Math.max(0, rawX)),
        y: Math.min(maxIndex, Math.max(0, rawY)),
    };
}
