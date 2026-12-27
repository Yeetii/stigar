import type { GPXFile } from 'gpx';
import {
    getChildren,
    getFileIdFromRef,
    getFolderIdFromRef,
    isFileRef,
    isFolderRef,
    type LibraryRef,
    type LibraryState,
} from '#lib/logic/library.js';
import type { GPXFileState } from '#lib/logic/file-state.js';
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

export function toggleRouteTypeFilter(activeRouteTypes: string[], type: string): string[] {
    return activeRouteTypes.includes(type)
        ? activeRouteTypes.filter((value) => value !== type)
        : [...activeRouteTypes, type];
}

export function shouldShowLibraryRefForRouteTypeFilter(
    refId: LibraryRef,
    libraryState: LibraryState,
    fileStates: Map<string, GPXFileState>,
    activeRouteTypes: string[]
): boolean {
    if (activeRouteTypes.length === 0) {
        return true;
    }

    if (isFileRef(refId)) {
        const file = fileStates.get(getFileIdFromRef(refId))?.file;
        return file ? shouldShowFileForRouteTypeFilter(file, activeRouteTypes) : true;
    }

    if (isFolderRef(refId)) {
        return getChildren(libraryState, getFolderIdFromRef(refId)).some((childRef) =>
            shouldShowLibraryRefForRouteTypeFilter(
                childRef,
                libraryState,
                fileStates,
                activeRouteTypes
            )
        );
    }

    return true;
}
