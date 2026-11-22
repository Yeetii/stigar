import { config } from '#lib/config.js';
import type { Database } from '#lib/db.js';
import { createSyncClientState, SYNC_CLIENT_STATE_KEY } from '#lib/logic/sync-client-state.js';
import { activeSession } from '#lib/stores/session-store.js';
import { liveQuery } from 'dexie';
import type { GPXFile } from 'gpx';
import { get } from 'svelte/store';
import {
    CLOUD_SYNC_ENABLED_KEY,
    getFileSyncKey,
    getSyncMetadata,
    isUserSyncSettingKey,
    normalizeCloudSyncEnabled,
    SYNC_METADATA_KEY,
    withSyncMetadataSuppressed,
} from '#lib/logic/sync-metadata.js';

export function canRunCloudSync(hasSession: boolean, enabled: boolean): boolean {
    return hasSession && enabled;
}

type SyncEntry = {
    key: string;
    updatedAt: number;
    deleted: boolean;
    value?: unknown;
};

type SyncPayload = {
    settings: SyncEntry[];
    files: SyncEntry[];
};

type FileState = {
    fileBySyncId: Map<string, GPXFile>;
    localIdBySyncId: Map<string, string>;
    syncIdByLocalId: Map<string, string>;
    localIds: Set<string>;
};

class CosmosSyncManager {
    private static readonly InitialRetryDelayMs = 5000;
    private static readonly MaxRetryDelayMs = 60000;
    private static readonly PollIntervalMs = 60_000;

    private _db: Database | null = null;
    private _metadataSubscription: { unsubscribe: () => void } | null = null;
    private _sessionUnsubscribe: (() => void) | null = null;
    private _cloudSyncSubscription: { unsubscribe: () => void } | null = null;
    private _cloudSyncEnabled = true;
    private _debounceHandle: number | null = null;
    private _pollHandle: number | null = null;
    private _syncInFlight = false;
    private _pendingSync = false;
    private _needsInitialPull = false;
    private _hasLoadedRemoteSnapshot = false;
    private _retryDelayMs = CosmosSyncManager.InitialRetryDelayMs;

    start(db: Database) {
        if (this._db) {
            return;
        }

        this._db = db;
        this._metadataSubscription = liveQuery(() => db.settings.get(SYNC_METADATA_KEY)).subscribe(
            () => {
                if (canRunCloudSync(get(activeSession), this._cloudSyncEnabled)) {
                    this.scheduleSync();
                }
            }
        );

        this._sessionUnsubscribe = activeSession.subscribe((hasSession) => {
            if (!hasSession) {
                this._hasLoadedRemoteSnapshot = false;
                this._needsInitialPull = false;
                this.clearScheduledSync();
                this.stopPolling();
                return;
            }

            if (!this._cloudSyncEnabled) {
                return;
            }

            this.scheduleSync(true);
            this.startPolling();
        });

        // Read the preference straight from IndexedDB. settings.connectToDatabase()
        // is only called on /app, so relying on that store here would start sync
        // with the default value on every other route.
        this._cloudSyncSubscription = liveQuery(() =>
            db.settings.get(CLOUD_SYNC_ENABLED_KEY)
        ).subscribe((value) => {
            const enabled = normalizeCloudSyncEnabled(value);
            this._cloudSyncEnabled = enabled;

            if (!enabled) {
                this.clearScheduledSync();
                this.stopPolling();
                return;
            }

            if (get(activeSession)) {
                this.scheduleSync(true);
                this.startPolling();
            }
        });
    }

    stop() {
        this.clearScheduledSync();
        this.stopPolling();
        this._metadataSubscription?.unsubscribe();
        this._metadataSubscription = null;
        this._sessionUnsubscribe?.();
        this._sessionUnsubscribe = null;
        this._cloudSyncSubscription?.unsubscribe();
        this._cloudSyncSubscription = null;
        this._cloudSyncEnabled = true;
        this._db = null;
        this._syncInFlight = false;
        this._pendingSync = false;
        this._needsInitialPull = false;
        this._hasLoadedRemoteSnapshot = false;
        this._retryDelayMs = CosmosSyncManager.InitialRetryDelayMs;
    }

