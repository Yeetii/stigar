import { db, type Database } from '#lib/db.js';
import { liveQuery } from 'dexie';
import type { GPXFile } from 'gpx';
import { applyPatches, produceWithPatches, type Patch, type WritableDraft } from 'immer';
import { GPXFileStateCollectionObserver, fileStateCollection } from '#lib/logic/file-state.js';
import {
    derived,
    get,
    writable,
    type Readable,
    type Unsubscriber,
    type Writable,
} from 'svelte/store';
import { selection } from '#lib/logic/selection.js';
import {
    getFileSyncKey,
    isSyncMetadataSuppressed,
    markFilesUpdatedBySyncKey,
} from '#lib/logic/sync-metadata.js';

const MAX_PATCHES = 100;

export class FileActionManager {
    private _db: Database;
    private _files: Map<string, GPXFile>;
    private _fileSubscriptions: Map<string, Unsubscriber>;
    private _fileStateCollectionObserver: GPXFileStateCollectionObserver;
    private _pendingPatchWrite: Promise<void>;
    private _patchIndex: Writable<number>;
    private _patchMinIndex: Writable<number>;
    private _patchMaxIndex: Writable<number>;
    private _canUndo: Readable<boolean>;
    private _canRedo: Readable<boolean>;

    constructor(db: Database) {
        this._db = db;
        this._files = new Map();
        this._fileSubscriptions = new Map();
        this._fileStateCollectionObserver = new GPXFileStateCollectionObserver(
            (newFiles) => {
                newFiles.forEach((fileState, fileId) => {
                    this._fileSubscriptions.set(
                        fileId,
                        fileState.subscribe((fileWithStatistics) => {
                            if (fileWithStatistics) {
                                this._files.set(fileId, fileWithStatistics.file);
                            }
                        })
                    );
                });
            },
            (fileId) => {
                let unsubscribe = this._fileSubscriptions.get(fileId);
                if (unsubscribe) {
                    unsubscribe();
                    this._fileSubscriptions.delete(fileId);
                }
                this._files.delete(fileId);
            },
            () => {
                this._fileSubscriptions.forEach((unsubscribe) => unsubscribe());
                this._fileSubscriptions.clear();
                this._files.clear();
            }
        );

        this._pendingPatchWrite = Promise.resolve();
        this._patchIndex = writable(-1);
        this._patchMinIndex = writable(0);
        this._patchMaxIndex = writable(0);

        liveQuery(() => db.settings.get('patchIndex')).subscribe((value) => {
            if (value !== undefined) {
                this._patchIndex.set(value);
            }
        });
        liveQuery(() =>
            (db.patches.orderBy(':id').keys() as Promise<number[]>).then((keys) => {
                if (keys.length === 0) {
                    return { min: 0, max: 0 };
                } else {
                    return { min: keys[0], max: keys[keys.length - 1] + 1 };
                }
            })
        ).subscribe((value) => {
            this._patchMinIndex.set(value.min);
            this._patchMaxIndex.set(value.max);
        });

        this._canUndo = derived(
            [this._patchIndex, this._patchMinIndex],
            ([$patchIndex, $patchMinIndex]) => {
                return $patchIndex >= $patchMinIndex;
            }
        );
        this._canRedo = derived(
            [this._patchIndex, this._patchMaxIndex],
            ([$patchIndex, $patchMaxIndex]) => {
                return $patchIndex < $patchMaxIndex - 1;
            }
        );
    }

    get canUndo(): Readable<boolean> {
        return this._canUndo;
    }

    get canRedo(): Readable<boolean> {
        return this._canRedo;
    }

    async undo() {
        if (get(this.canUndo)) {
            await this._pendingPatchWrite;
            const patchIndex = get(this._patchIndex);
            const patch = await this._db.patches.get(patchIndex);
            if (patch) {
                this.apply(patch.inversePatch);
                this._patchIndex.set(patchIndex - 1);
                await this._db.settings.put(patchIndex - 1, 'patchIndex');
            }
        }
    }

