import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({
    browser: true,
}));

vi.mock('#lib/config.js', () => ({
    config: {
        apiUrl: 'http://localhost:7071/api/',
    },
}));

function createLocalStorageStub(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
        clear: () => void store.clear(),
        get length() {
            return store.size;
        },
        key: (index: number) => [...store.keys()][index] ?? null,
    } as Storage;
}

const rawActivity = (activityId: string) => ({
    activityId,
    activityName: `Activity ${activityId}`,
    startDateLocal: '2026-12-01T08:00:00',
    summaryPolyline: null,
    processingStatus: null,
    sportType: 'Run',
    distance: 1000,
    movingTime: 600,
    totalElevationGain: null,
    newDiscoveries: { peaks: [], paths: [], areas: [] },
});

const statusesResponse = (ids: string[]) =>
    new Response(JSON.stringify(ids.map(rawActivity)), { status: 200 });

const geometryResponse = () =>
    new Response(
        JSON.stringify({
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: [
                    [10.0, 60.0],
                    [10.1, 60.1],
                ],
            },
        }),
        { status: 200 }
    );

beforeEach(() => {
    vi.stubGlobal('localStorage', createLocalStorageStub());
});

afterEach(() => {
    vi.unstubAllGlobals();
});

/** Fresh module state per test (the store keeps in-flight/prefetch guards). */
async function importStore() {
    vi.resetModules();
    return await import('./recent-activities-store');
}

describe('computeUnviewedCount', () => {
    it('counts every activity as unviewed with an empty viewed set', async () => {
        const { computeUnviewedCount } = await importStore();
        const activities = [rawActivity('1'), rawActivity('2'), rawActivity('3')];

        expect(computeUnviewedCount(activities, [])).toBe(3);
    });

    it('counts only activities outside the viewed set', async () => {
        const { computeUnviewedCount } = await importStore();
        const activities = [rawActivity('1'), rawActivity('2'), rawActivity('3')];

        expect(computeUnviewedCount(activities, ['1', '3'])).toBe(1);
        expect(computeUnviewedCount(activities, ['1', '2', '3'])).toBe(0);
    });

    it('ignores viewed ids that are not in the listed activities', async () => {
        const { computeUnviewedCount } = await importStore();

        expect(computeUnviewedCount([rawActivity('1')], ['9', '10'])).toBe(1);
    });
});

describe('mergeViewedIds', () => {
    it('dedupes and puts incoming ids first', async () => {
        const { mergeViewedIds } = await importStore();

        expect(mergeViewedIds(['a', 'b'], ['b', 'c'])).toEqual(['b', 'c', 'a']);
    });

    it('caps the set at 200 ids, keeping the most recent', async () => {
        const { mergeViewedIds } = await importStore();
        const existing = Array.from({ length: 180 }, (_, i) => `old-${i}`);
        const incoming = Array.from({ length: 40 }, (_, i) => `new-${i}`);

        const merged = mergeViewedIds(existing, incoming);

        expect(merged).toHaveLength(200);
        // Incoming (newest) ids survive; the tail of the old ids is dropped.
        expect(merged.slice(0, 40)).toEqual(incoming);
        expect(merged).not.toContain('old-179');
    });
});

describe('recentActivitiesStore prefetch/refresh', () => {
    it('prefetches once and renders the list from the shared store', async () => {
        const fetchMock = vi.fn(async () => statusesResponse(['1', '2']));
        vi.stubGlobal('fetch', fetchMock);

        const store = await importStore();
        await store.prefetchRecentActivities();
        await store.prefetchRecentActivities();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        let activities: unknown[] = [];
        store.recentActivities.subscribe((value) => (activities = value))();
        expect(activities).toHaveLength(2);
    });

    it('treats 401 as an empty list with no error state', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(null, { status: 401 }))
        );

        const store = await importStore();
        await store.prefetchRecentActivities();

        let activities: unknown[] = ['stale'];
        store.recentActivities.subscribe((value) => (activities = value))();
        let error: string | null = 'stale';
        store.recentActivitiesError.subscribe((value) => (error = value))();
        expect(activities).toEqual([]);
        expect(error).toBeNull();
    });

    it('stores fetch errors in the error state without throwing', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(null, { status: 500 }))
        );

        const store = await importStore();
        await expect(store.prefetchRecentActivities()).resolves.toBeUndefined();

        let error: string | null = null;
        store.recentActivitiesError.subscribe((value) => (error = value))();
        expect(error).toContain('500');
    });

    it('refreshes the list again after a prefetch', async () => {
        const fetchMock = vi.fn(async () => statusesResponse(['1']));
        vi.stubGlobal('fetch', fetchMock);

        const store = await importStore();
        await store.prefetchRecentActivities();
        await store.refreshRecentActivities();

        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});