    private clearScheduledSync() {
        if (this._debounceHandle !== null) {
            window.clearTimeout(this._debounceHandle);
            this._debounceHandle = null;
        }
    }

    private startPolling() {
        this.stopPolling();
        this._pollHandle = window.setInterval(() => {
            if (canRunCloudSync(get(activeSession), this._cloudSyncEnabled)) {
                this.scheduleSync(true);
            }
        }, CosmosSyncManager.PollIntervalMs);
    }

    private stopPolling() {
        if (this._pollHandle !== null) {
            window.clearInterval(this._pollHandle);
            this._pollHandle = null;
        }
    }

    private scheduleSync(forceInitialPull = false, delayMs?: number) {
        if (!this._cloudSyncEnabled) {
            return;
        }

        if (forceInitialPull) {
            this._needsInitialPull = true;
        }

        this.clearScheduledSync();
        this._debounceHandle = window.setTimeout(
            () => {
                this._debounceHandle = null;
                void this.runSync();
            },
            delayMs ?? (forceInitialPull ? 0 : 500)
        );
    }

    private scheduleRetry() {
        const delayMs = this._retryDelayMs;
        this._retryDelayMs = Math.min(this._retryDelayMs * 2, CosmosSyncManager.MaxRetryDelayMs);
        this.scheduleSync(false, delayMs);
    }

    private async runSync() {
        if (!this._db || !canRunCloudSync(get(activeSession), this._cloudSyncEnabled)) {
            return;
        }

        if (this._syncInFlight) {
            this._pendingSync = true;
            return;
        }

        this._syncInFlight = true;

        try {
            try {
                do {
                    this._pendingSync = false;

                    await this.seedLocalMetadata();

                    if (this._needsInitialPull || !this._hasLoadedRemoteSnapshot) {
                        this._needsInitialPull = false;
                        const remoteSnapshot = await this.fetchSnapshot();
                        if (remoteSnapshot === null) {
                            return;
                        }

                        await this.applyRemoteSnapshot(remoteSnapshot);
                        this._hasLoadedRemoteSnapshot = true;
                        this._retryDelayMs = CosmosSyncManager.InitialRetryDelayMs;
                    }

                    const payload = await this.buildDirtyPayload();
                    if (!hasChanges(payload)) {
                        this._retryDelayMs = CosmosSyncManager.InitialRetryDelayMs;
                        continue;
                    }

                    const mergedSnapshot = await this.pushSnapshot(payload);
                    if (mergedSnapshot === null) {
                        return;
                    }

                    await this.applyRemoteSnapshot(mergedSnapshot);
                    this._retryDelayMs = CosmosSyncManager.InitialRetryDelayMs;
                } while (this._pendingSync && get(activeSession));
            } catch (error) {
                console.warn('stigar sync temporarily unavailable.', error);
                this.scheduleRetry();
            }
        } finally {
            this._syncInFlight = false;
        }
    }

    private async fetchSnapshot(): Promise<SyncPayload | null> {
        const response = await fetch(`${config.apiUrl}userSync`, {
            method: 'GET',
            credentials: 'include',
        });

        if (response.status === 401) {
            activeSession.set(false);
            return null;
        }

        if (!response.ok) {
            throw new Error(`Failed to fetch sync snapshot: ${response.status}`);
        }

        return (await response.json()) as SyncPayload;
    }

    private async pushSnapshot(payload: SyncPayload): Promise<SyncPayload | null> {
        const response = await fetch(`${config.apiUrl}userSync`, {
            method: 'POST',
            credentials: 'include',
            body: JSON.stringify(payload),
        });

        if (response.status === 401) {
            activeSession.set(false);
            return null;
        }

        if (!response.ok) {
            throw new Error(`Failed to push sync snapshot: ${response.status}`);
        }

        return (await response.json()) as SyncPayload;
    }