    async redo() {
        if (get(this.canRedo)) {
            await this._pendingPatchWrite;
            const patchIndex = get(this._patchIndex) + 1;
            const patch = await this._db.patches.get(patchIndex);
            if (patch) {
                this.apply(patch.patch);
                this._patchIndex.set(patchIndex);
                await this._db.settings.put(patchIndex, 'patchIndex');
            }
        }
    }

    apply(patch: Patch[]) {
        const previousFiles = this._files;
        let newFiles = applyPatches(this._files, patch);
        this._files = new Map(newFiles);
        return this.commitFileStateChange(previousFiles, newFiles, patch);
    }

    commitFileStateChange(
        previousFiles: ReadonlyMap<string, GPXFile>,
        newFiles: ReadonlyMap<string, GPXFile>,
        patch: Patch[]
    ) {
        let newFileIds: string[] = [],
            updatedFileIds: string[] = [],
            deletedFileIds: string[] = [];

        for (const p of patch) {
            const id = p.path[0] as string;
            if (newFiles.has(id)) {
                if (p.op === 'add') {
                    newFileIds.push(id);
                } else {
                    updatedFileIds.push(id);
                }
            } else {
                deletedFileIds.push(id);
            }
        }
        // Deduplicate (a single applyGlobal can touch the same ID multiple times)
        newFileIds = Array.from(new Set(newFileIds));
        updatedFileIds = Array.from(new Set(updatedFileIds));
        deletedFileIds = Array.from(new Set(deletedFileIds));

        const allChangedFileIds = [...newFileIds, ...updatedFileIds];
        let changedFiles = allChangedFileIds
            .map((id) => newFiles.get(id))
            .filter((file) => file !== undefined) as GPXFile[];
        const changedFileIds = changedFiles.map((file) => file._data.id);
        const newFileIdsForDb = newFileIds.filter((id) => changedFileIds.includes(id));

        // Resolve duplicate sync keys: when a newly-added file shares a sync key with an
        // existing file, assign it a fresh syncId before writing to DB so both files get
        // independent sync entries. The in-memory frozen copy is left as-is; the Dexie
        // liveQuery will refresh it from the patched DB row.
        const syncKeyOwner = new Map<string, string>(); // syncKey -> localId
        for (const [localId, file] of newFiles) {
            const sk = getFileSyncKey(file);
            if (sk.length > 0 && !syncKeyOwner.has(sk)) {
                syncKeyOwner.set(sk, localId);
            }
        }
        const newFileIdSet = new Set(newFileIds);
        const filesForDb: GPXFile[] = changedFiles.map((file) => {
            const localId = file._data.id;
            const syncKey = getFileSyncKey(file);
            const owner = syncKeyOwner.get(syncKey);
            if (newFileIdSet.has(localId) && owner !== undefined && owner !== localId) {
                const newSyncId = crypto.randomUUID();
                console.warn(
                    `[sync] Duplicate sync key "${syncKey}" on new file "${localId}"` +
                        ` (also owned by "${owner}"). Assigning new syncId "${newSyncId}".`
                );
                return { ...file, _data: { ...(file as any)._data, syncId: newSyncId } } as GPXFile;
            }
            return file;
        });
        const updatedSyncKeys = filesForDb.map((file) => getFileSyncKey(file));

        const deletedSyncKeys = deletedFileIds.map((fileId) => {
            const deletedFile = previousFiles.get(fileId);
            return deletedFile ? getFileSyncKey(deletedFile) : fileId;
        });

        selection.updateFiles(changedFiles, deletedFileIds);
        changedFiles.forEach((file) => {
            if (!fileStateCollection.optimisticallyAdd(file._data.id, file, this._db)) {
                fileStateCollection.optimisticallyUpdate(file._data.id, file);
            }
        });
        fileStateCollection.optimisticallyRemove(deletedFileIds);

        // @ts-ignore
        return this._db.transaction(
            'rw',
            this._db.fileids,
            this._db.files,
            this._db.settings,
            async () => {
                // Only write new IDs to db.fileids — updates don't change the ID set and
                // writing db.fileids for updates triggers the liveQuery, which can race
                // with an optimistic removal and temporarily re-add the file to the map.
                if (newFileIdsForDb.length > 0) {
                    await this._db.fileids.bulkPut(newFileIdsForDb, newFileIdsForDb);
                }
                if (changedFileIds.length > 0) {
                    await this._db.files.bulkPut(filesForDb, changedFileIds);
                }
                if (deletedFileIds.length > 0) {
                    await this._db.fileids.bulkDelete(deletedFileIds);
                    await this._db.files.bulkDelete(deletedFileIds);
                }
                if (!isSyncMetadataSuppressed()) {
                    await markFilesUpdatedBySyncKey(this._db, updatedSyncKeys, deletedSyncKeys);
                }
            }
        );
    }

