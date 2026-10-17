import { browser } from '$app/environment';
import { db } from '#lib/db.js';
import {
    createEmptySyncMetadata,
    normalizeSyncMetadata,
    SYNC_METADATA_KEY,
} from '#lib/logic/sync-metadata.js';
import { liveQuery } from 'dexie';
import { readable } from 'svelte/store';

export const syncMetadata = readable(createEmptySyncMetadata(), (set) => {
    if (!browser) {
        return;
    }

    const subscription = liveQuery(() => db.settings.get(SYNC_METADATA_KEY)).subscribe((value) => {
        set(normalizeSyncMetadata(value));
    });

    return () => subscription.unsubscribe();
});