    private async seedLocalMetadata() {
        if (!this._db) {
            return;
        }

        const timestamp = Date.now();
        // Cast to avoid Dexie's deep key-path inference tripping on GPXFile's
        // recursive `children` property (causes a TS circular reference error).
        const db: any = this._db;
        await db.transaction('rw', [db.settings, db.fileids, db.files], async () => {
            const metadata = await getSyncMetadata(this._db!);
            const fileState = await readFileState(this._db!);
            let changed = false;

            for (const [syncId, file] of fileState.fileBySyncId.entries()) {
                if (!metadata.files[syncId] || metadata.files[syncId].deleted) {
                    metadata.files[syncId] = { updatedAt: timestamp, deleted: false };
                    changed = true;
                }

                const data = getMutableFileData(file);
                if (typeof data.syncId !== 'string' || data.syncId.length === 0) {
                    data.syncId = syncId;
                    await this._db!.files.put(file, data.id as string);
                    changed = true;
                }
            }

            const settingsMap = await readSettingsMap(this._db!);
            settingsMap.forEach((_value, key) => {
                if (isUserSyncSettingKey(key) && !metadata.settings[key]) {
                    metadata.settings[key] = { updatedAt: timestamp, deleted: false };
                    changed = true;
                }
            });

            if (changed) {
                await this._db!.settings.put(metadata, SYNC_METADATA_KEY);
            }
        });
    }

    private async buildDirtyPayload(): Promise<SyncPayload> {
        if (!this._db) {
            return { settings: [], files: [] };
        }

        const metadata = await getSyncMetadata(this._db);
        const settingsMap = await readSettingsMap(this._db);
        const fileState = await readFileState(this._db);

        const settings: SyncEntry[] = [];
        for (const [key, entry] of Object.entries(metadata.settings)) {
            if (
                !isUserSyncSettingKey(key) ||
                entry.deleted ||
                entry.updatedAt <= metadata.lastSyncedAt ||
                !settingsMap.has(key)
            ) {
                continue;
            }

            settings.push({
                key,
                updatedAt: entry.updatedAt,
                deleted: false,
                value: exportSettingValue(key, settingsMap.get(key), fileState.syncIdByLocalId),
            });
        }

        const files: SyncEntry[] = [];
        for (const [syncId, entry] of Object.entries(metadata.files)) {
            if (entry.updatedAt <= metadata.lastSyncedAt) {
                continue;
            }

            if (entry.deleted) {
                files.push({ key: syncId, updatedAt: entry.updatedAt, deleted: true });
                continue;
            }

            const file = fileState.fileBySyncId.get(syncId);
            if (!file) {
                continue;
            }

            const value = structuredClone(file) as GPXFile;
            const data = getMutableFileData(value);
            data.syncId = syncId;

            files.push({
                key: syncId,
                updatedAt: entry.updatedAt,
                deleted: false,
                value,
            });
        }

        const payload = { settings, files };

        if (!hasChanges(payload)) {
            return payload;
        }

        payload.settings.push({
            key: SYNC_CLIENT_STATE_KEY,
            updatedAt: Date.now(),
            deleted: false,
            value: await createSyncClientState(),
        });

        return payload;
    }

