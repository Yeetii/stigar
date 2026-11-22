import { browser } from '$app/environment';
import { writable } from 'svelte/store';
import { config } from '#lib/config.js';
import { db } from '#lib/db.js';
import { isUserSyncSettingKey, SYNC_METADATA_KEY } from '#lib/logic/sync-metadata.js';

export type UserStravaSyncStatus = {
    totalActivitiesOnStrava: number | null;
    syncedActivities: number;
    processedActivities: {
        summitedPeaks: number;
        visitedPaths: number;
        visitedAreas: number;
    };
    updatedAtUtc: string | null;
};

export type UserFoundTotals = {
    summitedPeaks: number;
    visitedPaths: number;
    visitedAreas: number;
};

export type UserProfile = {
    userId: string | null;
    username: string | null;
    firstName: string | null;
    lastName: string | null;
    syncStatus?: UserStravaSyncStatus | null;
    foundTotals?: UserFoundTotals | null;
};

type UserProfileResponse = {
    userId?: string | null;
    username?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    syncStatus?: UserStravaSyncStatus | null;
    foundTotals?: UserFoundTotals | null;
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

const USER_PROFILE_KEY = 'userProfile';

function loadStoredProfile(): UserProfile | null {
    if (!browser) return null;
    try {
        const stored = localStorage.getItem(USER_PROFILE_KEY);
        return stored ? (JSON.parse(stored) as UserProfile) : null;
    } catch {
        return null;
    }
}

function normalizeUserProfile(value: UserProfileResponse | null | undefined): UserProfile | null {
    if (!value) return null;

    return {
        userId: value.userId ?? null,
        username: value.username ?? null,
        firstName: value.firstName ?? null,
        lastName: value.lastName ?? null,
        syncStatus: value.syncStatus
            ? {
                  totalActivitiesOnStrava: value.syncStatus.totalActivitiesOnStrava ?? null,
                  syncedActivities: value.syncStatus.syncedActivities ?? 0,
                  processedActivities: {
                      summitedPeaks: value.syncStatus.processedActivities?.summitedPeaks ?? 0,
                      visitedPaths: value.syncStatus.processedActivities?.visitedPaths ?? 0,
                      visitedAreas: value.syncStatus.processedActivities?.visitedAreas ?? 0,
                  },
                  updatedAtUtc: value.syncStatus.updatedAtUtc ?? null,
              }
            : null,
        foundTotals: value.foundTotals
            ? {
                  summitedPeaks: value.foundTotals.summitedPeaks ?? 0,
                  visitedPaths: value.foundTotals.visitedPaths ?? 0,
                  visitedAreas: value.foundTotals.visitedAreas ?? 0,
              }
            : null,
    };
}

function createUserProfileStore() {
    const { subscribe, set } = writable<UserProfile | null>(loadStoredProfile());

    return {
        subscribe,
        set(value: UserProfile | null) {
            if (browser) {
                if (value !== null) {
                    localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(value));
                } else {
                    localStorage.removeItem(USER_PROFILE_KEY);
                }
            }
            set(value);
        },
    };
}

export const userProfile = createUserProfileStore();

export async function refreshUserProfile(): Promise<UserProfile | null> {
    if (!browser) {
        return null;
    }

    try {
        const response = await fetch(`${config.apiUrl}user`, {
            method: 'GET',
            credentials: 'include',
        });

        if (response.status === 401) {
            userProfile.set(null);
            activeSession.set(false);
            return null;
        }

        if (!response.ok) {
            throw new Error(`Failed to fetch current user: ${response.status}`);
        }

        const data = normalizeUserProfile((await response.json()) as UserProfileResponse);
        userProfile.set(data);
        activeSession.set(true);
        return data;
    } catch {
        return null;
    }
}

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

export async function deleteAccount(): Promise<{ success: boolean }> {
    let success = false;
    try {
        const response = await fetch(`${config.apiUrl}account`, {
            method: 'DELETE',
            credentials: 'include',
        });
        success = response.ok;
    } catch {
        success = false;
    }

    if (success) {
        activeSession.set(false);
        userProfile.set(null);
        await clearSyncedLocalData();
    }
    return { success };
}