    applyGlobal(callback: (files: Map<string, GPXFile>) => void) {
        const previousFiles = this._files;
        const [newFileCollection, patch, inversePatch] = produceWithPatches(this._files, callback);
        this._files = new Map(newFileCollection);

        this.storePatches(patch, inversePatch);

        return this.commitFileStateChange(previousFiles, newFileCollection, patch);
    }

    applyToFiles(fileIds: string[], callback: (file: WritableDraft<GPXFile>) => void) {
        const previousFiles = this._files;
        const [newFileCollection, patch, inversePatch] = produceWithPatches(
            this._files,
            (draft) => {
                fileIds.forEach((fileId) => {
                    let file = draft.get(fileId);
                    if (file) {
                        callback(file);
                    }
                });
            }
        );
        this._files = new Map(newFileCollection);

        this.storePatches(patch, inversePatch);

        return this.commitFileStateChange(previousFiles, newFileCollection, patch);
    }

    applyToFile(fileId: string, callback: (file: WritableDraft<GPXFile>) => void) {
        return this.applyToFiles([fileId], callback);
    }

    applyEachToFilesAndGlobal(
        fileIds: string[],
        callbacks: ((file: WritableDraft<GPXFile>, context?: any) => void)[],
        globalCallback: (files: Map<string, GPXFile>, context?: any) => void,
        context?: any
    ) {
        const previousFiles = this._files;
        const [newFileCollection, patch, inversePatch] = produceWithPatches(
            this._files,
            (draft) => {
                fileIds.forEach((fileId, index) => {
                    let file = draft.get(fileId);
                    if (file) {
                        callbacks[index](file, context);
                    }
                });
                globalCallback(draft, context);
            }
        );
        this._files = new Map(newFileCollection);

        this.storePatches(patch, inversePatch);

        return this.commitFileStateChange(previousFiles, newFileCollection, patch);
    }

    async storePatches(patch: Patch[], inversePatch: Patch[]) {
        const currentPatchIndex = get(this._patchIndex);
        const currentPatchMinIndex = get(this._patchMinIndex);
        const nextIndex = currentPatchIndex + 1;
        const nextPatchMaxIndex = nextIndex + 1;
        const nextPatchMinIndex = Math.max(
            currentPatchIndex >= currentPatchMinIndex ? currentPatchMinIndex : nextIndex,
            nextIndex - MAX_PATCHES + 1
        );

        this._patchIndex.set(nextIndex);
        this._patchMaxIndex.set(nextPatchMaxIndex);
        this._patchMinIndex.set(nextPatchMinIndex);

        this._pendingPatchWrite = this._pendingPatchWrite.then(() =>
            this._db.transaction('rw', this._db.patches, this._db.settings, async () => {
                await this._db.patches.where(':id').above(currentPatchIndex).delete(); // Delete all patches after the current patch to avoid redoing them
                if (nextPatchMinIndex > currentPatchMinIndex) {
                    await this._db.patches.where(':id').below(nextPatchMinIndex).delete();
                }

                await this._db.patches.put(
                    {
                        patch,
                        inversePatch,
                        index: nextIndex,
                    },
                    nextIndex
                );
                await this._db.settings.put(nextIndex, 'patchIndex');
            })
        );

        await this._pendingPatchWrite;
    }
}

export const fileActionManager = new FileActionManager(db);
