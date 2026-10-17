import { GPXFile, Waypoint, type TrackSegment, type WaypointType } from 'gpx';
import {
    ListFileItem,
    ListTrackItem,
    ListTrackSegmentItem,
    ListWaypointItem,
} from '#lib/components/file-list/file-list.js';
import { fileStateCollection } from '#lib/logic/file-state.js';
import { fileActionManager } from '#lib/logic/file-action-manager.js';
import { settings } from '#lib/logic/settings.js';
import { derived, get } from 'svelte/store';
import { deleteGarminCourse } from '#lib/logic/garmin.js';

export type SavedPathMode = 'favorite' | 'avoid';
export type LibraryRef =
    `folder:${string}` | `file:${string}` | `path:${string}` | `location:${string}`;

export type SavedPathGeometry = GeoJSON.LineString | GeoJSON.MultiLineString;

export interface LibraryFolder {
    id: string;
    name: string;
    hidden: boolean;
    color?: string;
}

export interface SavedPathEntry {
    id: string;
    name: string;
    mode: SavedPathMode;
    hidden: boolean;
    geometry: SavedPathGeometry;
    osmId?: string;
    highway?: string;
    surface?: string;
}

export interface LibraryLocationEntry {
    id: string;
    hidden: boolean;
    waypoint: WaypointType;
    linkedFileIds: string[];
    image?: string;
}

export interface LibraryState {
    version: 2;
    rootIds: LibraryRef[];
    folderChildren: Record<string, LibraryRef[]>;
    folders: Record<string, LibraryFolder>;
    savedPaths: Record<string, SavedPathEntry>;
    locations: Record<string, LibraryLocationEntry>;
}

const defaultLibraryState: LibraryState = {
    version: 2,
    rootIds: [],
    folderChildren: {},
    folders: {},
    savedPaths: {},
    locations: {},
};

function normalizeHexColor(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }

    const trimmed = value.trim();
    return /^#[0-9a-fA-F]{6}$/u.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

function cloneState<T>(value: T): T {
    return structuredClone(value);
}

