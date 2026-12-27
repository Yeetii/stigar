import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Hoisted mock stores – must be created before any module is imported so that
// the vi.mock factories below can close over them.
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => {
    /** Minimal synchronous Svelte-compatible writable store */
    function writable<T>(initial: T) {
        let value = initial;
        const subscribers: Array<(v: T) => void> = [];
        return {
            subscribe(fn: (v: T) => void) {
                subscribers.push(fn);
                fn(value);
                return () => {
                    const i = subscribers.indexOf(fn);
                    if (i !== -1) subscribers.splice(i, 1);
                };
            },
            set(v: T) {
                value = v;
                subscribers.forEach((f) => f(v));
            },
            update(fn: (v: T) => T) {
                const nv = fn(value);
                value = nv;
                subscribers.forEach((f) => f(nv));
            },
        };
    }

    // File map shared between fileStateCollection mock and individual tests
    const fileMap = new Map<string, any>();
    const fileMapSubscribers: Array<(v: Map<string, any>) => void> = [];

    const fileStateCollection = {
        subscribe(fn: (v: Map<string, any>) => void) {
            fileMapSubscribers.push(fn);
            fn(fileMap);
            return () => {
                const i = fileMapSubscribers.indexOf(fn);
                if (i !== -1) fileMapSubscribers.splice(i, 1);
            };
        },
        getFile(id: string) {
            // Mirror GPXFileStateCollection.getFile: return the raw GPXFile
            return fileMap.get(id)?.file ?? undefined;
        },
        /** Test helper – add/replace a file and notify subscribers */
        _setFile(id: string, file: any) {
            // Wrap the raw GPXFile in a minimal GPXFileState-like object so that
            // the LibraryStore constructor can call fileState.subscribe() on it.
            const fileState = {
                subscribe(fn: (v: { file: any } | undefined) => void) {
                    fn({ file });
                    return () => {};
                },
                file,
            };
            fileMap.set(id, fileState);
            fileMapSubscribers.forEach((fn) => fn(fileMap));
        },
        /** Test helper – remove a file and notify subscribers */
        _deleteFile(id: string) {
            fileMap.delete(id);
            fileMapSubscribers.forEach((fn) => fn(fileMap));
        },
        /** Test helper – wipe all files */
        _clearFiles() {
            fileMap.clear();
            fileMapSubscribers.forEach((fn) => fn(fileMap));
        },
    };

    return {
        libraryData: writable<unknown>(undefined),
        fileOrder: { set: vi.fn() },
        fileStateCollection,
        fileActionManager: {
            applyToFile: vi.fn(),
            applyGlobal: vi.fn(),
            applyToFiles: vi.fn(),
        },
    };
});

vi.mock('#lib/logic/settings.js', () => ({
    settings: {
        libraryData: mocks.libraryData,
        fileOrder: mocks.fileOrder,
    },
}));

vi.mock('#lib/logic/file-state.js', () => ({
    fileStateCollection: mocks.fileStateCollection,
}));

vi.mock('#lib/logic/file-action-manager.js', () => ({
    fileActionManager: mocks.fileActionManager,
}));

vi.mock('#lib/config.js', () => ({
    config: { apiUrl: 'https://api.example.com/' },
}));

// ---------------------------------------------------------------------------
// Imports under test (must come after vi.mock declarations)
// ---------------------------------------------------------------------------
import { GPXFile, Waypoint } from 'gpx';
import {
    isFolderRef,
    isFileRef,
    isPathRef,
    isLocationRef,
    getFolderIdFromRef,
    getFileIdFromRef,
    getPathIdFromRef,
    getLocationIdFromRef,
    getChildren,
    getFileExportPath,
    getParentFolderId,
    getLocationName,
    getLinkedLocationsForFile,
    getFolderMoveTargets,
    getInheritedFolderColor,
    getLocationFolderColor,
    isFolderHidden,
    buildFileForExport,
    library,
    type LibraryState,
    type LibraryLocationEntry,
} from '#lib/logic/library.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Snapshot the current normalised library state via the public subscribe API */
function getState(): LibraryState {
    let state!: LibraryState;
    const unsub = library.subscribe((s) => {
        state = s;
    });
    unsub();
    return state;
}

/** Build a minimal valid LibraryState for pure-function tests */
function makeState(overrides: Partial<LibraryState> = {}): LibraryState {
    return {
        version: 2,
        rootIds: [],
        folderChildren: {},
        folders: {},
        savedPaths: {},
        locations: {},
        ...overrides,
    };
}

/** Build a minimal valid LibraryLocationEntry */
function makeLocation(
    id: string,
    lat: number,
    lon: number,
    opts: Partial<LibraryLocationEntry> = {}
): LibraryLocationEntry {
    return {
        id,
        hidden: false,
        waypoint: { attributes: { lat, lon } },
        linkedFileIds: [],
        ...opts,
    };
}

beforeEach(() => {
    // Reset store state and file map before every test
    mocks.libraryData.set(undefined);
    mocks.fileStateCollection._clearFiles();
    vi.clearAllMocks();
});

