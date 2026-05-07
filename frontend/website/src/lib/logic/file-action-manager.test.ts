import { beforeEach, describe, expect, it, vi } from 'vitest';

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

vi.mock('$lib/db', () => ({
    db: {
        patches: {
            where: vi.fn(() => ({
                above: vi.fn(() => ({ delete: vi.fn() })),
                belowOrEqual: vi.fn(() => ({ delete: vi.fn() })),
            })),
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

vi.mock('$lib/logic/file-state', () => ({
    GPXFileStateCollectionObserver: class {
        destroy() {}
    },
    fileStateCollection: {
        optimisticallyAdd: mocks.optimisticallyAdd,
        optimisticallyUpdate: mocks.optimisticallyUpdate,
        optimisticallyRemove: mocks.optimisticallyRemove,
    },
}));

vi.mock('$lib/logic/selection', () => ({
    selection: {
        updateFiles: mocks.updateFiles,
    },
}));

vi.mock('$lib/logic/sync-metadata', () => ({
    getFileSyncKey: vi.fn((file: any) => file?._data?.syncId ?? file?._data?.id ?? ''),
    isSyncMetadataSuppressed: vi.fn(() => false),
    markFilesUpdatedBySyncKey: mocks.markFilesUpdatedBySyncKey,
}));

import { GPXFile } from 'gpx';
import { FileActionManager } from '$lib/logic/file-action-manager';

function createFile(localId: string, syncId: string) {
    const file = new GPXFile();
    file._data.id = localId;
    file._data.syncId = syncId;
    return file;
}

describe('FileActionManager.commitFileStateChange', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('marks deleted files by sync id when available', async () => {
        const manager = new FileActionManager((await import('$lib/db')).db as any);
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
});