    private async applyRemoteSnapshot(payload: SyncPayload) {
        if (!this._db) {
            return;
        }

        await withSyncMetadataSuppressed(async () => {
            const db: any = this._db!;
            await db.transaction('rw', [db.settings, db.fileids, db.files], async () => {
                const metadata = await getSyncMetadata(this._db!);
                const fileState = await readFileState(this._db!);

                for (const entry of payload.files) {
                    const currentEntry = metadata.files[entry.key];
                    if (currentEntry && entry.updatedAt <= currentEntry.updatedAt) {
                        continue;
                    }

                    if (entry.deleted) {
                        const localId = fileState.localIdBySyncId.get(entry.key);
                        if (localId) {
                            await this._db!.fileids.delete(localId);
                            await this._db!.files.delete(localId);
                            fileState.localIds.delete(localId);
                            fileState.localIdBySyncId.delete(entry.key);
                            fileState.syncIdByLocalId.delete(localId);
                            fileState.fileBySyncId.delete(entry.key);
                        }

                        metadata.files[entry.key] = {
                            updatedAt: entry.updatedAt,
                            deleted: true,
                        };
                        continue;
                    }

                    if (!entry.value || typeof entry.value !== 'object') {
                        continue;
                    }

                    const incomingFile = structuredClone(entry.value) as GPXFile;
                    const data = getMutableFileData(incomingFile);
                    let localId = fileState.localIdBySyncId.get(entry.key);

                    if (!localId) {
                        const proposedLocalId = typeof data.id === 'string' ? data.id : '';
                        localId =
                            proposedLocalId.length > 0 && !fileState.localIds.has(proposedLocalId)
                                ? proposedLocalId
                                : generateLocalFileId(fileState.localIds);
                    }

                    data.id = localId;
                    data.syncId = entry.key;

                    await this._db!.fileids.put(localId, localId);
                    await this._db!.files.put(incomingFile, localId);

                    fileState.localIds.add(localId);
                    fileState.localIdBySyncId.set(entry.key, localId);
                    fileState.syncIdByLocalId.set(localId, entry.key);
                    fileState.fileBySyncId.set(entry.key, incomingFile);
                    metadata.files[entry.key] = { updatedAt: entry.updatedAt, deleted: false };
                }

                for (const entry of payload.settings) {
                    if (!isUserSyncSettingKey(entry.key)) {
                        continue;
                    }

                    const currentEntry = metadata.settings[entry.key];
                    if (currentEntry && entry.updatedAt <= currentEntry.updatedAt) {
                        continue;
                    }

                    if (entry.deleted) {
                        continue;
                    }

                    const importedValue = importSettingValue(
                        entry.key,
                        entry.value,
                        fileState.localIdBySyncId
                    );
                    await this._db!.settings.put(importedValue, entry.key);
                    metadata.settings[entry.key] = {
                        updatedAt: entry.updatedAt,
                        deleted: false,
                    };
                }

                const maxPayloadTimestamp = [...payload.settings, ...payload.files].reduce(
                    (max, entry) => Math.max(max, entry.updatedAt),
                    metadata.lastSyncedAt
                );
                metadata.lastSyncedAt = maxPayloadTimestamp;
                await this._db!.settings.put(metadata, SYNC_METADATA_KEY);
            });
        });
    }
}

function hasChanges(payload: SyncPayload): boolean {
    return payload.settings.length > 0 || payload.files.length > 0;
}

async function readSettingsMap(db: Database): Promise<Map<string, unknown>> {
    const keys = (await db.settings.toCollection().keys()) as string[];
    const values = await db.settings.bulkGet(keys);
    const map = new Map<string, unknown>();

    keys.forEach((key, index) => {
        map.set(key, values[index]);
    });

    return map;
}

async function readFileState(db: Database): Promise<FileState> {
    const localIds = await db.fileids.toArray();
    const storedFiles = await db.files.bulkGet(localIds);

    const fileBySyncId = new Map<string, GPXFile>();
    const localIdBySyncId = new Map<string, string>();
    const syncIdByLocalId = new Map<string, string>();
    const localIdSet = new Set(localIds);

    for (let index = 0; index < storedFiles.length; index++) {
        const file = storedFiles[index];
        if (!file) {
            continue;
        }

        const localId = localIds[index];
        const candidateSyncId = getOrCreateSyncId(file);
        const syncId = fileBySyncId.has(candidateSyncId)
            ? await healDuplicateSyncId(db, file, localId, localIdBySyncId.get(candidateSyncId))
            : candidateSyncId;

        fileBySyncId.set(syncId, file);
        localIdBySyncId.set(syncId, localId);
        syncIdByLocalId.set(localId, syncId);
    }

    return {
        fileBySyncId,
        localIdBySyncId,
        syncIdByLocalId,
        localIds: localIdSet,
    };
}

/**
 * Resolves a duplicate sync key collision by assigning a fresh syncId to the
 * second file, persisting the fix to the DB, and returning the new syncId.
 */