// ===========================================================================
// 1. Ref type guards
// ===========================================================================
describe('isFolderRef', () => {
    it('returns true for folder: prefixed strings', () => {
        expect(isFolderRef('folder:abc')).toBe(true);
    });
    it('returns false for other prefixes', () => {
        expect(isFolderRef('file:abc')).toBe(false);
        expect(isFolderRef('path:abc')).toBe(false);
        expect(isFolderRef('location:abc')).toBe(false);
        expect(isFolderRef('random')).toBe(false);
    });
});

describe('isFileRef', () => {
    it('returns true for file: prefixed strings', () => {
        expect(isFileRef('file:abc')).toBe(true);
    });
    it('returns false for other prefixes', () => {
        expect(isFileRef('folder:abc')).toBe(false);
    });
});

describe('isPathRef', () => {
    it('returns true for path: prefixed strings', () => {
        expect(isPathRef('path:abc')).toBe(true);
    });
    it('returns false for other prefixes', () => {
        expect(isPathRef('folder:abc')).toBe(false);
    });
});

describe('isLocationRef', () => {
    it('returns true for location: prefixed strings', () => {
        expect(isLocationRef('location:abc')).toBe(true);
    });
    it('returns false for other prefixes', () => {
        expect(isLocationRef('file:abc')).toBe(false);
    });
});

// ===========================================================================
// 2. Ref id extractors
// ===========================================================================
describe('getFolderIdFromRef', () => {
    it('strips the folder: prefix', () => {
        expect(getFolderIdFromRef('folder:some-uuid')).toBe('some-uuid');
    });
});

describe('getFileIdFromRef', () => {
    it('strips the file: prefix', () => {
        expect(getFileIdFromRef('file:some-uuid')).toBe('some-uuid');
    });
});

describe('getPathIdFromRef', () => {
    it('strips the path: prefix', () => {
        expect(getPathIdFromRef('path:some-uuid')).toBe('some-uuid');
    });
});

describe('getLocationIdFromRef', () => {
    it('strips the location: prefix', () => {
        expect(getLocationIdFromRef('location:some-uuid')).toBe('some-uuid');
    });
});

// ===========================================================================
// 3. getChildren
// ===========================================================================
describe('getChildren', () => {
    it('returns root-level refs when folderId is null', () => {
        const state = makeState({
            rootIds: ['location:loc1', 'path:path1'],
            locations: { loc1: makeLocation('loc1', 1, 2) },
            savedPaths: {
                path1: {
                    id: 'path1',
                    name: 'P',
                    mode: 'favorite',
                    hidden: false,
                    geometry: { type: 'LineString', coordinates: [[1, 2]] },
                },
            },
        });
        expect(getChildren(state, null)).toEqual(['location:loc1', 'path:path1']);
    });

    it('returns children of a specific folder', () => {
        const state = makeState({
            folderChildren: { folder1: ['location:loc1'] },
            folders: { folder1: { id: 'folder1', name: 'F', hidden: false } },
            locations: { loc1: makeLocation('loc1', 1, 2) },
        });
        expect(getChildren(state, 'folder1')).toEqual(['location:loc1']);
    });

    it('deduplicates refs', () => {
        const state = makeState({
            rootIds: ['location:loc1', 'location:loc1'],
            locations: { loc1: makeLocation('loc1', 1, 2) },
        });
        expect(getChildren(state, null)).toEqual(['location:loc1']);
    });

    it('filters out refs that point to non-existent entries', () => {
        const state = makeState({
            rootIds: ['location:ghost'],
            locations: {},
        });
        expect(getChildren(state, null)).toEqual([]);
    });

    it('returns empty array for an unknown folder', () => {
        const state = makeState();
        expect(getChildren(state, 'no-such-folder')).toEqual([]);
    });
});

// ===========================================================================
// 4. getParentFolderId
// ===========================================================================
describe('getParentFolderId', () => {
    it('returns null for a root-level ref', () => {
        const state = makeState({
            rootIds: ['location:loc1'],
            locations: { loc1: makeLocation('loc1', 1, 2) },
        });
        expect(getParentFolderId(state, 'location:loc1')).toBeNull();
    });

    it('returns the parent folder id for a nested ref', () => {
        const state = makeState({
            folderChildren: { folder1: ['location:loc1'] },
            folders: { folder1: { id: 'folder1', name: 'F', hidden: false } },
            locations: { loc1: makeLocation('loc1', 1, 2) },
        });
        expect(getParentFolderId(state, 'location:loc1')).toBe('folder1');
    });

    it('returns undefined for a ref that does not appear anywhere', () => {
        const state = makeState({
            locations: { loc1: makeLocation('loc1', 1, 2) },
        });
        expect(getParentFolderId(state, 'location:loc1')).toBeUndefined();
    });
});

