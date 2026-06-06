import type maplibregl from 'maplibre-gl';

function easeOutCubic(value: number) {
    return 1 - (1 - value) ** 3;
}

export function getGeometryCoordinates(geometry: GeoJSON.Geometry): [number, number][] {
    switch (geometry.type) {
        case 'Point':
            return [geometry.coordinates as [number, number]];
        case 'MultiPoint':
        case 'LineString':
            return geometry.coordinates as [number, number][];
        case 'MultiLineString':
        case 'Polygon':
            return geometry.coordinates.flat() as [number, number][];
        case 'MultiPolygon':
            return geometry.coordinates.flat(2) as [number, number][];
        default:
            return [];
    }
}

export function zoomToCoordinates(mapInstance: maplibregl.Map, coordinates: [number, number][]) {
    if (coordinates.length === 0) {
        return false;
    }

    let west = Number.POSITIVE_INFINITY;
    let south = Number.POSITIVE_INFINITY;
    let east = Number.NEGATIVE_INFINITY;
    let north = Number.NEGATIVE_INFINITY;

    for (const [lng, lat] of coordinates) {
        west = Math.min(west, lng);
        south = Math.min(south, lat);
        east = Math.max(east, lng);
        north = Math.max(north, lat);
    }

    if (
        !Number.isFinite(west) ||
        !Number.isFinite(south) ||
        !Number.isFinite(east) ||
        !Number.isFinite(north)
    ) {
        return false;
    }

    if (west === east && south === north) {
        mapInstance.easeTo({
            center: [west, south],
            zoom: Math.max(mapInstance.getZoom(), 12),
            duration: 700,
            easing: easeOutCubic,
        });
        return true;
    }

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
    mapInstance.fitBounds(
        [
            [west, south],
            [east, north],
        ],
        {
            padding: isMobile ? 0 : 80,
            duration: 700,
            easing: easeOutCubic,
            maxZoom: 15,
        }
    );
    return true;
}

export function zoomToGeometry(mapInstance: maplibregl.Map, geometry: GeoJSON.Geometry) {
    return zoomToCoordinates(mapInstance, getGeometryCoordinates(geometry));
}

export function focusPeakFeature(mapInstance: maplibregl.Map, feature: GeoJSON.Feature) {
    const geometry = feature.geometry;
    if (!geometry || geometry.type !== 'Point') {
        return false;
    }

    return zoomToCoordinates(mapInstance, [geometry.coordinates as [number, number]]);
}
