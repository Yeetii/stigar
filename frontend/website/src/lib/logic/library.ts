import { GPXFile, type TrackSegment } from 'gpx';
import {
    ListFileItem,
    ListTrackItem,
    ListTrackSegmentItem,
    ListWaypointItem,
} from '$lib/components/file-list/file-list';
import { fileActions } from '$lib/logic/file-actions';
import { fileStateCollection } from '$lib/logic/file-state';
import { fileActionManager } from '$lib/logic/file-action-manager';
import { settings } from '$lib/logic/settings';
import { get } from 'svelte/store';

export type SavedPathMode = 'favorite' | 'avoid';
export type LibraryRef = `folder:${string}` | `file:${string}` | `path:${string}`;

export type SavedPathGeometry = GeoJSON.LineString | GeoJSON.MultiLineString;

export interface LibraryFolder {
    id: string;
    name: string;
    hidden: boolean;
}

export interface SavedPathEntry {
    id: string;
    name: string;
    mode: SavedPathMode;
    hidden: boolean;
    geometry: SavedPathGeometry;
}

export interface LibraryState {
    version: 1;
    rootIds: LibraryRef[];
    folderChildren: Record<string, LibraryRef[]>;
    folders: Record<string, LibraryFolder>;
    savedPaths: Record<string, SavedPathEntry>;
}

const defaultLibraryState: LibraryState = {
    version: 1,
    rootIds: [],
    folderChildren: {},
    folders: {},
    savedPaths: {},
};

function cloneState<T>(value: T): T {
    return structuredClone(value);
}

function asLibraryRef(value: string): LibraryRef | undefined {
    if (isFolderRef(value) || isFileRef(value) || isPathRef(value)) {
        return value;
    }
    return undefined;
}

function normalizeArray(value: unknown): LibraryRef[] {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.map((entry) => asLibraryRef(String(entry))).filter((entry) => entry !== undefined);
}

