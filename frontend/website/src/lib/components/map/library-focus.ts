import { get } from 'svelte/store';
import { map } from '#lib/components/map/map.js';
import { zoomToCoordinates } from '#lib/components/map/map-focus.js';
import {
    getLocationIdFromRef,
    getPathIdFromRef,
    isLocationRef,
    isPathRef,
    library,
    type LibraryRef,
} from '#lib/logic/library.js';

export function focusLibraryRefs(refs: LibraryRef[]) {
    const mapInstance = get(map);
    if (!mapInstance) {
        return false;
    }

    const libraryState = get(library);
    const coordinates: [number, number][] = [];

    for (const ref of refs) {
        if (isPathRef(ref)) {
            const path = libraryState.savedPaths[getPathIdFromRef(ref)];
            if (path) {
                coordinates.push(...getPathCoordinates(path.geometry));
            }
        } else if (isLocationRef(ref)) {
            const location = libraryState.locations[getLocationIdFromRef(ref)];
            if (location) {
                coordinates.push([
                    location.waypoint.attributes.lon,
                    location.waypoint.attributes.lat,
                ]);
            }
        }
    }

    return zoomToCoordinates(mapInstance, coordinates);
}

export function focusLibraryRef(ref: LibraryRef) {
    return focusLibraryRefs([ref]);
}

export function focusLibraryLocation(locationId: string) {
    return focusLibraryRef(`location:${locationId}`);
}

function getPathCoordinates(geometry: GeoJSON.LineString | GeoJSON.MultiLineString) {
    return geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates.flat();
}