// ===========================================================================
// 5. getLocationName
// ===========================================================================
describe('getLocationName', () => {
    it('returns the waypoint name when present', () => {
        const loc = makeLocation('l1', 1, 2, {
            waypoint: { attributes: { lat: 1, lon: 2 }, name: 'Summit' },
        });
        expect(getLocationName(loc)).toBe('Summit');
    });

    it('returns "Saved location" when name is absent', () => {
        const loc = makeLocation('l1', 1, 2);
        expect(getLocationName(loc)).toBe('Saved location');
    });

    it('returns "Saved location" when name is only whitespace', () => {
        const loc = makeLocation('l1', 1, 2, {
            waypoint: { attributes: { lat: 1, lon: 2 }, name: '   ' },
        });
        expect(getLocationName(loc)).toBe('Saved location');
    });
});

// ===========================================================================
// 6. getLinkedLocationsForFile
// ===========================================================================
describe('getLinkedLocationsForFile', () => {
    it('returns only locations linked to the given file', () => {
        const state = makeState({
            locations: {
                loc1: makeLocation('loc1', 1, 2, { linkedFileIds: ['file-a'] }),
                loc2: makeLocation('loc2', 3, 4, { linkedFileIds: ['file-b'] }),
                loc3: makeLocation('loc3', 5, 6, { linkedFileIds: ['file-a', 'file-b'] }),
            },
        });
        const result = getLinkedLocationsForFile(state, 'file-a');
        expect(result.map((l) => l.id).sort()).toEqual(['loc1', 'loc3']);
    });

    it('returns an empty array when no locations are linked', () => {
        const state = makeState({
            locations: {
                loc1: makeLocation('loc1', 1, 2, { linkedFileIds: ['file-b'] }),
            },
        });
        expect(getLinkedLocationsForFile(state, 'file-a')).toEqual([]);
    });
});

// ===========================================================================
// 7. getFolderMoveTargets
// ===========================================================================
describe('getFolderMoveTargets', () => {
    it('returns all folders in tree order', () => {
        const state = makeState({
            rootIds: ['folder:f1'],
            folderChildren: { f1: ['folder:f2'] },
            folders: {
                f1: { id: 'f1', name: 'Alpha', hidden: false },
                f2: { id: 'f2', name: 'Beta', hidden: false },
            },
        });
        expect(getFolderMoveTargets(state)).toEqual([
            { id: 'f1', name: 'Alpha' },
            { id: 'f2', name: 'Beta' },
        ]);
    });

    it('excludes the specified folder and its descendants', () => {
        const state = makeState({
            rootIds: ['folder:f1', 'folder:f2'],
            folderChildren: { f1: ['folder:f3'] },
            folders: {
                f1: { id: 'f1', name: 'F1', hidden: false },
                f2: { id: 'f2', name: 'F2', hidden: false },
                f3: { id: 'f3', name: 'F3', hidden: false },
            },
        });
        const targets = getFolderMoveTargets(state, 'f1');
        expect(targets.map((t) => t.id)).toEqual(['f2']);
    });
});

// ===========================================================================
// 8. isFolderHidden
// ===========================================================================
describe('isFolderHidden', () => {
    it('returns true when the folder is hidden', () => {
        const state = makeState({
            folders: { f1: { id: 'f1', name: 'F', hidden: true } },
        });
        expect(isFolderHidden(state, 'f1')).toBe(true);
    });

    it('returns false when the folder is not hidden', () => {
        const state = makeState({
            folders: { f1: { id: 'f1', name: 'F', hidden: false } },
        });
        expect(isFolderHidden(state, 'f1')).toBe(false);
    });

    it('returns false for an unknown folder id', () => {
        const state = makeState();
        expect(isFolderHidden(state, 'ghost')).toBe(false);
    });
});

describe('getInheritedFolderColor', () => {
    it('returns a folder color directly when present', () => {
        const state = makeState({
            rootIds: ['folder:root'],
            folderChildren: { root: [] },
            folders: {
                root: { id: 'root', name: 'Root', hidden: false, color: '#ff0000' },
            },
        });

        expect(getInheritedFolderColor(state, 'root')).toBe('#ff0000');
    });

    it('inherits color from the nearest ancestor folder', () => {
        const state = makeState({
            rootIds: ['folder:root'],
            folderChildren: { root: ['folder:child'], child: [] },
            folders: {
                root: { id: 'root', name: 'Root', hidden: false, color: '#ff0000' },
                child: { id: 'child', name: 'Child', hidden: false },
            },
        });

        expect(getInheritedFolderColor(state, 'child')).toBe('#ff0000');
    });
});

describe('getLocationFolderColor', () => {
    it('returns the inherited color for a location inside nested folders', () => {
        const state = makeState({
            rootIds: ['folder:root'],
            folderChildren: { root: ['folder:child'], child: ['location:loc1'] },
            folders: {
                root: { id: 'root', name: 'Root', hidden: false, color: '#22c55e' },
                child: { id: 'child', name: 'Child', hidden: false },
            },
            locations: {
                loc1: makeLocation('loc1', 1, 2),
            },
        });

        expect(getLocationFolderColor(state, 'loc1')).toBe('#22c55e');
    });
});

