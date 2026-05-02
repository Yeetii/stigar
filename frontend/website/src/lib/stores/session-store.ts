import { browser } from '$app/environment';
import { writable } from 'svelte/store';
import { config } from '$lib/config';
import { db } from '$lib/db';
import { isUserSyncSettingKey, SYNC_METADATA_KEY } from '$lib/logic/sync-metadata';

export type UserProfile = {
    username: string | null;
    firstName: string | null;
    lastName: string | null;
};

function hasSessionCookie() {
    return document.cookie.split('; ').some((row) => row.startsWith('session='));
}

async function hasBackendSession(): Promise<boolean> {
    try {
        const response = await fetch(`${config.apiUrl}summitedPeaks`, {
            method: 'GET',
            credentials: 'include',
        });

        return response.ok;
    } catch {
        return false;
    }
}

function createSessionStore() {
    const { subscribe, set } = writable<boolean>(browser ? hasSessionCookie() : false);

    return {
        subscribe,
        set,
        async refresh() {
            if (!browser) {
                return;
            }

            if (hasSessionCookie()) {
                set(true);
                return;
            }

            set(await hasBackendSession());
        },
    };
}

export const activeSession = createSessionStore();

export function refreshActiveSession() {
    return activeSession.refresh();
}

export const userProfile = writable<UserProfile | null>(null);

async function clearSyncedLocalData(): Promise<void> {
    await db.transaction('rw', db.fileids, db.files, db.patches, db.settings, async () => {
        await db.fileids.clear();
        await db.files.clear();
        await db.patches.clear();

        const settingKeys = (await db.settings.toCollection().keys()) as string[];
        const keysToDelete = settingKeys.filter(
            (key) => isUserSyncSettingKey(key) || key === SYNC_METADATA_KEY
        );
        await db.settings.bulkDelete(keysToDelete);
    });
}

export async function logout(): Promise<void> {
    try {
        await fetch(`${config.apiUrl}logout`, { method: 'POST', credentials: 'include' });
    } catch {
        // best-effort
    }
    activeSession.set(false);
    userProfile.set(null);
    await clearSyncedLocalData();
}

export async function deleteAccount(): Promise<void> {
    try {
        await fetch(`${config.apiUrl}account`, { method: 'DELETE', credentials: 'include' });
    } catch {
        // best-effort
    }
    activeSession.set(false);
    userProfile.set(null);
    await clearSyncedLocalData();
}
