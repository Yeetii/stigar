import { describe, expect, it } from 'vitest';
import { GPXFile } from 'gpx';
import { createEmptySyncMetadata } from '#lib/logic/sync-metadata.js';
import {
    getFileSyncState,
    getLibraryPoisSyncState,
    getSyncOverview,
} from '#lib/logic/sync-status.js';

function createFile(syncId: string): GPXFile {
    const file = new GPXFile();
    file._data.id = `file-${syncId}`;
    file._data.syncId = syncId;
    return file;
}

describe('getFileSyncState', () => {
    it('returns offline when there is no active session', () => {
        expect(getFileSyncState(createFile('route-1'), createEmptySyncMetadata(), false)).toBe(
            'offline'
        );
    });

    it('returns pending when the file changed after the last sync', () => {
        const metadata = createEmptySyncMetadata();
        metadata.lastSyncedAt = 10;
        metadata.files['route-1'] = { updatedAt: 11, deleted: false };

        expect(getFileSyncState(createFile('route-1'), metadata, true)).toBe('pending');
    });

    it('returns synced when the file metadata is not newer than the last sync', () => {
        const metadata = createEmptySyncMetadata();
        metadata.lastSyncedAt = 10;
        metadata.files['route-1'] = { updatedAt: 10, deleted: false };

        expect(getFileSyncState(createFile('route-1'), metadata, true)).toBe('synced');
    });
});

describe('getLibraryPoisSyncState', () => {
    it('returns synced when there are no POIs', () => {
        expect(getLibraryPoisSyncState(createEmptySyncMetadata(), true, 0)).toBe('synced');
    });

    it('returns pending when library data changed after the last sync', () => {
        const metadata = createEmptySyncMetadata();
        metadata.lastSyncedAt = 10;
        metadata.settings.libraryData = { updatedAt: 15, deleted: false };

        expect(getLibraryPoisSyncState(metadata, true, 3)).toBe('pending');
    });
});

describe('getSyncOverview', () => {
    it('aggregates pending routes and POIs into a pending overview', () => {
        const routeA = createFile('route-a');
        const routeB = createFile('route-b');
        const metadata = createEmptySyncMetadata();
        metadata.lastSyncedAt = 10;
        metadata.files['route-a'] = { updatedAt: 10, deleted: false };
        metadata.files['route-b'] = { updatedAt: 12, deleted: false };
        metadata.settings.libraryData = { updatedAt: 9, deleted: false };

        expect(getSyncOverview([routeA, routeB], 2, metadata, true)).toEqual({
            state: 'pending',
            routes: { total: 2, pending: 1, synced: 1 },
            pois: { total: 2, pending: 0, synced: 2 },
            lastSyncedAt: 10,
        });
    });

    it('reports pending before the first successful sync', () => {
        const route = createFile('route-a');

        expect(getSyncOverview([route], 0, createEmptySyncMetadata(), true)).toEqual({
            state: 'pending',
            routes: { total: 1, pending: 1, synced: 0 },
            pois: { total: 0, pending: 0, synced: 0 },
            lastSyncedAt: 0,
        });
    });

    it('reports offline when the user is disconnected', () => {
        const route = createFile('route-a');

        expect(getSyncOverview([route], 1, createEmptySyncMetadata(), false)).toEqual({
            state: 'offline',
            routes: { total: 1, pending: 0, synced: 0 },
            pois: { total: 1, pending: 0, synced: 0 },
            lastSyncedAt: 0,
        });
    });
});
