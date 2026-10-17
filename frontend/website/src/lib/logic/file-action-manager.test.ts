import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { enableMapSet, enablePatches } from 'immer';

enableMapSet();
enablePatches();

const mocks = vi.hoisted(() => ({
    markFilesUpdatedBySyncKey: vi.fn(async () => {}),
    optimisticallyAdd: vi.fn(() => false),
    optimisticallyUpdate: vi.fn(),
    optimisticallyRemove: vi.fn(),
    updateFiles: vi.fn(),
}));

vi.mock('dexie', () => ({
    liveQuery: vi.fn(() => ({
        subscribe: vi.fn(() => ({
            unsubscribe: vi.fn(),
        })),
    })),
}));

vi.mock('#lib/db.js', () => ({
    db: {
        patches: {
            where: vi.fn(() => ({
                above: vi.fn(() => ({ delete: vi.fn() })),
                below: vi.fn(() => ({ delete: vi.fn() })),
            })),
            get: vi.fn(),
            put: vi.fn(),
            orderBy: vi.fn(() => ({ keys: vi.fn(async () => []) })),
        },
        settings: {
            get: vi.fn(),
            put: vi.fn(),
        },
        transaction: vi.fn(async (_mode: string, ...args: any[]) => {
            const callback = args.at(-1);
            return callback();
        }),
        fileids: {
            bulkPut: vi.fn(),
            bulkDelete: vi.fn(),
        },
        files: {
            bulkPut: vi.fn(),
            bulkDelete: vi.fn(),
        },
    },
}));

vi.mock('#lib/logic/file-state.js', () => ({
    GPXFileStateCollectionObserver: class {
        destroy() {}
    },
    fileStateCollection: {
        optimisticallyAdd: mocks.optimisticallyAdd,
        optimisticallyUpdate: mocks.optimisticallyUpdate,
        optimisticallyRemove: mocks.optimisticallyRemove,
    },
}));

vi.mock('#lib/logic/selection.js', () => ({
    selection: {
        updateFiles: mocks.updateFiles,
    },
}));

vi.mock('#lib/logic/sync-metadata.js', () => ({
    getFileSyncKey: vi.fn((file: any) => file?._data?.syncId ?? file?._data?.id ?? ''),
    isSyncMetadataSuppressed: vi.fn(() => false),
    markFilesUpdatedBySyncKey: mocks.markFilesUpdatedBySyncKey,
}));

import { GPXFile } from 'gpx';
import { FileActionManager } from '#lib/logic/file-action-manager.js';

function createFile(localId: string, syncId: string) {
    const file = new GPXFile();
    file._data.id = localId;
    file._data.syncId = syncId;
    return file;
}

function deferred<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    const promise = new Promise<T>((res) => {
        resolve = res;
    });
    return { promise, resolve };
}

describe('FileActionManager.commitFileStateChange', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('marks deleted files by sync id when available', async () => {
        const manager = new FileActionManager((await import('#lib/db.js')).db as any);
        const deletedFile = createFile('gpx-local-1', 'sync-route-1');
        const previousFiles = new Map([[deletedFile._data.id, deletedFile]]);
        const newFiles = new Map<string, GPXFile>();

        await manager.commitFileStateChange(previousFiles, newFiles, [
            { op: 'remove', path: [deletedFile._data.id] },
        ] as any);

        expect(mocks.markFilesUpdatedBySyncKey).toHaveBeenCalledWith(
            expect.anything(),
            [],
            ['sync-route-1']
        );
    });

    it('enables undo immediately after storing a patch', async () => {
        const db = (await import('#lib/db.js')).db as any;
        const manager = new FileActionManager(db);

        const file = createFile('gpx-local-1', 'sync-route-1');
        manager.applyGlobal((draft) => {
            draft.set(file._data.id, file);
        });

        expect(get(manager.canUndo)).toBe(true);
    });

    it('updates local history state immediately on undo and redo', async () => {
        const db = (await import('#lib/db.js')).db as any;
        db.patches.get.mockResolvedValue({ patch: [], inversePatch: [], index: 0 });

        const manager = new FileActionManager(db);
        await manager.storePatches([], []);

        expect(get(manager.canUndo)).toBe(true);
        expect(get(manager.canRedo)).toBe(false);

        await manager.undo();

        expect(get(manager.canUndo)).toBe(false);
        expect(get(manager.canRedo)).toBe(true);
        expect(db.settings.put).toHaveBeenCalledWith(-1, 'patchIndex');

        await manager.redo();

        expect(get(manager.canUndo)).toBe(true);
        expect(get(manager.canRedo)).toBe(false);
        expect(db.settings.put).toHaveBeenCalledWith(0, 'patchIndex');
    });

    it('waits for pending patch writes before undoing', async () => {
        const db = (await import('#lib/db.js')).db as any;
        const putDeferred = deferred<void>();
        const storedPatches = new Map<
            number,
            { patch: any[]; inversePatch: any[]; index: number }
        >();

        db.patches.put.mockImplementation(async (value: any, key: number) => {
            await putDeferred.promise;
            storedPatches.set(key, value);
        });
        db.patches.get.mockImplementation(async (key: number) => storedPatches.get(key));

        const manager = new FileActionManager(db);
        const file = createFile('gpx-local-1', 'sync-route-1');
        manager.applyGlobal((draft) => {
            draft.set(file._data.id, file);
        });

        const undoPromise = manager.undo();

        expect(db.patches.get).not.toHaveBeenCalled();

        putDeferred.resolve();
        await undoPromise;

        expect(db.patches.get).toHaveBeenCalledWith(0);
        expect(get(manager.canUndo)).toBe(false);
        expect(get(manager.canRedo)).toBe(true);
    });
});