function normalizeLibraryState(value: unknown): LibraryState {
    if (!value || typeof value !== 'object') {
        return cloneState(defaultLibraryState);
    }

    const record = value as Record<string, unknown>;
    const folders = Object.fromEntries(
        Object.entries((record.folders as Record<string, unknown>) ?? {}).map(([id, folder]) => {
            const folderRecord = folder as Record<string, unknown>;
            return [
                id,
                {
                    id,
                    name:
                        typeof folderRecord?.name === 'string' && folderRecord.name.trim() !== ''
                            ? folderRecord.name
                            : 'New folder',
                    hidden: folderRecord?.hidden === true,
                } satisfies LibraryFolder,
            ];
        })
    );
    const savedPaths = Object.fromEntries(
        Object.entries((record.savedPaths as Record<string, unknown>) ?? {}).flatMap(
            ([id, path]) => {
                const pathRecord = path as Record<string, unknown>;
                const geometry = pathRecord?.geometry as SavedPathGeometry | undefined;
                if (
                    !geometry ||
                    (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString')
                ) {
                    return [];
                }
                return [
                    [
                        id,
                        {
                            id,
                            name:
                                typeof pathRecord.name === 'string' && pathRecord.name.trim() !== ''
                                    ? pathRecord.name
                                    : 'Saved path',
                            mode: pathRecord.mode === 'avoid' ? 'avoid' : 'favorite',
                            hidden: pathRecord.hidden === true,
                            geometry,
                        } satisfies SavedPathEntry,
                    ],
                ];
            }
        )
    );
    const folderChildren = Object.fromEntries(
        Object.entries((record.folderChildren as Record<string, unknown>) ?? {}).map(
            ([folderId, children]) => [folderId, normalizeArray(children)]
        )
    );

    return {
        version: 1,
        rootIds: normalizeArray(record.rootIds),
        folderChildren,
        folders,
        savedPaths,
    };
}

function uniqueRefs(entries: LibraryRef[]) {
    return Array.from(new Set(entries));
}

function folderRef(folderId: string): LibraryRef {
    return `folder:${folderId}`;
}

function fileRef(fileId: string): LibraryRef {
    return `file:${fileId}`;
}

function pathRef(pathId: string): LibraryRef {
    return `path:${pathId}`;
}

export function isFolderRef(refId: string): refId is `folder:${string}` {
    return refId.startsWith('folder:');
}

export function isFileRef(refId: string): refId is `file:${string}` {
    return refId.startsWith('file:');
}

export function isPathRef(refId: string): refId is `path:${string}` {
    return refId.startsWith('path:');
}

export function getFolderIdFromRef(refId: `folder:${string}`): string {
    return refId.slice('folder:'.length);
}

export function getFileIdFromRef(refId: `file:${string}`): string {
    return refId.slice('file:'.length);
}

export function getPathIdFromRef(refId: `path:${string}`): string {
    return refId.slice('path:'.length);
}

export function getChildren(state: LibraryState, folderId: string | null): LibraryRef[] {
    const entries = folderId === null ? state.rootIds : (state.folderChildren[folderId] ?? []);
    return uniqueRefs(entries).filter((refId) => isValidRef(state, refId));
}

function isValidRef(state: LibraryState, refId: LibraryRef) {
    if (isFolderRef(refId)) {
        return state.folders[getFolderIdFromRef(refId)] !== undefined;
    }
    if (isPathRef(refId)) {
        return state.savedPaths[getPathIdFromRef(refId)] !== undefined;
    }
    return true;
}

function removeRefEverywhere(state: LibraryState, refId: LibraryRef) {
    state.rootIds = state.rootIds.filter((entry) => entry !== refId);
    Object.keys(state.folderChildren).forEach((folderId) => {
        state.folderChildren[folderId] = (state.folderChildren[folderId] ?? []).filter(
            (entry) => entry !== refId
        );
    });
}

function insertRef(
    state: LibraryState,
    parentFolderId: string | null,
    refId: LibraryRef,
    index?: number
) {
    const target =
        parentFolderId === null ? state.rootIds : (state.folderChildren[parentFolderId] ??= []);
    const safeIndex =
        index === undefined ? target.length : Math.max(0, Math.min(index, target.length));
    target.splice(safeIndex, 0, refId);
}

function findParentFolderId(state: LibraryState, refId: LibraryRef): string | null | undefined {
    if (state.rootIds.includes(refId)) {
        return null;
    }
    for (const [folderId, children] of Object.entries(state.folderChildren)) {
        if (children.includes(refId)) {
            return folderId;
        }
    }
    return undefined;
}

export function getParentFolderId(
    state: LibraryState,
    refId: LibraryRef
): string | null | undefined {
    return findParentFolderId(state, refId);
}

function getDescendantFolderIds(state: LibraryState, folderId: string): string[] {
    const descendants: string[] = [];
    for (const refId of getChildren(state, folderId)) {
        if (isFolderRef(refId)) {
            const childFolderId = getFolderIdFromRef(refId);
            descendants.push(childFolderId, ...getDescendantFolderIds(state, childFolderId));
        }
    }
    return descendants;
}

function getDescendantRefs(state: LibraryState, folderId: string): LibraryRef[] {
    const descendants: LibraryRef[] = [];
    for (const refId of getChildren(state, folderId)) {
        descendants.push(refId);
        if (isFolderRef(refId)) {
            descendants.push(...getDescendantRefs(state, getFolderIdFromRef(refId)));
        }
    }
    return descendants;
}

function flattenFileIds(
    state: LibraryState,
    folderId: string | null = null,
    output: string[] = []
) {
    for (const refId of getChildren(state, folderId)) {
        if (isFolderRef(refId)) {
            flattenFileIds(state, getFolderIdFromRef(refId), output);
        } else if (isFileRef(refId)) {
            output.push(getFileIdFromRef(refId));
        }
    }
    return output;
}

function syncFileRefs(state: LibraryState, fileIds: string[]) {
    const validFileRefs = new Set(fileIds.map((fileId) => fileRef(fileId)));

    state.rootIds = uniqueRefs(state.rootIds).filter(
        (refId) => !isFileRef(refId) || validFileRefs.has(refId)
    );
    Object.keys(state.folderChildren).forEach((folderId) => {
        state.folderChildren[folderId] = uniqueRefs(state.folderChildren[folderId] ?? []).filter(
            (refId) => !isFileRef(refId) || validFileRefs.has(refId)
        );
    });

    const assignedFileRefs = new Set(flattenFileIds(state).map((fileId) => fileRef(fileId)));
    fileIds.forEach((fileId) => {
        const refId = fileRef(fileId);
        if (!assignedFileRefs.has(refId)) {
            state.rootIds.push(refId);
        }
    });

    state.rootIds = uniqueRefs(state.rootIds);
    settings.fileOrder.set(flattenFileIds(state));
    return state;
}

function getSegmentsForItem(
    item: ListFileItem | ListTrackItem | ListTrackSegmentItem
): TrackSegment[] {
    const file = fileStateCollection.getFile(item.getFileId());
    if (!file) {
        return [];
    }

    if (item instanceof ListTrackSegmentItem) {
        return file.trk[item.getTrackIndex()]?.trkseg[item.getSegmentIndex()]
            ? [file.trk[item.getTrackIndex()].trkseg[item.getSegmentIndex()]]
            : [];
    }

    if (item instanceof ListTrackItem) {
        return file.trk[item.getTrackIndex()]?.trkseg ?? [];
    }

    return file.trk.flatMap((track) => track.trkseg);
}

function toSavedPathGeometry(segments: TrackSegment[]): SavedPathGeometry | null {
    const coordinates = segments
        .map((segment) =>
            segment.trkpt.map(
                (point) => [point.getLongitude(), point.getLatitude()] as [number, number]
            )
        )
        .filter((segmentCoordinates) => segmentCoordinates.length > 0);

    if (coordinates.length === 0) {
        return null;
    }

    if (coordinates.length === 1) {
        return {
            type: 'LineString',
            coordinates: coordinates[0],
        };
    }

    return {
        type: 'MultiLineString',
        coordinates,
    };
}

function getPathName(
    item: ListFileItem | ListTrackItem | ListTrackSegmentItem,
    mode: SavedPathMode
) {
    const file = fileStateCollection.getFile(item.getFileId());
    const fileName = file?.metadata.name ?? 'Route';
    if (item instanceof ListTrackSegmentItem) {
        return `${fileName} segment ${item.getSegmentIndex() + 1} (${mode})`;
    }
    if (item instanceof ListTrackItem) {
        return `${fileName} track ${item.getTrackIndex() + 1} (${mode})`;
    }
    return `${fileName} (${mode})`;
}

export function getFolderMoveTargets(state: LibraryState, excludedFolderId?: string) {
    const excluded = excludedFolderId
        ? new Set([excludedFolderId, ...getDescendantFolderIds(state, excludedFolderId)])
        : new Set<string>();
    const targets: { id: string; name: string }[] = [];

    function visit(folderId: string | null) {
        for (const refId of getChildren(state, folderId)) {
            if (!isFolderRef(refId)) {
                continue;
            }
            const childFolderId = getFolderIdFromRef(refId);
            if (excluded.has(childFolderId)) {
                continue;
            }
            targets.push({ id: childFolderId, name: state.folders[childFolderId].name });
            visit(childFolderId);
        }
    }

    visit(null);
    return targets;
}

export function isFolderHidden(state: LibraryState, folderId: string): boolean {
    return state.folders[folderId]?.hidden === true;
}

class LibraryStore {
    constructor() {
        fileStateCollection.subscribe((files) => {
            this.update((state) => syncFileRefs(state, Array.from(files.keys())));
        });
    }

    subscribe(run: (value: LibraryState) => void, invalidate?: (value?: LibraryState) => void) {
        return settings.libraryData.subscribe((value) => {
            const next = syncFileRefs(
                normalizeLibraryState(value),
                Array.from(get(fileStateCollection).keys())
            );
            run(next);
        }, invalidate);
    }

    update(updater: (state: LibraryState) => LibraryState | void) {
        settings.libraryData.update((value) => {
            const base = syncFileRefs(
                normalizeLibraryState(value),
                Array.from(get(fileStateCollection).keys())
            );
            const draft = cloneState(base);
            const updated = updater(draft) ?? draft;
            return syncFileRefs(updated, Array.from(get(fileStateCollection).keys()));
        });
    }

    createFolder(parentFolderId: string | null = null, name = 'New folder') {
        const folderId = crypto.randomUUID();
        this.update((state) => {
            state.folders[folderId] = { id: folderId, name, hidden: false };
            state.folderChildren[folderId] = [];
            insertRef(state, parentFolderId, folderRef(folderId));
            return state;
        });
        return folderId;
    }

    renameFolder(folderId: string, name: string) {
        this.update((state) => {
            if (state.folders[folderId]) {
                state.folders[folderId].name = name.trim() || state.folders[folderId].name;
            }
            return state;
        });
    }

    deleteFolder(folderId: string) {
        this.update((state) => {
            const parentFolderId = findParentFolderId(state, folderRef(folderId));
            const children = [...getChildren(state, folderId)];
            removeRefEverywhere(state, folderRef(folderId));
            delete state.folders[folderId];
            delete state.folderChildren[folderId];
            children.forEach((refId) => insertRef(state, parentFolderId ?? null, refId));
            return state;
        });
    }

    moveRef(refId: LibraryRef, targetFolderId: string | null) {
        this.moveRefToPosition(refId, targetFolderId);
    }

    moveRefToPosition(refId: LibraryRef, targetFolderId: string | null, index?: number) {
        this.update((state) => {
            if (isFolderRef(refId) && targetFolderId) {
                const folderId = getFolderIdFromRef(refId);
                if (
                    folderId === targetFolderId ||
                    getDescendantFolderIds(state, folderId).includes(targetFolderId)
                ) {
                    return state;
                }
            }

            const currentParentFolderId = findParentFolderId(state, refId);
            const source =
                currentParentFolderId === null
                    ? state.rootIds
                    : (state.folderChildren[currentParentFolderId ?? ''] ?? []);
            const currentIndex = source.indexOf(refId);

            removeRefEverywhere(state, refId);

            let targetIndex = index;
            if (
                targetIndex !== undefined &&
                currentParentFolderId === targetFolderId &&
                currentIndex !== -1 &&
                currentIndex < targetIndex
            ) {
                targetIndex -= 1;
            }

            insertRef(state, targetFolderId, refId, targetIndex);
            return state;
        });
    }

    moveFileToFolder(fileId: string, targetFolderId: string | null) {
        this.moveRef(fileRef(fileId), targetFolderId);
    }

    moveSavedPathToFolder(pathId: string, targetFolderId: string | null) {
        this.moveRef(pathRef(pathId), targetFolderId);
    }

    moveFolder(folderId: string, targetFolderId: string | null) {
        this.moveRef(folderRef(folderId), targetFolderId);
    }

    setSavedPathHidden(pathId: string, hidden: boolean) {
        this.update((state) => {
            if (state.savedPaths[pathId]) {
                state.savedPaths[pathId].hidden = hidden;
            }
            return state;
        });
    }

    renameSavedPath(pathId: string, name: string) {
        this.update((state) => {
            if (state.savedPaths[pathId]) {
                state.savedPaths[pathId].name = name.trim() || state.savedPaths[pathId].name;
            }
            return state;
        });
    }

    deleteSavedPath(pathId: string) {
        this.update((state) => {
            removeRefEverywhere(state, pathRef(pathId));
            delete state.savedPaths[pathId];
            return state;
        });
    }

    setFolderHidden(folderId: string, hidden: boolean) {
        const state = normalizeLibraryState(get(settings.libraryData));
        const descendants = getDescendantRefs(state, folderId);
        const fileIds = descendants
            .filter((refId): refId is `file:${string}` => isFileRef(refId))
            .map((refId) => getFileIdFromRef(refId));
        const pathIds = descendants
            .filter((refId): refId is `path:${string}` => isPathRef(refId))
            .map((refId) => getPathIdFromRef(refId));

        if (fileIds.length > 0) {
            fileActionManager.applyToFiles(fileIds, (file) => file.setHidden(hidden));
        }

        if (pathIds.length > 0) {
            this.update((current) => {
                if (current.folders[folderId]) {
                    current.folders[folderId].hidden = hidden;
                }
                pathIds.forEach((pathId) => {
                    if (current.savedPaths[pathId]) {
                        current.savedPaths[pathId].hidden = hidden;
                    }
                });
                return current;
            });
        } else {
            this.update((current) => {
                if (current.folders[folderId]) {
                    current.folders[folderId].hidden = hidden;
                }
                return current;
            });
        }
    }

    createLocationFromWaypoint(item: ListWaypointItem, parentFolderId: string | null = null) {
        const file = fileStateCollection.getFile(item.getFileId());
        const waypoint = file?.wpt[item.getWaypointIndex()];
        if (!waypoint) {
            return;
        }

        const locationFile = new GPXFile();
        locationFile.metadata.name = waypoint.name?.trim() || 'Saved location';
        locationFile.replaceWaypoints(0, -1, [waypoint.clone()]);
        fileActions.add(locationFile);

        if (locationFile._data.id) {
            this.moveFileToFolder(locationFile._data.id, parentFolderId);
        }
    }

    createSavedPathFromItem(
        item: ListFileItem | ListTrackItem | ListTrackSegmentItem,
        mode: SavedPathMode,
        parentFolderId: string | null = null
    ) {
        const geometry = toSavedPathGeometry(getSegmentsForItem(item));
        if (!geometry) {
            return;
        }

        const pathId = crypto.randomUUID();
        this.update((state) => {
            state.savedPaths[pathId] = {
                id: pathId,
                name: getPathName(item, mode),
                mode,
                hidden: false,
                geometry,
            };
            insertRef(state, parentFolderId, pathRef(pathId));
            return state;
        });
    }
}

export const library = new LibraryStore();
