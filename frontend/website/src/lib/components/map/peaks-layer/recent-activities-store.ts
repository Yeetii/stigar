import { browser } from '$app/environment';
import { get, writable } from 'svelte/store';
import {
    fetchActivityGeometry,
    fetchRecentActivities,
    type RecentActivity,
} from './recent-activities';

/** localStorage key for the persisted viewed-activity-id set (session-store style). */
const VIEWED_ACTIVITIES_KEY = 'recentActivitiesViewed';

/** Cap for the persisted viewed ids; keeps the localStorage entry bounded. */
const MAX_VIEWED_IDS = 200;

export type SelectedActivity = {
    activity: RecentActivity;
    /** [lon, lat] pairs of the activity's full-detail geometry. */
    coordinates: [number, number][];
};

/** Shared recent-activities list, fetched on app load and refreshed while the modal is open. */
export const recentActivities = writable<RecentActivity[]>([]);
/** True while a fetch is in flight and the list is still empty (modal loading state). */
export const recentActivitiesLoading = writable(false);
/** Last fetch error the modal can surface on open with a Retry; null on success/401. */
export const recentActivitiesError = writable<string | null>(null);
/** Number of listed activities the user has not yet viewed (badge count). */
export const unviewedCount = writable(0);
/** The activity currently loaded onto the map, or null. */
export const selectedActivity = writable<SelectedActivity | null>(null);

/**
 * Number of listed activities whose id is not in the viewed set. Pure so tests
 * can pin the semantics (including first-run seeding, which makes it 0).
 */
export function computeUnviewedCount(
    activities: RecentActivity[],
    viewedIds: Iterable<string>
): number {
    const viewed = viewedIds instanceof Set ? viewedIds : new Set(viewedIds);
    return activities.filter((activity) => !viewed.has(activity.activityId)).length;
}

/**
 * Merges viewed ids: incoming (newest) first, deduped, capped. Pure for tests.
 */
export function mergeViewedIds(
    existing: string[],
    incoming: string[],
    cap: number = MAX_VIEWED_IDS
): string[] {
    return [...new Set([...incoming, ...existing])].slice(0, cap);
}

/**
 * Reads the persisted viewed ids. Returns null on first run (no entry yet) so
 * the caller can seed; malformed JSON degrades to an empty set.
 */
function loadPersistedViewedIds(): string[] | null {
    if (!browser) {
        return null;
    }

    let stored: string | null;
    try {
        stored = localStorage.getItem(VIEWED_ACTIVITIES_KEY);
    } catch {
        return [];
    }

    if (stored === null) {
        return null;
    }

    try {
        const parsed: unknown = JSON.parse(stored);
        if (!Array.isArray(parsed)) {
            return [];
        }
        return parsed
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
            .slice(0, MAX_VIEWED_IDS);
    } catch {
        return [];
    }
}

function persistViewedIds(ids: string[]): void {
    if (!browser) {
        return;
    }
    try {
        localStorage.setItem(VIEWED_ACTIVITIES_KEY, JSON.stringify(ids));
    } catch {
        // Storage may be unavailable (private mode); the badge just does not persist.
    }
}

let viewedIds: string[] | null = null;
let hasPersistedViewedState = false;
let prefetched = false;
let refreshInFlight: Promise<void> | null = null;

function ensureViewedIdsLoaded(): void {
    if (viewedIds === null) {
        const persisted = loadPersistedViewedIds();
        if (persisted === null) {
            viewedIds = [];
            hasPersistedViewedState = false;
        } else {
            viewedIds = persisted;
            hasPersistedViewedState = true;
        }
    }
}

function recomputeUnviewed(activities: RecentActivity[]): void {
    ensureViewedIdsLoaded();
    unviewedCount.set(computeUnviewedCount(activities, viewedIds as string[]));
}

function maybeSeedFirstRun(activities: RecentActivity[]): void {
    ensureViewedIdsLoaded();
    if (hasPersistedViewedState) {
        return;
    }

    // First run with no persisted state: seed the viewed set with the currently
    // listed activities so the badge starts at 0 for existing users; only
    // later-arriving activities count as unviewed.
    viewedIds = mergeViewedIds(
        [],
        activities.map((activity) => activity.activityId)
    );
    hasPersistedViewedState = true;
    persistViewedIds(viewedIds);
}

async function runFetch(): Promise<void> {
    // Spinner only while there is nothing to render yet; once cached, refresh
    // happens in the background.
    if (get(recentActivities).length === 0) {
        recentActivitiesLoading.set(true);
    }

    try {
        const activities = await fetchRecentActivities();
        recentActivities.set(activities);
        maybeSeedFirstRun(activities);
        recomputeUnviewed(activities);
        recentActivitiesError.set(null);
    } catch (cause) {
        // Swallowed into the error state; the modal surfaces it with a Retry.
        // 401 already resolved to an empty list inside fetchRecentActivities.
        recentActivitiesError.set(
            cause instanceof Error ? cause.message : 'Failed to load recent activities.'
        );
    } finally {
        recentActivitiesLoading.set(false);
    }
}

function sharedFetch(): Promise<void> {
    if (refreshInFlight) {
        return refreshInFlight;
    }
    refreshInFlight = runFetch().finally(() => {
        refreshInFlight = null;
    });
    return refreshInFlight;
}

/**
 * Fetches the list once on app load (called from the button when signed in).
 * 401 resolves to an empty list; other failures only set the error state.
 */
export async function prefetchRecentActivities(): Promise<void> {
    if (prefetched) {
        return;
    }
    prefetched = true;
    await sharedFetch();
}

/**
 * Re-fetches the list and updates the store (modal open + poll cycle).
 */
export async function refreshRecentActivities(): Promise<void> {
    await sharedFetch();
}

/**
 * Marks the currently listed activities as viewed (iMessage-style: opening the
 * modal with data loaded clears the badge) and persists the set.
 */
export function markActivitiesViewed(activities: RecentActivity[]): void {
    if (activities.length === 0) {
        return;
    }

    ensureViewedIdsLoaded();
    viewedIds = mergeViewedIds(
        viewedIds as string[],
        activities.map((a) => a.activityId)
    );
    hasPersistedViewedState = true;
    persistViewedIds(viewedIds);
    recomputeUnviewed(activities);
}

/**
 * Loads an activity's geometry onto the map via `GET /activities/{id}`.
 * Rejects on fetch/parse failure (the modal toasts); on success sets
 * `selectedActivity`, replacing any previous selection.
 */
export async function loadActivityOnMap(activity: RecentActivity): Promise<void> {
    const coordinates = await fetchActivityGeometry(activity.activityId);
    selectedActivity.set({ activity, coordinates });
}

/** Clears the activity loaded onto the map (popup close). */
export function clearSelectedActivity(): void {
    selectedActivity.set(null);
}