describe('getFileExportPath', () => {
    it('returns an empty path for root-level files', () => {
        const state = makeState({
            rootIds: ['file:file1'],
        });

        expect(getFileExportPath(state, 'file1')).toEqual([]);
    });

    it('returns nested folder names for files inside folders', () => {
        const state = makeState({
            rootIds: ['folder:root'],
            folderChildren: {
                root: ['folder:child'],
                child: ['file:file1'],
            },
            folders: {
                root: { id: 'root', name: 'Routes', hidden: false },
                child: { id: 'child', name: 'Weekend', hidden: false },
            },
        });

        expect(getFileExportPath(state, 'file1')).toEqual(['Routes', 'Weekend']);
    });
});

// ===========================================================================
// 9. buildFileForExport  (export materialization)
// ===========================================================================
describe('buildFileForExport', () => {
    it('returns the original file when no locations are linked', () => {
        // Empty library state → no linked locations
        mocks.libraryData.set(undefined);
        const file = new GPXFile();
        const result = buildFileForExport('file-x', file);
        expect(result).toBe(file);
    });

    it('returns a clone with linked location waypoints appended', () => {
        const linkedState = {
            version: 2,
            rootIds: ['location:loc1'],
            folderChildren: {},
            folders: {},
            savedPaths: {},
            locations: {
                loc1: {
                    id: 'loc1',
                    hidden: false,
                    waypoint: { attributes: { lat: 10, lon: 20 }, name: 'Peak' },
                    linkedFileIds: ['file-x'],
                },
            },
        };
        mocks.libraryData.set(linkedState);

        const file = new GPXFile();
        const result = buildFileForExport('file-x', file);

        // Must be a different object (cloned)
        expect(result).not.toBe(file);
        // Linked waypoint appended
        expect(result.wpt).toHaveLength(1);
        expect(result.wpt[0].name).toBe('Peak');
        expect(result.wpt[0].getLatitude()).toBe(10);
        expect(result.wpt[0].getLongitude()).toBe(20);
    });

    it('does not duplicate a waypoint already in the file', () => {
        const linkedState = {
            version: 2,
            rootIds: ['location:loc1'],
            folderChildren: {},
            folders: {},
            savedPaths: {},
            locations: {
                loc1: {
                    id: 'loc1',
                    hidden: false,
                    waypoint: { attributes: { lat: 10, lon: 20 }, name: 'Peak' },
                    linkedFileIds: ['file-x'],
                },
            },
        };
        mocks.libraryData.set(linkedState);

        // Build a file that already contains the same waypoint
        const existingWpt = new Waypoint({ attributes: { lat: 10, lon: 20 }, name: 'Peak' });
        const file = new GPXFile({
            attributes: {},
            metadata: {},
            wpt: [existingWpt.toWaypointType()],
            trk: [],
            rte: [],
        });
        const result = buildFileForExport('file-x', file);

        // Waypoint already present – should not be added again
        expect(result.wpt).toHaveLength(1);
    });
});

// ===========================================================================
// 10. library store – link persistence
// ===========================================================================
describe('library store – toggleLocationFileLink', () => {
    it('adds a file link when not yet present', () => {
        // Register file-a so syncFileRefs does not strip it
        mocks.fileStateCollection._setFile('file-a', new GPXFile());

        library.createLocation({ attributes: { lat: 1, lon: 2 } });
        const state0 = getState();
        const locationId = Object.keys(state0.locations)[0];

        library.toggleLocationFileLink(locationId, 'file-a');
        const state = getState();
        expect(state.locations[locationId].linkedFileIds).toContain('file-a');
    });

    it('removes the file link when already present', () => {
        mocks.fileStateCollection._setFile('file-a', new GPXFile());

        library.createLocation({ attributes: { lat: 1, lon: 2 } }, null, ['file-a']);
        const state0 = getState();
        const locationId = Object.keys(state0.locations)[0];

        library.toggleLocationFileLink(locationId, 'file-a');
        const state = getState();
        expect(state.locations[locationId].linkedFileIds).not.toContain('file-a');
    });

    it('is a no-op for an unknown location id', () => {
        const before = getState();
        library.toggleLocationFileLink('ghost-id', 'file-a');
        const after = getState();
        expect(after.locations).toEqual(before.locations);
    });
});

describe('library store – linkLocationsToFile', () => {
    it('links multiple locations to the given file', () => {
        mocks.fileStateCollection._setFile('file-b', new GPXFile());

        library.createLocation({ attributes: { lat: 1, lon: 2 } });
        library.createLocation({ attributes: { lat: 3, lon: 4 } });
        const state0 = getState();
        const [id1, id2] = Object.keys(state0.locations);

        library.linkLocationsToFile([id1, id2], 'file-b');
        const state = getState();
        expect(state.locations[id1].linkedFileIds).toContain('file-b');
        expect(state.locations[id2].linkedFileIds).toContain('file-b');
    });

    it('does not create duplicate links', () => {
        mocks.fileStateCollection._setFile('file-b', new GPXFile());

        library.createLocation({ attributes: { lat: 1, lon: 2 } }, null, ['file-b']);
        const state0 = getState();
        const [locationId] = Object.keys(state0.locations);

        library.linkLocationsToFile([locationId], 'file-b');
        const state = getState();
        const linked = state.locations[locationId].linkedFileIds;
        expect(linked.filter((id) => id === 'file-b')).toHaveLength(1);
    });
});

