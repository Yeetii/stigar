import type { GPXFile } from 'gpx';
import { writable } from 'svelte/store';

export const routeTypeFilter = writable<string[]>([]);

export function matchesRouteTypeFilter(
    routeActivity: string | undefined,
    activeRouteTypes: string[]
): boolean {
    return activeRouteTypes.length === 0
        ? true
        : routeActivity !== undefined && activeRouteTypes.includes(routeActivity);
}

export function shouldShowFileForRouteTypeFilter(
    file: GPXFile,
    activeRouteTypes: string[]
): boolean {
    if (file.trk.length === 0) {
        return true;
    }

    return matchesRouteTypeFilter(file._data?.routeActivity, activeRouteTypes);
}
