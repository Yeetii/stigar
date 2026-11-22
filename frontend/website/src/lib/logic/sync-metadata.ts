import type { Database } from '#lib/db.js';
import type { GPXFile } from 'gpx';

export const SYNC_METADATA_KEY = '__cosmosSyncMetadata';

// Local-only user preference. It must not be part of the cloud payload: turning
// sync off has to mean that the preference itself is never pushed or pulled.
export const CLOUD_SYNC_ENABLED_KEY = 'cloudSyncEnabled';

export function normalizeCloudSyncEnabled(value: unknown): boolean {
    return value !== false;
}

export type SyncMetadataEntry = {
    updatedAt: number;
    deleted: boolean;
};

export type SyncMetadata = {
    lastSyncedAt: number;
    settings: Record<string, SyncMetadataEntry>;
    files: Record<string, SyncMetadataEntry>;
};

const localOnlySettingKeys = new Set([SYNC_METADATA_KEY, 'patchIndex', CLOUD_SYNC_ENABLED_KEY]);

let suppressedWrites = 0;

export function createEmptySyncMetadata(): SyncMetadata {
    return {
        lastSyncedAt: 0,
        settings: {},
        files: {},
    };
}

export async function getSyncMetadata(db: Database): Promise<SyncMetadata> {
    return normalizeSyncMetadata(await db.settings.get(SYNC_METADATA_KEY));
}

export async function updateSyncMetadata(
    db: Database,
    updater: (metadata: SyncMetadata) => SyncMetadata
): Promise<SyncMetadata> {
    const nextMetadata = updater(await getSyncMetadata(db));
    await db.settings.put(nextMetadata, SYNC_METADATA_KEY);
    return nextMetadata;
}

export async function markSettingsUpdated(
    db: Database,
    keys: string[],
    timestamp = Date.now()
): Promise<void> {
    const uniqueKeys = Array.from(new Set(keys.filter((key) => isUserSyncSettingKey(key))));
    if (uniqueKeys.length === 0) {
        return;
    }

    await updateSyncMetadata(db, (metadata) => {
        const settings = { ...metadata.settings };
        uniqueKeys.forEach((key) => {
            settings[key] = { updatedAt: timestamp, deleted: false };
        });
        return { ...metadata, settings };
    });
}

export async function markFilesUpdatedBySyncKey(
    db: Database,
    updatedKeys: string[],
    deletedKeys: string[],
    timestamp = Date.now()
): Promise<void> {
    const uniqueUpdatedKeys = Array.from(new Set(updatedKeys.filter((key) => key.length > 0)));
    const uniqueDeletedKeys = Array.from(new Set(deletedKeys.filter((key) => key.length > 0)));

    if (uniqueUpdatedKeys.length === 0 && uniqueDeletedKeys.length === 0) {
        return;
    }

    await updateSyncMetadata(db, (metadata) => {
        const files = { ...metadata.files };

        uniqueUpdatedKeys.forEach((key) => {
            files[key] = { updatedAt: timestamp, deleted: false };
        });

        uniqueDeletedKeys.forEach((key) => {
            files[key] = { updatedAt: timestamp, deleted: true };
        });

        return { ...metadata, files };
    });
}

export function isUserSyncSettingKey(key: string): boolean {
    return key.length > 0 && !localOnlySettingKeys.has(key) && !key.startsWith('__');
}

export function getFileSyncKey(file: GPXFile | undefined): string {
    const data = (file as GPXFile | undefined as any)?._data;
    const syncId = typeof data?.syncId === 'string' ? data.syncId : undefined;
    const fileId = typeof data?.id === 'string' ? data.id : undefined;
    return syncId ?? fileId ?? '';
}

export function getMaxMetadataTimestamp(metadata: SyncMetadata): number {
    return Math.max(
        metadata.lastSyncedAt,
        ...Object.values(metadata.settings).map((entry) => entry.updatedAt),
        ...Object.values(metadata.files).map((entry) => entry.updatedAt)
    );
}

export function isSyncMetadataSuppressed(): boolean {
    return suppressedWrites > 0;
}

export async function withSyncMetadataSuppressed<T>(callback: () => Promise<T>): Promise<T> {
    suppressedWrites += 1;
    try {
        const result = await callback();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        return result;
    } finally {
        suppressedWrites -= 1;
    }
}

export function normalizeSyncMetadata(metadata: unknown): SyncMetadata {
    if (!metadata || typeof metadata !== 'object') {
        return createEmptySyncMetadata();
    }

    return {
        lastSyncedAt:
            typeof metadata.lastSyncedAt === 'number' && Number.isFinite(metadata.lastSyncedAt)
                ? metadata.lastSyncedAt
                : 0,
        settings: normalizeSyncMetadataEntries(metadata.settings),
        files: normalizeSyncMetadataEntries(metadata.files),
    };
}

function normalizeSyncMetadataEntries(value: unknown): Record<string, SyncMetadataEntry> {
    if (!value || typeof value !== 'object') {
        return {};
    }

    return Object.fromEntries(
        Object.entries(value).flatMap(([key, entry]) => {
            if (!entry || typeof entry !== 'object') {
                return [];
            }

            const updatedAt = Number((entry as { updatedAt?: unknown }).updatedAt);
            if (!Number.isFinite(updatedAt)) {
                return [];
            }

            return [
                [
                    key,
                    {
                        updatedAt,
                        deleted: (entry as { deleted?: unknown }).deleted === true,
                    } satisfies SyncMetadataEntry,
                ],
            ];
        })
    );
}