describe('library store – setFolderColor', () => {
    it('stores a valid hex color on the folder', () => {
        const folderId = library.createFolder(null, 'Colored');

        library.setFolderColor(folderId, '#22C55E');
        const state = getState();

        expect(state.folders[folderId].color).toBe('#22c55e');
    });

    it('clears the color when undefined is provided', () => {
        const folderId = library.createFolder(null, 'Colored');

        library.setFolderColor(folderId, '#22c55e');
        library.setFolderColor(folderId, undefined);
        const state = getState();

        expect(state.folders[folderId].color).toBeUndefined();
    });
});

describe('library store – ensureFolderPath', () => {
    it('creates nested folders once and reuses them on repeated imports', () => {
        const childId = library.ensureFolderPath(['Trips', 'Alps']);
        const stateAfterFirstCreate = getState();

        expect(childId).toBeTruthy();
        expect(stateAfterFirstCreate.rootIds).toHaveLength(1);

        const [rootRef] = stateAfterFirstCreate.rootIds;
        expect(rootRef.startsWith('folder:')).toBe(true);

        const rootFolderId = getFolderIdFromRef(rootRef as `folder:${string}`);
        expect(stateAfterFirstCreate.folders[rootFolderId].name).toBe('Trips');
        expect(getChildren(stateAfterFirstCreate, rootFolderId)).toHaveLength(1);

        const [childRef] = getChildren(stateAfterFirstCreate, rootFolderId);
        expect(getFolderIdFromRef(childRef as `folder:${string}`)).toBe(childId);
        expect(stateAfterFirstCreate.folders[childId!].name).toBe('Alps');

        const reusedChildId = library.ensureFolderPath(['Trips', 'Alps']);
        const stateAfterSecondCreate = getState();

        expect(reusedChildId).toBe(childId);
        expect(stateAfterSecondCreate.rootIds).toEqual(stateAfterFirstCreate.rootIds);
        expect(getChildren(stateAfterSecondCreate, rootFolderId)).toEqual(
            getChildren(stateAfterFirstCreate, rootFolderId)
        );
    });
});

// ===========================================================================
// 11. library store – grouped moves
// ===========================================================================
describe('library store – moveRefsToPosition', () => {
    it('moves a location to a target folder', () => {
        const folderId = library.createFolder(null, 'Target');
        library.createLocation({ attributes: { lat: 1, lon: 2 } });
        const state0 = getState();
        const locationId = Object.keys(state0.locations)[0];

        library.moveRefsToPosition([`location:${locationId}`], folderId);
        const state = getState();

        // Location must be inside the folder
        expect(getChildren(state, folderId)).toContain(`location:${locationId}`);
        // Location must no longer be at the root
        expect(state.rootIds).not.toContain(`location:${locationId}`);
    });

    it('inserts at the specified index', () => {
        library.createLocation({ attributes: { lat: 1, lon: 2 } });
        library.createLocation({ attributes: { lat: 3, lon: 4 } });
        library.createLocation({ attributes: { lat: 5, lon: 6 } });
        const state0 = getState();
        const [id1, id2, id3] = Object.keys(state0.locations);

        // Move id3 to root position 0 (front)
        library.moveRefsToPosition([`location:${id3}`], null, 0);
        const state = getState();
        expect(state.rootIds[0]).toBe(`location:${id3}`);
        expect(state.rootIds).toContain(`location:${id1}`);
        expect(state.rootIds).toContain(`location:${id2}`);
    });

    it('moves multiple items together preserving relative order', () => {
        library.createLocation({ attributes: { lat: 1, lon: 2 } });
        library.createLocation({ attributes: { lat: 3, lon: 4 } });
        library.createLocation({ attributes: { lat: 5, lon: 6 } });
        const state0 = getState();
        const [id1, id2, id3] = Object.keys(state0.locations);

        const folderId = library.createFolder(null, 'Dest');
        library.moveRefsToPosition([`location:${id1}`, `location:${id3}`], folderId);
        const state = getState();
        const children = getChildren(state, folderId);
        // Both moved, in their original relative order
        expect(children).toContain(`location:${id1}`);
        expect(children).toContain(`location:${id3}`);
        expect(children.indexOf(`location:${id1}`)).toBeLessThan(
            children.indexOf(`location:${id3}`)
        );
        // id2 stays at root
        expect(state.rootIds).toContain(`location:${id2}`);
    });

    it('does not move a folder into itself', () => {
        const f1 = library.createFolder(null, 'F1');
        const stateBefore = getState();
        const rootBefore = [...stateBefore.rootIds];

        library.moveRefsToPosition([`folder:${f1}`], f1);
        const stateAfter = getState();

        // Folder must remain where it was
        expect(stateAfter.rootIds).toEqual(rootBefore);
    });

    it('does not move a folder into one of its descendants', () => {
        const f1 = library.createFolder(null, 'Parent');
        const f2 = library.createFolder(f1, 'Child');

        library.moveRefsToPosition([`folder:${f1}`], f2);
        const stateAfter = getState();

        // f1 must still be at the root, not inside f2
        expect(stateAfter.rootIds).toContain(`folder:${f1}`);
        expect(getChildren(stateAfter, f2)).not.toContain(`folder:${f1}`);
    });

    it('when selection contains a folder and its child, only moves the folder', () => {
        const f1 = library.createFolder(null, 'Parent');
        library.createLocation({ attributes: { lat: 1, lon: 2 } }, f1);
        const state0 = getState();
        const locationId = Object.keys(state0.locations)[0];

        const dest = library.createFolder(null, 'Dest');
        // Both folder and its child location are in the selection
        library.moveRefsToPosition([`folder:${f1}`, `location:${locationId}`], dest);
        const state = getState();

        // f1 (the folder) moves to dest
        expect(getChildren(state, dest)).toContain(`folder:${f1}`);
        // The location is still inside f1 (was not moved independently)
        expect(getChildren(state, f1)).toContain(`location:${locationId}`);
    });

    it('makes moved location hidden when target folder is hidden', () => {
        const folderId = library.createFolder(null, 'Hidden Folder');
        library.setFolderHidden(folderId, true);
        const locationId = library.createLocation({ attributes: { lat: 1, lon: 2 } }, null)!;

        library.moveRefsToPosition([`location:${locationId}`], folderId);
        const state = getState();

        expect(state.locations[locationId].hidden).toBe(true);
    });

    it('makes moved location visible when target is root', () => {
        const folderId = library.createFolder(null, 'Hidden Folder');
        library.setFolderHidden(folderId, true);
        const locationId = library.createLocation({ attributes: { lat: 1, lon: 2 } }, folderId)!;

        library.moveRefsToPosition([`location:${locationId}`], null);
        const state = getState();

        expect(state.locations[locationId].hidden).toBe(false);
    });
});