describe('viewed tracking and unviewed badge count', () => {
    it('seeds the viewed set on first run so the badge starts at 0', async () => {
        const fetchMock = vi.fn(async () => statusesResponse(['1', '2']));
        vi.stubGlobal('fetch', fetchMock);

        const store = await importStore();
        await store.prefetchRecentActivities();

        let count = -1;
        store.unviewedCount.subscribe((value) => (count = value))();
        expect(count).toBe(0);

        const stored = localStorage.getItem('recentActivitiesViewed');
        expect(stored).not.toBeNull();
        expect(JSON.parse(stored as string)).toEqual(['1', '2']);
    });

    it('only later-arriving activities count as unviewed', async () => {
        let ids = ['1', '2'];
        const fetchMock = vi.fn(async () => statusesResponse(ids));
        vi.stubGlobal('fetch', fetchMock);

        const store = await importStore();
        await store.prefetchRecentActivities();

        ids = ['1', '2', '3'];
        await store.refreshRecentActivities();

        let count = -1;
        store.unviewedCount.subscribe((value) => (count = value))();
        expect(count).toBe(1);
    });

    it('marks the listed activities as viewed when the modal opens', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => statusesResponse(['1', '2']))
        );

        const store = await importStore();
        await store.prefetchRecentActivities();

        store.markActivitiesViewed(getStoreList(store));

        expect(JSON.parse(localStorage.getItem('recentActivitiesViewed') as string)).toEqual([
            '1',
            '2',
        ]);
    });

    it('tolerates malformed persisted JSON by starting empty', async () => {
        localStorage.setItem('recentActivitiesViewed', '{not json');
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => statusesResponse(['1', '2']))
        );

        const store = await importStore();
        await store.prefetchRecentActivities();

        // No first-run seeding for a corrupted (but existing) entry: all listed
        // activities count as unviewed until the modal is opened.
        let count = -1;
        store.unviewedCount.subscribe((value) => (count = value))();
        expect(count).toBe(2);
    });

    it('caps the persisted viewed set at 200 ids', async () => {
        const store = await importStore();

        const first = Array.from({ length: 150 }, (_, i) => rawActivity(`a-${i}`));
        store.markActivitiesViewed(first);
        const second = Array.from({ length: 100 }, (_, i) => rawActivity(`b-${i}`));
        store.markActivitiesViewed(second);

        const stored: string[] = JSON.parse(
            localStorage.getItem('recentActivitiesViewed') as string
        );
        expect(stored).toHaveLength(200);
        // All incoming ids survive; the tail of the old ids is dropped.
        expect(stored.slice(0, 100)).toEqual(second.map((a) => a.activityId));
        expect(stored).not.toContain('a-149');
    });
});

describe('selectedActivity', () => {
    it('loads an activity geometry onto the map', async () => {
        const fetchMock = vi.fn(async (input: string | URL | Request) =>
            String(input).includes('/activities/7') ? geometryResponse() : statusesResponse(['7'])
        );
        vi.stubGlobal('fetch', fetchMock);

        const store = await importStore();
        await store.prefetchRecentActivities();

        const listed = getStoreList(store);
        await store.loadActivityOnMap(listed[0]);

        const selected = getStoreSelection(store);
        expect(selected?.activity.activityId).toBe('7');
        expect(selected?.coordinates).toEqual([
            [10.0, 60.0],
            [10.1, 60.1],
        ]);
        expect(fetchMock).toHaveBeenCalledWith(
            'http://localhost:7071/api/activities/7',
            expect.objectContaining({ credentials: expect.any(String) })
        );
    });

    it('propagates geometry fetch failures and keeps the selection null', async () => {
        const fetchMock = vi.fn(async (input: string | URL | Request) =>
            String(input).includes('/activities/7')
                ? new Response(null, { status: 404 })
                : statusesResponse(['7'])
        );
        vi.stubGlobal('fetch', fetchMock);

        const store = await importStore();
        await store.prefetchRecentActivities();

        const listed = getStoreList(store);
        await expect(store.loadActivityOnMap(listed[0])).rejects.toThrow('404');

        expect(getStoreSelection(store)).toBeNull();
    });

    it('clears the selection', async () => {
        const fetchMock = vi.fn(async (input: string | URL | Request) =>
            String(input).includes('/activities/7') ? geometryResponse() : statusesResponse(['7'])
        );
        vi.stubGlobal('fetch', fetchMock);
        const store = await importStore();
        await store.prefetchRecentActivities();

        await store.loadActivityOnMap(getStoreList(store)[0]);
        store.clearSelectedActivity();

        expect(getStoreSelection(store)).toBeNull();
    });
});

type StoreModule = Awaited<ReturnType<typeof importStore>>;

function getStoreList(store: StoreModule): { activityId: string }[] {
    let listed: { activityId: string }[] = [];
    store.recentActivities.subscribe((value) => (listed = value))();
    return listed;
}

function getStoreSelection(store: StoreModule): {
    activity: { activityId: string };
    coordinates: [number, number][];
} | null {
    let selected: {
        activity: { activityId: string };
        coordinates: [number, number][];
    } | null = null;
    store.selectedActivity.subscribe((value) => (selected = value))();
    return selected;
}