async function healDuplicateSyncId(
    db: Database,
    file: GPXFile,
    localId: string,
    existingLocalId: string | undefined
): Promise<string> {
    const oldSyncId = getOrCreateSyncId(file);
    const newSyncId = crypto.randomUUID();
    console.warn(
        `[sync] Duplicate sync key "${oldSyncId}" found in DB for local IDs` +
            ` "${existingLocalId}" and "${localId}". Assigning new syncId "${newSyncId}" to "${localId}".`
    );
    const data = getMutableFileData(file);
    data.syncId = newSyncId;
    await db.files.put(file, localId);
    return newSyncId;
}

function getOrCreateSyncId(file: GPXFile): string {
    const existingKey = getFileSyncKey(file);
    if (existingKey.length > 0) {
        return existingKey;
    }

    const data = getMutableFileData(file);
    const syncId = generateSyncId();
    data.syncId = syncId;
    return syncId;
}

function getMutableFileData(file: GPXFile): Record<string, unknown> {
    const typedFile = file as GPXFile & { _data?: Record<string, unknown> };
    typedFile._data ??= {};
    return typedFile._data;
}

function generateSyncId(): string {
    if (globalThis.crypto?.randomUUID) {
        return globalThis.crypto.randomUUID();
    }

    return `sync-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function generateLocalFileId(localIds: Set<string>): string {
    let index = 0;
    while (true) {
        const fileId = `gpx-${index}`;
        if (!localIds.has(fileId)) {
            localIds.add(fileId);
            return fileId;
        }
        index += 1;
    }
}

function exportSettingValue(
    key: string,
    value: unknown,
    syncIdByLocalId: Map<string, string>
): unknown {
    if (key === 'fileOrder') {
        return Array.isArray(value)
            ? value
                  .map((fileId) => syncIdByLocalId.get(String(fileId)))
                  .filter((fileId): fileId is string => typeof fileId === 'string')
            : [];
    }

    if (key === 'libraryData') {
        return translateLibraryData(value, (fileId) => syncIdByLocalId.get(fileId));
    }

    return value;
}

function importSettingValue(
    key: string,
    value: unknown,
    localIdBySyncId: Map<string, string>
): unknown {
    if (key === 'fileOrder') {
        return Array.isArray(value)
            ? value
                  .map((syncId) => localIdBySyncId.get(String(syncId)))
                  .filter((fileId): fileId is string => typeof fileId === 'string')
            : [];
    }

    if (key === 'libraryData') {
        return translateLibraryData(value, (syncId) => localIdBySyncId.get(syncId));
    }

    return value;
}

function translateLibraryData(
    value: unknown,
    translateFileId: (fileId: string) => string | undefined
): unknown {
    if (!value || typeof value !== 'object') {
        return value;
    }

    const cloned = structuredClone(value) as Record<string, unknown>;

    cloned.rootIds = translateLibraryRefs(cloned.rootIds, translateFileId);

    if (cloned.folderChildren && typeof cloned.folderChildren === 'object') {
        cloned.folderChildren = Object.fromEntries(
            Object.entries(cloned.folderChildren as Record<string, unknown>).map(
                ([folderId, refs]) => [folderId, translateLibraryRefs(refs, translateFileId)]
            )
        );
    }

    if (cloned.locations && typeof cloned.locations === 'object') {
        cloned.locations = Object.fromEntries(
            Object.entries(cloned.locations as Record<string, unknown>).map(
                ([locationId, location]) => {
                    if (!location || typeof location !== 'object') {
                        return [locationId, location];
                    }

                    const record = structuredClone(location) as Record<string, unknown>;
                    record.linkedFileIds = Array.isArray(record.linkedFileIds)
                        ? record.linkedFileIds
                              .map((fileId) => translateFileId(String(fileId)))
                              .filter((fileId): fileId is string => typeof fileId === 'string')
                        : [];
                    return [locationId, record];
                }
            )
        );
    }

    return cloned;
}

function translateLibraryRefs(
    value: unknown,
    translateFileId: (fileId: string) => string | undefined
): string[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((ref) => {
        const stringRef = String(ref);
        if (!stringRef.startsWith('file:')) {
            return [stringRef];
        }

        const translated = translateFileId(stringRef.slice(5));
        return translated ? [`file:${translated}`] : [];
    });
}

export const cosmosSyncManager = new CosmosSyncManager();