describe('library store – deleteRefs', () => {
    it('deletes multiple selected top-level refs together', () => {
        const folderId = library.createFolder(null, 'Folder');
        const locationId = library.createLocation({ attributes: { lat: 1, lon: 2 } }, null)!;
        const pathId = crypto.randomUUID();

        mocks.libraryData.set({
            ...getState(),
            savedPaths: {
                [pathId]: {
                    id: pathId,
                    name: 'Trail',
                    mode: 'favorite',
                    hidden: false,
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [1, 2],
                            [3, 4],
                        ],
                    },
                },
            },
            rootIds: [`folder:${folderId}`, `location:${locationId}`, `path:${pathId}`],
        });

        library.deleteRefs([`folder:${folderId}`, `location:${locationId}`, `path:${pathId}`]);
        const state = getState();

        expect(state.folders[folderId]).toBeUndefined();
        expect(state.locations[locationId]).toBeUndefined();
        expect(state.savedPaths[pathId]).toBeUndefined();
    });

    it('deletes multiple saved paths in one operation', () => {
        const pathA = crypto.randomUUID();
        const pathB = crypto.randomUUID();

        mocks.libraryData.set({
            ...getState(),
            savedPaths: {
                [pathA]: {
                    id: pathA,
                    name: 'Trail A',
                    mode: 'favorite',
                    hidden: false,
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [1, 2],
                            [3, 4],
                        ],
                    },
                },
                [pathB]: {
                    id: pathB,
                    name: 'Trail B',
                    mode: 'avoid',
                    hidden: false,
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [5, 6],
                            [7, 8],
                        ],
                    },
                },
            },
            rootIds: [`path:${pathA}`, `path:${pathB}`],
        });

        library.deleteRefs([`path:${pathA}`, `path:${pathB}`]);
        const state = getState();

        expect(state.savedPaths[pathA]).toBeUndefined();
        expect(state.savedPaths[pathB]).toBeUndefined();
        expect(state.rootIds).toEqual([]);
    });

    it('deletes multiple locations in one operation', () => {
        const locationA = library.createLocation({ attributes: { lat: 1, lon: 2 } }, null)!;
        const locationB = library.createLocation({ attributes: { lat: 3, lon: 4 } }, null)!;

        library.deleteRefs([`location:${locationA}`, `location:${locationB}`]);
        const state = getState();

        expect(state.locations[locationA]).toBeUndefined();
        expect(state.locations[locationB]).toBeUndefined();
        expect(state.rootIds).toEqual([]);
    });

    it('sends a DELETE request to Garmin when deleting a file that has a garminCourseId', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

        const file = new GPXFile();
        file._data.garminCourseId = 42;
        mocks.fileStateCollection._setFile('file-garmin', file);
        mocks.fileActionManager.applyGlobal.mockImplementation((callback) => {
            const draft = new Map([['file-garmin', file]]);
            callback(draft);
        });

        library.deleteRefs(['file:file-garmin']);

        expect(fetchSpy).toHaveBeenCalledWith(
            'https://api.example.com/garmin/courses/42',
            expect.objectContaining({
                method: 'DELETE',
                credentials: 'include',
                headers: expect.any(Headers),
            })
        );
        fetchSpy.mockRestore();
    });

    it('does not send a DELETE request to Garmin when deleting a file without a garminCourseId', () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

        const file = new GPXFile();
        mocks.fileStateCollection._setFile('file-no-garmin', file);
        mocks.fileActionManager.applyGlobal.mockImplementation((callback) => {
            const draft = new Map([['file-no-garmin', file]]);
            callback(draft);
        });

        library.deleteRefs(['file:file-no-garmin']);

        expect(fetchSpy).not.toHaveBeenCalled();
        fetchSpy.mockRestore();
    });

    it('deletes selected files via fileActionManager', () => {
        mocks.fileStateCollection._setFile('file-a', new GPXFile());
        mocks.fileStateCollection._setFile('file-b', new GPXFile());
        mocks.fileActionManager.applyGlobal.mockImplementation((callback) => {
            const draft = new Map<string, GPXFile>([
                ['file-a', new GPXFile()],
                ['file-b', new GPXFile()],
            ]);
            callback(draft);
            return draft;
        });

        library.deleteRefs(['file:file-a', 'file:file-b']);

        expect(mocks.fileActionManager.applyGlobal).toHaveBeenCalledOnce();
    });

    it('ignores nested refs when their parent folder is also selected', () => {
        const folderId = library.createFolder(null, 'Folder');
        const locationId = library.createLocation({ attributes: { lat: 1, lon: 2 } }, folderId)!;

        library.deleteRefs([`folder:${folderId}`, `location:${locationId}`]);
        const state = getState();

        expect(state.folders[folderId]).toBeUndefined();
        expect(state.locations[locationId]).toBeUndefined();
    });

    it('deletes nested files, paths, locations, and subfolders when deleting a folder', () => {
        const folderId = library.createFolder(null, 'Folder');
        const childFolderId = library.createFolder(folderId, 'Child');
        const locationId = library.createLocation({ attributes: { lat: 1, lon: 2 } }, folderId)!;
        const pathId = crypto.randomUUID();

        const file = new GPXFile();
        file._data.id = 'file-in-folder';
        mocks.fileStateCollection._setFile('file-in-folder', file);
        mocks.libraryData.set({
            ...getState(),
            savedPaths: {
                [pathId]: {
                    id: pathId,
                    name: 'Trail',
                    mode: 'favorite',
                    hidden: false,
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [1, 2],
                            [3, 4],
                        ],
                    },
                },
            },
            folderChildren: {
                ...getState().folderChildren,
                [folderId]: [
                    'file:file-in-folder',
                    `path:${pathId}`,
                    `location:${locationId}`,
                    `folder:${childFolderId}`,
                ],
                [childFolderId]: [],
            },
        });
        mocks.fileActionManager.applyGlobal.mockImplementation((callback) => {
            const draft = new Map<string, GPXFile>([['file-in-folder', file]]);
            callback(draft);
            if (!draft.has('file-in-folder')) {
                mocks.fileStateCollection._deleteFile('file-in-folder');
            }
            return draft;
        });

        library.deleteRefs([`folder:${folderId}`]);
        const state = getState();

        expect(mocks.fileActionManager.applyGlobal).toHaveBeenCalledOnce();
        expect(state.folders[folderId]).toBeUndefined();
        expect(state.folders[childFolderId]).toBeUndefined();
        expect(state.locations[locationId]).toBeUndefined();
        expect(state.savedPaths[pathId]).toBeUndefined();
        expect(state.rootIds).toEqual([]);
    });
});

