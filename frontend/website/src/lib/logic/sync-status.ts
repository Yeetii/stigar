import type { GPXFile } from 'gpx';
import {
    getFileSyncKey,
    type SyncMetadata,
    type SyncMetadataEntry,
} from '#lib/logic/sync-metadata.js';

export type SyncDisplayState = 'offline' | 'pending' | 'synced';

export type SyncCounts = {
    total: number;
    pending: number;
    synced: number;
};

export type SyncOverview = {
    state: SyncDisplayState;
    routes: SyncCounts;
    pois: SyncCounts;
    lastSyncedAt: number;
};

export function getFileSyncState(
    file: GPXFile | undefined,
    metadata: SyncMetadata,
    hasSession: boolean
): SyncDisplayState {
    if (!hasSession) {
        return 'offline';
    }

    const syncKey = getFileSyncKey(file);
    if (syncKey.length === 0) {
        return 'pending';
    }

    return getTrackedEntrySyncState(metadata.files[syncKey], metadata.lastSyncedAt, true);
}

export function getLibraryPoisSyncState(
    metadata: SyncMetadata,
    hasSession: boolean,
    poiCount: number
): SyncDisplayState {
    if (!hasSession) {
        return 'offline';
    }

    if (poiCount === 0) {
        return 'synced';
    }

    return getTrackedEntrySyncState(metadata.settings.libraryData, metadata.lastSyncedAt, true);
}

export function getSyncOverview(
    files: GPXFile[],
    poiCount: number,
    metadata: SyncMetadata,
    hasSession: boolean
): SyncOverview {
    const routes = countStates(files.map((file) => getFileSyncState(file, metadata, hasSession)));
    const poiState = getLibraryPoisSyncState(metadata, hasSession, poiCount);
    const pois = {
        total: poiCount,
        pending: poiState === 'pending' ? poiCount : 0,
        synced: poiState === 'synced' ? poiCount : 0,
    } satisfies SyncCounts;

    return {
        state: !hasSession
            ? 'offline'
            : metadata.lastSyncedAt <= 0
              ? 'pending'
              : routes.pending > 0 || pois.pending > 0
                ? 'pending'
                : 'synced',
        routes,
        pois,
        lastSyncedAt: metadata.lastSyncedAt,
    };
}

function getTrackedEntrySyncState(
    entry: SyncMetadataEntry | undefined,
    lastSyncedAt: number,
    hasSession: boolean
): SyncDisplayState {
    if (!hasSession) {
        return 'offline';
    }

    if (!entry || entry.deleted || entry.updatedAt > lastSyncedAt) {
        return 'pending';
    }

    return 'synced';
}

function countStates(states: SyncDisplayState[]): SyncCounts {
    return states.reduce<SyncCounts>(
        (counts, state) => {
            counts.total += 1;
            if (state === 'synced') {
                counts.synced += 1;
            } else if (state === 'pending') {
                counts.pending += 1;
            }
            return counts;
        },
        { total: 0, pending: 0, synced: 0 }
    );
}
