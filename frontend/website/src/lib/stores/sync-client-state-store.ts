import { browser } from '$app/environment';
import { db } from '#lib/db.js';
import {
    normalizeSyncClientState,
    SYNC_CLIENT_STATE_KEY,
    type SyncClientState,
} from '#lib/logic/sync-client-state.js';
import { liveQuery } from 'dexie';
import { readable } from 'svelte/store';

export const syncClientState = readable<SyncClientState | null>(null, (set) => {
    if (!browser) {
        return;
    }

    const subscription = liveQuery(() => db.settings.get(SYNC_CLIENT_STATE_KEY)).subscribe(
        (value) => {
            set(normalizeSyncClientState(value));
        }
    );

    return () => subscription.unsubscribe();
});