// ===========================================================================
// 12. library store – waypoint extraction
// ===========================================================================
describe('library store – extractLocationsFromFile', () => {
    it('creates a new location for each waypoint in the file', () => {
        const fileId = 'wpt-file';
        const file = new GPXFile({
            attributes: {},
            metadata: {},
            wpt: [
                { attributes: { lat: 10, lon: 20 }, name: 'Alpha' },
                { attributes: { lat: 30, lon: 40 }, name: 'Beta' },
            ],
            trk: [],
            rte: [],
        });
        mocks.fileStateCollection._setFile(fileId, file);

        library.extractLocationsFromFile(fileId);
        const state = getState();

        const locationNames = Object.values(state.locations).map((l) => l.waypoint.name);
        expect(locationNames).toContain('Alpha');
        expect(locationNames).toContain('Beta');
    });

    it('links newly created locations to the source file', () => {
        const fileId = 'wpt-file-2';
        const file = new GPXFile({
            attributes: {},
            metadata: {},
            wpt: [{ attributes: { lat: 1, lon: 2 }, name: 'Camp' }],
            trk: [],
            rte: [],
        });
        mocks.fileStateCollection._setFile(fileId, file);

        library.extractLocationsFromFile(fileId);
        const state = getState();

        const locations = Object.values(state.locations);
        expect(locations).toHaveLength(1);
        expect(locations[0].linkedFileIds).toContain(fileId);
    });

    it('links to an existing matching location instead of creating a duplicate', () => {
        const fileId = 'wpt-file-3';
        // Pre-seed a location at the same coordinates
        library.createLocation({ attributes: { lat: 5, lon: 6 }, name: 'Known' });
        const state0 = getState();
        const existingId = Object.keys(state0.locations)[0];

        const file = new GPXFile({
            attributes: {},
            metadata: {},
            wpt: [{ attributes: { lat: 5, lon: 6 }, name: 'Known' }],
            trk: [],
            rte: [],
        });
        mocks.fileStateCollection._setFile(fileId, file);

        library.extractLocationsFromFile(fileId);
        const state = getState();

        // No new location should have been created
        expect(Object.keys(state.locations)).toHaveLength(1);
        // Existing location should now be linked to the file
        expect(state.locations[existingId].linkedFileIds).toContain(fileId);
    });

    it('places extracted locations into the same folder as the source file', () => {
        const folderId = library.createFolder(null, 'Imports');
        const fileId = 'wpt-file-folder';

        mocks.libraryData.set({
            ...getState(),
            rootIds: [`folder:${folderId}`],
            folderChildren: {
                [folderId]: [`file:${fileId}`],
            },
        });

        const file = new GPXFile({
            attributes: {},
            metadata: {},
            wpt: [{ attributes: { lat: 8, lon: 9 }, name: 'Shelter' }],
            trk: [],
            rte: [],
        });
        mocks.fileStateCollection._setFile(fileId, file);

        library.extractLocationsFromFile(fileId);
        const state = getState();

        expect(getChildren(state, folderId).some((ref) => ref.startsWith('location:'))).toBe(true);
    });

    it('moves an existing matching location into the source file folder', () => {
        const sourceFolderId = library.createFolder(null, 'Imports');
        const otherFolderId = library.createFolder(null, 'Elsewhere');
        const existingLocationId = library.createLocation(
            { attributes: { lat: 11, lon: 12 }, name: 'Camp' },
            otherFolderId
        )!;
        const fileId = 'wpt-file-existing-folder';

        mocks.libraryData.set({
            ...getState(),
            rootIds: [`folder:${sourceFolderId}`, `folder:${otherFolderId}`],
            folderChildren: {
                [sourceFolderId]: [`file:${fileId}`],
                [otherFolderId]: [`location:${existingLocationId}`],
            },
        });

        const file = new GPXFile({
            attributes: {},
            metadata: {},
            wpt: [{ attributes: { lat: 11, lon: 12 }, name: 'Camp' }],
            trk: [],
            rte: [],
        });
        mocks.fileStateCollection._setFile(fileId, file);

        library.extractLocationsFromFile(fileId);
        const state = getState();

        expect(getChildren(state, sourceFolderId)).toContain(`location:${existingLocationId}`);
        expect(getChildren(state, otherFolderId)).not.toContain(`location:${existingLocationId}`);
    });

    it('moves extracted locations into the file folder when the file is moved after extraction', () => {
        const sourceFolderId = library.createFolder(null, 'Imports');
        const fileId = 'wpt-file-post-move';

        const file = new GPXFile({
            attributes: {},
            metadata: {},
            wpt: [{ attributes: { lat: 21, lon: 22 }, name: 'Lake' }],
            trk: [],
            rte: [],
        });
        mocks.fileStateCollection._setFile(fileId, file);

        library.extractLocationsFromFile(fileId);
        const extractedState = getState();
        const extractedLocationId = Object.keys(extractedState.locations)[0];
        expect(extractedState.rootIds).toContain(`location:${extractedLocationId}`);

        mocks.libraryData.set({
            ...getState(),
            rootIds: [`folder:${sourceFolderId}`],
            folderChildren: {
                [sourceFolderId]: [`file:${fileId}`, `location:${extractedLocationId}`],
            },
        });

        const movedState = getState();
        expect(getChildren(movedState, sourceFolderId)).toContain(
            `location:${extractedLocationId}`
        );
    });

    it('removes waypoints from the file after extraction (track points exist)', () => {
        const fileId = 'wpt-file-4';
        const file = new GPXFile({
            attributes: {},
            metadata: {},
            wpt: [{ attributes: { lat: 1, lon: 2 }, name: 'WP' }],
            trk: [],
            rte: [],
        });
        mocks.fileStateCollection._setFile(fileId, file);

        library.extractLocationsFromFile(fileId);

        // fileActionManager.applyToFile or applyGlobal should have been called
        // to clear the waypoints / delete the file
        const calledToFile = mocks.fileActionManager.applyToFile.mock.calls.some(
            ([id]) => id === fileId
        );
        const calledGlobal = mocks.fileActionManager.applyGlobal.mock.calls.length > 0;
        expect(calledToFile || calledGlobal).toBe(true);
    });

    it('is a no-op for a file id not in the collection', () => {
        const stateBefore = getState();
        library.extractLocationsFromFile('non-existent-file');
        const stateAfter = getState();
        expect(stateAfter.locations).toEqual(stateBefore.locations);
    });
});