function asLibraryRef(value: string): LibraryRef | undefined {
    if (isFolderRef(value) || isFileRef(value) || isPathRef(value) || isLocationRef(value)) {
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
                    color: normalizeHexColor(folderRecord?.color),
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
                const osmId =
                    typeof pathRecord.osmId === 'string' && pathRecord.osmId.trim() !== ''
                        ? pathRecord.osmId
                        : undefined;
                const highway =
                    typeof pathRecord.highway === 'string' && pathRecord.highway.trim() !== ''
                        ? pathRecord.highway
                        : undefined;
                const surface =
                    typeof pathRecord.surface === 'string' && pathRecord.surface.trim() !== ''
                        ? pathRecord.surface
                        : undefined;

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
                            ...(osmId !== undefined ? { osmId } : {}),
                            ...(highway !== undefined ? { highway } : {}),
                            ...(surface !== undefined ? { surface } : {}),
                        } satisfies SavedPathEntry,
                    ],
                ];
            }
        )
    );
    const locations = Object.fromEntries(
        Object.entries((record.locations as Record<string, unknown>) ?? {}).flatMap(
            ([id, location]) => {
                const locationRecord = location as Record<string, unknown>;
                const waypoint = normalizeWaypointType(locationRecord?.waypoint);
                if (!waypoint) {
                    return [];
                }
                const linkedFileIds = Array.isArray(locationRecord?.linkedFileIds)
                    ? Array.from(
                          new Set(
                              locationRecord.linkedFileIds
                                  .map((fileId) => String(fileId))
                                  .filter((fileId) => fileId !== '')
                          )
                      )
                    : [];
                const imageUrl =
                    typeof locationRecord.image === 'string' && locationRecord.image.trim() !== ''
                        ? locationRecord.image.trim()
                        : undefined;
                return [
                    [
                        id,
                        {
                            id,
                            hidden: locationRecord.hidden === true,
                            waypoint,
                            linkedFileIds,
                            ...(imageUrl !== undefined ? { image: imageUrl } : {}),
                        } satisfies LibraryLocationEntry,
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
        version: 2,
        rootIds: normalizeArray(record.rootIds),
        folderChildren,
        folders,
        savedPaths,
        locations,
    };
}

function normalizeWaypointType(value: unknown): WaypointType | null {
    if (!value || typeof value !== 'object') {
        return null;
    }

    const record = value as Record<string, unknown>;
    const attributes = record.attributes as Record<string, unknown> | undefined;
    const lat = Number(attributes?.lat);
    const lon = Number(attributes?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return null;
    }

    const normalized: WaypointType = {
        attributes: { lat, lon },
    };

    if (typeof record.ele === 'number') {
        normalized.ele = record.ele;
    }
    if (record.time instanceof Date) {
        normalized.time = record.time;
    } else if (typeof record.time === 'string' || typeof record.time === 'number') {
        const parsed = new Date(record.time);
        if (!isNaN(parsed.getTime())) {
            normalized.time = parsed;
        }
    }
    if (typeof record.name === 'string' && record.name.trim() !== '') {
        normalized.name = record.name;
    }
    if (typeof record.cmt === 'string' && record.cmt.trim() !== '') {
        normalized.cmt = record.cmt;
    }
    if (typeof record.desc === 'string' && record.desc.trim() !== '') {
        normalized.desc = record.desc;
    }
    if (typeof record.sym === 'string' && record.sym.trim() !== '') {
        normalized.sym = record.sym;
    }
    if (typeof record.type === 'string' && record.type.trim() !== '') {
        normalized.type = record.type;
    }

    const link = record.link as Record<string, unknown> | undefined;
    const linkAttributes = link?.attributes as Record<string, unknown> | undefined;
    if (typeof linkAttributes?.href === 'string' && linkAttributes.href.trim() !== '') {
        normalized.link = {
            attributes: {
                href: linkAttributes.href,
            },
            text: typeof link?.text === 'string' ? link.text : undefined,
            type: typeof link?.type === 'string' ? link.type : undefined,
        };
    }

    return normalized;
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

export function locationRef(locationId: string): LibraryRef {
    return `location:${locationId}`;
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

export function isLocationRef(refId: string): refId is `location:${string}` {
    return refId.startsWith('location:');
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

export function getLocationIdFromRef(refId: `location:${string}`): string {
    return refId.slice('location:'.length);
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
    if (isLocationRef(refId)) {
        return state.locations[getLocationIdFromRef(refId)] !== undefined;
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

function normalizeTopLevelRefs(state: LibraryState, refIds: LibraryRef[]) {
    const uniqueRefIds = uniqueRefs(refIds).filter((refId) => isValidRef(state, refId));

    return uniqueRefIds.filter((refId) => {
        let parentFolderId = findParentFolderId(state, refId);
        while (parentFolderId !== undefined && parentFolderId !== null) {
            if (uniqueRefIds.includes(folderRef(parentFolderId))) {
                return false;
            }
            parentFolderId = findParentFolderId(state, folderRef(parentFolderId));
        }
        return true;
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

export function getFileExportPath(state: LibraryState, fileId: string): string[] {
    const path: string[] = [];
    let parentFolderId = findParentFolderId(state, fileRef(fileId));

    while (parentFolderId !== null && parentFolderId !== undefined) {
        const folder = state.folders[parentFolderId];
        if (!folder) {
            break;
        }
        path.unshift(folder.name);
        parentFolderId = findParentFolderId(state, folderRef(parentFolderId));
    }

    return path;
}

export function getInheritedFolderColor(
    state: LibraryState,
    folderId: string | null | undefined
): string | undefined {
    let currentFolderId = folderId;

    while (currentFolderId !== null && currentFolderId !== undefined) {
        const color = state.folders[currentFolderId]?.color;
        if (color) {
            return color;
        }
        currentFolderId = findParentFolderId(state, folderRef(currentFolderId));
    }

    return undefined;
}

export function getLocationFolderColor(
    state: LibraryState,
    locationId: string
): string | undefined {
    return getInheritedFolderColor(state, findParentFolderId(state, locationRef(locationId)));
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
    const validFileIds = new Set(fileIds);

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

    Object.values(state.locations).forEach((location) => {
        location.linkedFileIds = Array.from(
            new Set(location.linkedFileIds.filter((fileId) => validFileIds.has(fileId)))
        );
    });

    state.rootIds = uniqueRefs(state.rootIds);
    settings.fileOrder.set(flattenFileIds(state));
    return state;
}

export function getLocationName(location: LibraryLocationEntry): string {
    return location.waypoint.name?.trim() || 'Saved location';
}

function createLocationWaypoint(waypoint: Waypoint): WaypointType {
    const normalized = normalizeWaypointType(waypoint.toWaypointType());
    return normalized ?? { attributes: waypoint.getCoordinates() };
}

function locationEqualsWaypoint(location: LibraryLocationEntry, waypoint: Waypoint) {
    return new Waypoint(location.waypoint).equals(waypoint);
}

export function getLinkedLocationsForFile(state: LibraryState, fileId: string) {
    return Object.values(state.locations).filter((location) =>
        location.linkedFileIds.includes(fileId)
    );
}

export function buildFileForExport(fileId: string, file: GPXFile) {
    const state = normalizeLibraryState(get(settings.libraryData));
    const linkedLocations = getLinkedLocationsForFile(state, fileId);
    if (linkedLocations.length === 0) {
        return file;
    }

    const exportFile = file.clone();
    const linkedWaypoints = linkedLocations
        .map((location) => new Waypoint(location.waypoint))
        .filter(
            (waypoint) =>
                !exportFile.wpt.some((existingWaypoint) => existingWaypoint.equals(waypoint))
        );

    if (linkedWaypoints.length > 0) {
        exportFile.replaceWaypoints(
            exportFile.wpt.length,
            exportFile.wpt.length - 1,
            linkedWaypoints
        );
    }

    return exportFile;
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
    private extractingFileIds = new Set<string>();
    private fileSubscriptions = new Map<string, () => void>();
    private readonly _state = derived(
        [settings.libraryData, fileStateCollection],
        ([$libraryData, $fileStateCollection]) =>
            syncFileRefs(
                normalizeLibraryState($libraryData),
                Array.from($fileStateCollection.keys())
            )
    );

    constructor() {
        // Keep the derived warm so the first subscriber gets a cached value
        // rather than triggering a cold-start computation synchronously.
        this._state.subscribe(() => {});

        fileStateCollection.subscribe((files) => {
            files.forEach((fileState, fileId) => {
                if (!this.fileSubscriptions.has(fileId)) {
                    const unsubscribe = fileState.subscribe((value) => {
                        if (value?.file?.wpt.length) {
                            this.extractLocationsFromFile(fileId);
                        }
                    });
                    this.fileSubscriptions.set(fileId, unsubscribe);
                }
            });

            Array.from(this.fileSubscriptions.keys()).forEach((fileId) => {
                if (!files.has(fileId)) {
                    this.fileSubscriptions.get(fileId)?.();
                    this.fileSubscriptions.delete(fileId);
                }
            });
        });
    }

    subscribe(run: (value: LibraryState) => void, invalidate?: (value?: LibraryState) => void) {
        return this._state.subscribe(run, invalidate);
    }

    update(updater: (state: LibraryState) => LibraryState | void) {
        settings.libraryData.update((value) => {
            const draft = normalizeLibraryState(value);
            const updated = updater(draft) ?? draft;
            return syncFileRefs(updated, Array.from(get(fileStateCollection).keys()));
        });
    }

    createFolder(parentFolderId: string | null = null, name = 'New folder') {
        const folderId = crypto.randomUUID();
        this.update((state) => {
            const inheritHidden = parentFolderId !== null && isFolderHidden(state, parentFolderId);
            state.folders[folderId] = {
                id: folderId,
                name,
                hidden: inheritHidden,
                color: undefined,
            };
            state.folderChildren[folderId] = [];
            insertRef(state, parentFolderId, folderRef(folderId));
            return state;
        });
        return folderId;
    }

    ensureFolderPath(path: string[], parentFolderId: string | null = null) {
        const normalizedPath = path.map((segment) => segment.trim()).filter((segment) => segment);
        if (normalizedPath.length === 0) {
            return parentFolderId;
        }

        let resolvedFolderId: string | null = parentFolderId;

        this.update((state) => {
            normalizedPath.forEach((segment) => {
                const existingFolderRef = getChildren(state, resolvedFolderId).find((refId) => {
                    if (!isFolderRef(refId)) {
                        return false;
                    }

                    const childFolderId = getFolderIdFromRef(refId);
                    return state.folders[childFolderId]?.name === segment;
                });

                if (existingFolderRef && isFolderRef(existingFolderRef)) {
                    resolvedFolderId = getFolderIdFromRef(existingFolderRef);
                    return;
                }

                const folderId = crypto.randomUUID();
                const inheritHidden =
                    resolvedFolderId !== null && isFolderHidden(state, resolvedFolderId);
                state.folders[folderId] = {
                    id: folderId,
                    name: segment,
                    hidden: inheritHidden,
                    color: undefined,
                };
                state.folderChildren[folderId] = [];
                insertRef(state, resolvedFolderId, folderRef(folderId));
                resolvedFolderId = folderId;
            });

            return state;
        });

        return resolvedFolderId;
    }

    createLocation(
        waypoint: WaypointType,
        parentFolderId: string | null = null,
        linkedFileIds: string[] = []
    ) {
        const normalizedWaypoint = normalizeWaypointType(waypoint);
        if (!normalizedWaypoint) {
            return;
        }

        const locationId = crypto.randomUUID();
        this.update((state) => {
            const inheritHidden = parentFolderId !== null && isFolderHidden(state, parentFolderId);
            state.locations[locationId] = {
                id: locationId,
                hidden: inheritHidden,
                waypoint: normalizedWaypoint,
                linkedFileIds: Array.from(new Set(linkedFileIds)),
            };
            insertRef(state, parentFolderId, locationRef(locationId));
            return state;
        });

        return locationId;
    }

    renameFolder(folderId: string, name: string) {
        this.update((state) => {
            if (state.folders[folderId]) {
                state.folders[folderId].name = name.trim() || state.folders[folderId].name;
            }
            return state;
        });
    }

    setFolderColor(folderId: string, color: string | undefined) {
        this.update((state) => {
            const folder = state.folders[folderId];
            if (folder) {
                folder.color = normalizeHexColor(color);
            }
            return state;
        });
    }

    deleteFolder(folderId: string) {
        this.update((state) => {
            removeRefEverywhere(state, folderRef(folderId));
            delete state.folders[folderId];
            delete state.folderChildren[folderId];
            return state;
        });
    }

    deleteRefs(refIds: LibraryRef[]) {
        const state = normalizeLibraryState(get(settings.libraryData));
        const topLevelRefs = normalizeTopLevelRefs(state, refIds);
        const allRefs = topLevelRefs.flatMap((refId) => {
            if (!isFolderRef(refId)) {
                return [refId];
            }

            const folderId = getFolderIdFromRef(refId);
            return [refId, ...getDescendantRefs(state, folderId)];
        });
        const fileIds = allRefs
            .filter((refId): refId is `file:${string}` => isFileRef(refId))
            .map((refId) => getFileIdFromRef(refId));
        const folderIds = allRefs
            .filter((refId): refId is `folder:${string}` => isFolderRef(refId))
            .map((refId) => getFolderIdFromRef(refId))
            .sort(
                (left, right) =>
                    getDescendantFolderIds(state, right).length -
                    getDescendantFolderIds(state, left).length
            );
        const pathIds = allRefs
            .filter((refId): refId is `path:${string}` => isPathRef(refId))
            .map((refId) => getPathIdFromRef(refId));
        const locationIds = allRefs
            .filter((refId): refId is `location:${string}` => isLocationRef(refId))
            .map((refId) => getLocationIdFromRef(refId));

        if (fileIds.length > 0) {
            fileActionManager.applyGlobal((draft) => {
                fileIds.forEach((fileId) => {
                    draft.delete(fileId);
                });
            });
            for (const fileId of fileIds) {
                const courseId = fileStateCollection.getFile(fileId)?._data?.garminCourseId;
                if (courseId) {
                    deleteGarminCourse(courseId);
                }
            }
        }

        if (pathIds.length > 0 || locationIds.length > 0) {
            this.update((current) => {
                pathIds.forEach((pathId) => {
                    removeRefEverywhere(current, pathRef(pathId));
                    delete current.savedPaths[pathId];
                });

                locationIds.forEach((locationId) => {
                    removeRefEverywhere(current, locationRef(locationId));
                    delete current.locations[locationId];
                });

                return current;
            });
        }

        folderIds.forEach((folderId) => {
            this.deleteFolder(folderId);
        });
    }

    moveRef(refId: LibraryRef, targetFolderId: string | null) {
        this.moveRefToPosition(refId, targetFolderId);
    }

    moveRefsToPosition(refIds: LibraryRef[], targetFolderId: string | null, index?: number) {
        let movedRefs: LibraryRef[] = [];

        this.update((state) => {
            const movableRefs = normalizeTopLevelRefs(state, refIds).filter((refId) => {
                if (isFolderRef(refId) && targetFolderId) {
                    const folderId = getFolderIdFromRef(refId);
                    return (
                        folderId !== targetFolderId &&
                        !getDescendantFolderIds(state, folderId).includes(targetFolderId)
                    );
                }
                return true;
            });

            if (movableRefs.length === 0) {
                return state;
            }

            const targetChildren = getChildren(state, targetFolderId);
            let targetIndex = index ?? targetChildren.length;
            const removedBeforeTarget = targetChildren
                .slice(0, targetIndex)
                .filter((refId) => movableRefs.includes(refId)).length;

            movableRefs.forEach((refId) => removeRefEverywhere(state, refId));
            targetIndex -= removedBeforeTarget;

            movableRefs.forEach((refId, refIndex) => {
                insertRef(state, targetFolderId, refId, targetIndex + refIndex);
            });

            movedRefs = movableRefs;
            return state;
        });

        if (movedRefs.length > 0) {
            const currentState = normalizeLibraryState(get(settings.libraryData));
            const targetHidden =
                targetFolderId !== null && isFolderHidden(currentState, targetFolderId);

            const folderIds = movedRefs.filter(isFolderRef).map(getFolderIdFromRef);
            const fileIds = movedRefs.filter(isFileRef).map(getFileIdFromRef);
            const pathIds = movedRefs.filter(isPathRef).map(getPathIdFromRef);
            const locationIds = movedRefs.filter(isLocationRef).map(getLocationIdFromRef);

            folderIds.forEach((folderId) => this.setFolderHidden(folderId, targetHidden));

            if (fileIds.length > 0) {
                fileActionManager.applyToFiles(fileIds, (file) => file.setHidden(targetHidden));
            }

            if (pathIds.length > 0 || locationIds.length > 0) {
                this.update((current) => {
                    pathIds.forEach((pathId) => {
                        if (current.savedPaths[pathId]) {
                            current.savedPaths[pathId].hidden = targetHidden;
                        }
                    });
                    locationIds.forEach((locationId) => {
                        if (current.locations[locationId]) {
                            current.locations[locationId].hidden = targetHidden;
                        }
                    });
                    return current;
                });
            }
        }
    }

    moveRefToPosition(refId: LibraryRef, targetFolderId: string | null, index?: number) {
        this.moveRefsToPosition([refId], targetFolderId, index);
    }

    moveFileToFolder(fileId: string, targetFolderId: string | null) {
        this.moveRef(fileRef(fileId), targetFolderId);
    }

    moveSavedPathToFolder(pathId: string, targetFolderId: string | null) {
        this.moveRef(pathRef(pathId), targetFolderId);
    }

    moveLocationToFolder(locationId: string, targetFolderId: string | null) {
        this.moveRef(locationRef(locationId), targetFolderId);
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

    setLocationHidden(locationId: string, hidden: boolean) {
        this.update((state) => {
            if (state.locations[locationId]) {
                state.locations[locationId].hidden = hidden;
            }
            return state;
        });
    }

    renameLocation(locationId: string, name: string) {
        this.update((state) => {
            const location = state.locations[locationId];
            if (location) {
                location.waypoint.name = name.trim() || getLocationName(location);
            }
            return state;
        });
    }

    updateLocationDetails(
        locationId: string,
        updates: {
            name?: string;
            desc?: string;
            coordinates?: { lat: number; lon: number };
            sym?: string;
            link?: string;
            image?: string;
        }
    ) {
        this.update((state) => {
            const location = state.locations[locationId];
            if (!location) {
                return state;
            }
            if (updates.name !== undefined) {
                location.waypoint.name = updates.name.trim() || getLocationName(location);
            }
            if (updates.desc !== undefined) {
                const desc = updates.desc.trim();
                location.waypoint.desc = desc || undefined;
                location.waypoint.cmt = desc || undefined;
            }
            if (updates.coordinates !== undefined) {
                location.waypoint.attributes = {
                    lat: updates.coordinates.lat,
                    lon: updates.coordinates.lon,
                };
            }
            if (updates.sym !== undefined) {
                location.waypoint.sym = updates.sym.trim() || undefined;
            }
            if (updates.link !== undefined) {
                const href = updates.link.trim();
                location.waypoint.link = href ? { attributes: { href } } : undefined;
            }
            if (updates.image !== undefined) {
                location.image = updates.image.trim() || undefined;
            }
            return state;
        });
    }

    deleteLocation(locationId: string) {
        this.update((state) => {
            removeRefEverywhere(state, locationRef(locationId));
            delete state.locations[locationId];
            return state;
        });
    }

    duplicateLocation(locationId: string) {
        this.update((state) => {
            const location = state.locations[locationId];
            if (!location) return state;
            const ref = locationRef(locationId);
            const parentFolderId = getParentFolderId(state, ref) ?? null;
            const siblings =
                parentFolderId === null
                    ? state.rootIds
                    : (state.folderChildren[parentFolderId] ?? []);
            const index = siblings.indexOf(ref);
            const newId = crypto.randomUUID();
            state.locations[newId] = { ...location, id: newId };
            insertRef(
                state,
                parentFolderId,
                locationRef(newId),
                index === -1 ? undefined : index + 1
            );
            return state;
        });
    }

    pasteLibraryLocations(refs: LibraryRef[], afterRef: LibraryRef, cut: boolean) {
        this.update((state) => {
            const parentFolderId = getParentFolderId(state, afterRef) ?? null;
            const siblings =
                parentFolderId === null
                    ? state.rootIds
                    : (state.folderChildren[parentFolderId] ?? []);
            let insertIndex = siblings.indexOf(afterRef);
            insertIndex = insertIndex === -1 ? siblings.length : insertIndex + 1;

            let offset = 0;
            for (const ref of refs) {
                if (isLocationRef(ref)) {
                    const locationId = getLocationIdFromRef(ref);
                    const location = state.locations[locationId];
                    if (!location) continue;
                    const newId = crypto.randomUUID();
                    state.locations[newId] = { ...location, id: newId, linkedFileIds: [] };
                    insertRef(state, parentFolderId, locationRef(newId), insertIndex + offset);
                    offset++;
                }
            }

            if (cut) {
                for (const ref of refs) {
                    if (isLocationRef(ref)) {
                        const locationId = getLocationIdFromRef(ref);
                        delete state.locations[locationId];
                        removeRefEverywhere(state, ref);
                    }
                }
            }

            return state;
        });
    }

    toggleLocationFileLink(locationId: string, fileId: string) {
        this.update((state) => {
            const location = state.locations[locationId];
            if (!location) {
                return state;
            }

            if (location.linkedFileIds.includes(fileId)) {
                location.linkedFileIds = location.linkedFileIds.filter(
                    (linkedFileId) => linkedFileId !== fileId
                );
            } else {
                location.linkedFileIds = [...location.linkedFileIds, fileId];
            }

            return state;
        });
    }

    setLocationFileLinks(locationId: string, fileIds: string[], linked: boolean) {
        this.update((state) => {
            const location = state.locations[locationId];
            if (!location) {
                return state;
            }

            const uniqueFileIds = Array.from(new Set(fileIds));
            if (linked) {
                location.linkedFileIds = Array.from(
                    new Set([...location.linkedFileIds, ...uniqueFileIds])
                );
            } else {
                location.linkedFileIds = location.linkedFileIds.filter(
                    (linkedFileId) => !uniqueFileIds.includes(linkedFileId)
                );
            }

            return state;
        });
    }

    linkLocationsToFile(locationIds: string[], fileId: string) {
        this.update((state) => {
            locationIds.forEach((locationId) => {
                const location = state.locations[locationId];
                if (!location || location.linkedFileIds.includes(fileId)) {
                    return;
                }

                location.linkedFileIds = [...location.linkedFileIds, fileId];
            });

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
        const descendantFolderIds = descendants
            .filter((refId): refId is `folder:${string}` => isFolderRef(refId))
            .map((refId) => getFolderIdFromRef(refId));
        const fileIds = descendants
            .filter((refId): refId is `file:${string}` => isFileRef(refId))
            .map((refId) => getFileIdFromRef(refId));
        const pathIds = descendants
            .filter((refId): refId is `path:${string}` => isPathRef(refId))
            .map((refId) => getPathIdFromRef(refId));
        const locationIds = descendants
            .filter((refId): refId is `location:${string}` => isLocationRef(refId))
            .map((refId) => getLocationIdFromRef(refId));

        if (fileIds.length > 0) {
            fileActionManager.applyToFiles(fileIds, (file) => file.setHidden(hidden));
        }

        this.update((current) => {
            if (current.folders[folderId]) {
                current.folders[folderId].hidden = hidden;
            }
            descendantFolderIds.forEach((id) => {
                if (current.folders[id]) {
                    current.folders[id].hidden = hidden;
                }
            });
            pathIds.forEach((pathId) => {
                if (current.savedPaths[pathId]) {
                    current.savedPaths[pathId].hidden = hidden;
                }
            });
            locationIds.forEach((locationId) => {
                if (current.locations[locationId]) {
                    current.locations[locationId].hidden = hidden;
                }
            });
            return current;
        });
    }

    createLocationFromWaypoint(item: ListWaypointItem, parentFolderId: string | null = null) {
        const file = fileStateCollection.getFile(item.getFileId());
        const waypoint = file?.wpt[item.getWaypointIndex()];
        if (!waypoint) {
            return;
        }
        const shouldDeleteFile = file.getNumberOfTrackPoints() === 0 && file.wpt.length === 1;

        const locationId = this.createLocation(createLocationWaypoint(waypoint), parentFolderId, [
            item.getFileId(),
        ]);
        if (!locationId) {
            return;
        }

        if (shouldDeleteFile) {
            fileActionManager.applyGlobal((draft) => {
                draft.delete(item.getFileId());
            });
        } else {
            fileActionManager.applyToFile(item.getFileId(), (currentFile) => {
                currentFile.replaceWaypoints(item.getWaypointIndex(), item.getWaypointIndex(), []);
            });
        }

        return locationId;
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
            const inheritHidden = parentFolderId !== null && isFolderHidden(state, parentFolderId);
            state.savedPaths[pathId] = {
                id: pathId,
                name: getPathName(item, mode),
                mode,
                hidden: inheritHidden,
                geometry,
            };
            insertRef(state, parentFolderId, pathRef(pathId));
            return state;
        });
    }

    extractLocationsFromFile(fileId: string) {
        if (this.extractingFileIds.has(fileId)) {
            return;
        }

        const file = fileStateCollection.getFile(fileId);
        if (!file || file.wpt.length === 0) {
            return;
        }

        this.extractingFileIds.add(fileId);

        const parentFolderId = getParentFolderId(
            normalizeLibraryState(get(settings.libraryData)),
            fileRef(fileId)
        );
        const waypoints = file.wpt.map((waypoint) => waypoint.clone());
        const shouldDeleteFile = file.getNumberOfTrackPoints() === 0;

        this.update((state) => {
            const existingLocations = Object.values(state.locations);
            waypoints.forEach((waypoint) => {
                const existingLocation = existingLocations.find((location) =>
                    locationEqualsWaypoint(location, waypoint)
                );
                if (existingLocation) {
                    if (!existingLocation.linkedFileIds.includes(fileId)) {
                        existingLocation.linkedFileIds = [
                            ...existingLocation.linkedFileIds,
                            fileId,
                        ];
                    }

                    const existingLocationRef = locationRef(existingLocation.id);
                    const existingParentFolderId = getParentFolderId(state, existingLocationRef);
                    if (existingParentFolderId !== parentFolderId) {
                        removeRefEverywhere(state, existingLocationRef);
                        insertRef(state, parentFolderId ?? null, existingLocationRef);
                    }
                    return;
                }

                const locationId = crypto.randomUUID();
                const inheritHidden =
                    parentFolderId != null && isFolderHidden(state, parentFolderId);
                state.locations[locationId] = {
                    id: locationId,
                    hidden: inheritHidden,
                    waypoint: createLocationWaypoint(waypoint),
                    linkedFileIds: [fileId],
                };
                insertRef(state, parentFolderId ?? null, locationRef(locationId));
                existingLocations.push(state.locations[locationId]);
            });
            return state;
        });

        if (shouldDeleteFile) {
            fileActionManager.applyGlobal((draft) => {
                draft.delete(fileId);
            });
        } else {
            fileActionManager.applyToFile(fileId, (currentFile) => {
                currentFile.replaceWaypoints(0, currentFile.wpt.length - 1, []);
            });
        }

        this.extractingFileIds.delete(fileId);
    }

    findSavedPathByOsmId(osmId: string): SavedPathEntry | undefined {
        const state = normalizeLibraryState(get(settings.libraryData));
        return Object.values(state.savedPaths).find((path) => path.osmId === osmId);
    }

    setOsmTrailMarking(
        osmId: string,
        name: string,
        mode: SavedPathMode,
        highway: string | undefined,
        surface: string | undefined,
        geometry: SavedPathGeometry,
        parentFolderId: string | null = null
    ) {
        const existing = this.findSavedPathByOsmId(osmId);
        if (existing) {
            this.update((state) => {
                const entry = state.savedPaths[existing.id];
                if (entry) {
                    Object.assign(entry, { mode, name, highway, surface, geometry });
                }
                return state;
            });
            return existing.id;
        }

        const pathId = crypto.randomUUID();
        this.update((state) => {
            state.savedPaths[pathId] = {
                id: pathId,
                name,
                mode,
                hidden: false,
                geometry,
                osmId,
                highway,
                surface,
            };
            insertRef(state, parentFolderId, pathRef(pathId));
            return state;
        });
        return pathId;
    }

    removeOsmTrailMarking(osmId: string) {
        const existing = this.findSavedPathByOsmId(osmId);
        if (existing) {
            this.deleteSavedPath(existing.id);
        }
    }
}

export const library = new LibraryStore();
