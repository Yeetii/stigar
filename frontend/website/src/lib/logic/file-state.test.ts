import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('dexie', () => {
    class DexieMock {
        constructor(_name?: string, _options?: unknown) {}

        version(_version: number) {
            const chain = {
                stores: () => chain,
                upgrade: () => chain,
            };

            return {
                stores: () => chain,
                upgrade: () => chain,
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

vi.mock('#lib/components/toolbar/tools/routing/simplify.js', () => ({
    updateAnchorPoints: vi.fn(),
}));

vi.mock('#lib/logic/settings.js', () => ({
    settings: {
        fileOrder: {
            set: vi.fn(),
        },
    },
}));

vi.mock('#lib/logic/statistics-tree.js', () => ({
    GPXStatisticsTree: class {
        constructor(_file: unknown) {}
    },
}));

import { GPXFile } from 'gpx';
import { GPXFileStateCollectionObserver, fileStateCollection } from '#lib/logic/file-state.js';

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

    it('rehydrates plain track point objects during optimistic updates', () => {
        const fileId = 'gpx-optimistic-1';
        const file = createFile(fileId);
        file.trk[0].trkseg[0].trkpt.push({
            attributes: { lat: 1, lon: 2 },
            ele: 3,
            _data: { index: 0 },
        } as any);

        fileStateCollection.optimisticallyAdd(fileId, file, fakeDb);

        const plainPatchedFile = {
            ...file,
            trk: [
                {
                    ...file.trk[0],
                    trkseg: [
                        {
                            ...file.trk[0].trkseg[0],
                            trkpt: [
                                {
                                    attributes: { lat: 1, lon: 2 },
                                    ele: 3,
                                    _data: { index: 0 },
                                },
                            ],
                        },
                    ],
                },
            ],
        } as any;

        expect(() =>
            fileStateCollection.optimisticallyUpdate(fileId, plainPatchedFile)
        ).not.toThrow();
        expect(typeof fileStateCollection.getFile(fileId)?.trk[0].trkseg[0].trkpt[0].clone).toBe(
            'function'
        );
    });

    it('rehydrates serialized track point times during optimistic updates', () => {
        const fileId = 'gpx-optimistic-2';
        const file = createFile(fileId);
        file.trk[0].trkseg[0].trkpt.push({
            attributes: { lat: 1, lon: 2 },
            ele: 3,
            time: new Date('2024-01-02T03:04:05.000Z'),
            _data: { index: 0 },
        } as any);

        fileStateCollection.optimisticallyAdd(fileId, file, fakeDb);

        const plainPatchedFile = {
            ...file,
            trk: [
                {
                    ...file.trk[0],
                    trkseg: [
                        {
                            ...file.trk[0].trkseg[0],
                            trkpt: [
                                {
                                    attributes: { lat: 1, lon: 2 },
                                    ele: 3,
                                    time: '2024-01-02T03:04:05.000Z',
                                    _data: { index: 0 },
                                },
                            ],
                        },
                    ],
                },
            ],
        } as any;

        expect(() =>
            fileStateCollection.optimisticallyUpdate(fileId, plainPatchedFile)
        ).not.toThrow();
        expect(fileStateCollection.getFile(fileId)?.trk[0].trkseg[0].trkpt[0].time).toBeInstanceOf(
            Date
        );
        expect(
            fileStateCollection.getFile(fileId)?.trk[0].trkseg[0].trkpt[0].time?.toISOString()
        ).toBe('2024-01-02T03:04:05.000Z');
    });

    it('notifies collection subscribers on optimistic updates', () => {
        const fileId = 'gpx-optimistic-3';
        const file = createFile(fileId);
        const updates: number[] = [];

        fileStateCollection.setEmbeddedFiles([]);
        const unsubscribe = fileStateCollection.subscribe((files) => {
            updates.push(files.size);
        });

        fileStateCollection.optimisticallyAdd(fileId, file, fakeDb);
        fileStateCollection.optimisticallyUpdate(fileId, createFile(fileId));

        expect(updates.length).toBeGreaterThanOrEqual(3);

        unsubscribe();
    });
});
