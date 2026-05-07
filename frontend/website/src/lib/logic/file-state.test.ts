import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('dexie', () => {
    class DexieMock {
        constructor(_name?: string, _options?: unknown) {}

        version(_version: number) {
            return {
                stores: () => this,
            };
        }
    }

    return {
        default: DexieMock,
        liveQuery: vi.fn(() => ({
            subscribe: vi.fn(() => ({
                unsubscribe: vi.fn(),
            })),
        })),
    };
});

vi.mock('$lib/components/toolbar/tools/routing/simplify', () => ({
    updateAnchorPoints: vi.fn(),
}));

vi.mock('$lib/logic/settings', () => ({
    settings: {
        fileOrder: {
            set: vi.fn(),
        },
    },
}));

vi.mock('$lib/logic/statistics-tree', () => ({
    GPXStatisticsTree: class {
        constructor(_file: unknown) {}
    },
}));

import { GPXFile } from 'gpx';
import { GPXFileStateCollectionObserver, fileStateCollection } from '$lib/logic/file-state';

const fakeDb = {
    files: {
        get: vi.fn(),
    },
} as any;

function createFile(fileId: string) {
    const file = new GPXFile();
    file._data.id = fileId;
    return file;
}

describe('GPXFileStateCollectionObserver', () => {
    beforeEach(() => {
        fileStateCollection.setEmbeddedFiles([]);
    });

    it('notifies removals after an optimistic delete', () => {
        const added: string[] = [];
        const removed: string[] = [];
        const observer = new GPXFileStateCollectionObserver(
            (newFiles) => added.push(...newFiles.keys()),
            (fileId) => removed.push(fileId),
            () => {}
        );

        const fileId = 'gpx-1';
        fileStateCollection.optimisticallyAdd(fileId, createFile(fileId), fakeDb);
        fileStateCollection.optimisticallyRemove([fileId]);

        expect(added).toEqual([fileId]);
        expect(removed).toEqual([fileId]);

        observer.destroy();
    });
});
