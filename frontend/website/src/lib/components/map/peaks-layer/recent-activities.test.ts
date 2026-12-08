import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/config.js', () => ({
    config: {
        apiUrl: 'http://localhost:7071/api/',
    },
}));

import {
    discoveryChips,
    fetchRecentActivities,
    formatDistance,
    formatElevation,
    formatMovingTime,
    normalizeRecentActivity,
    stageState,
    STAGE_STATE_LABELS,
    type NewDiscoveries,
} from './recent-activities';

describe('recent-activities', () => {
    it('normalizes a legacy backend payload without the new fields', () => {
        const normalized = normalizeRecentActivity({
            activityId: '12345',
            activityName: 'Morning Run',
            startDateLocal: '2026-12-01T08:00:00',
            summaryPolyline: '_p~iF~ps|U',
            processingStatus: {
                summitedPeaksDoneAtUtc: '2026-12-01T09:00:00Z',
                visitedPathsDoneAtUtc: null,
                visitedAreasDoneAtUtc: null,
            },
        });

        expect(normalized).toEqual({
            activityId: '12345',
            activityName: 'Morning Run',
            startDateLocal: '2026-12-01T08:00:00',
            summaryPolyline: '_p~iF~ps|U',
            processingStatus: {
                summitedPeaksDoneAtUtc: '2026-12-01T09:00:00Z',
                visitedPathsDoneAtUtc: null,
                visitedAreasDoneAtUtc: null,
            },
            sportType: null,
            distance: null,
            movingTime: null,
            totalElevationGain: null,
            newDiscoveries: { peaks: [], paths: [], areas: [] },
        });
    });

    it('normalizes a full payload with the extension fields', () => {
        const normalized = normalizeRecentActivity({
            activityId: '12345',
            activityName: 'Mountain run',
            startDateLocal: '2026-12-01T08:00:00',
            summaryPolyline: null,
            processingStatus: null,
            sportType: 'TrailRun',
            distance: 21500.0,
            movingTime: 5400,
            totalElevationGain: 850.0,
            newDiscoveries: {
                peaks: [{ name: 'Galdhøpiggen', elevation: 2469 }],
                paths: [{ name: null }],
                areas: [{ name: 'Sarek', areaType: 'protected_area' }],
            },
        });

        expect(normalized?.sportType).toBe('TrailRun');
        expect(normalized?.distance).toBe(21500);
        expect(normalized?.movingTime).toBe(5400);
        expect(normalized?.totalElevationGain).toBe(850);
        expect(normalized?.newDiscoveries.areas[0]?.areaType).toBe('protected_area');
        expect(normalized?.newDiscoveries.paths).toEqual([{ name: null }]);
    });

    it('never crashes on malformed payloads', () => {
        expect(normalizeRecentActivity(null)).toBeNull();
        expect(normalizeRecentActivity('nope')).toBeNull();
        expect(normalizeRecentActivity({})).toBeNull();
        expect(normalizeRecentActivity({ activityId: 42 })).toBeNull();

        const weird = normalizeRecentActivity({
            activityId: 'a',
            distance: 'not-a-number',
            movingTime: null,
            totalElevationGain: true,
            sportType: 7,
            newDiscoveries: 'nope',
            processingStatus: 'nope',
        });
        expect(weird?.distance).toBeNull();
        expect(weird?.totalElevationGain).toBeNull();
        expect(weird?.sportType).toBeNull();
        expect(weird?.newDiscoveries).toEqual({ peaks: [], paths: [], areas: [] });
        expect(weird?.processingStatus).toBeNull();
    });

    it('formats distance in km with one decimal, null-safe', () => {
        expect(formatDistance(21500)).toBe('21.5 km');
        expect(formatDistance(850)).toBe('0.8 km'); // 0.85 km rounds down through float repr        expect(formatDistance(0)).toBe('0.0 km');
        expect(formatDistance(null)).toBe('—');
        expect(formatDistance(undefined)).toBe('—');
    });

    it('formats moving time below one hour as minutes', () => {
        expect(formatMovingTime(2700)).toBe('45 min');
        expect(formatMovingTime(300)).toBe('5 min');
        expect(formatMovingTime(0)).toBe('0 min');
    });

    it('formats moving time of one hour and above as hours and minutes', () => {
        expect(formatMovingTime(5400)).toBe('1 h 30 min');
        expect(formatMovingTime(3600)).toBe('1 h');
        expect(formatMovingTime(90000)).toBe('25 h');
        expect(formatMovingTime(5550)).toBe('1 h 33 min');
        expect(formatMovingTime(null)).toBe('—');
    });

    it('formats elevation in whole metres, null-safe', () => {
        expect(formatElevation(850)).toBe('850 m');
        expect(formatElevation(849.6)).toBe('850 m');
        expect(formatElevation(null)).toBe('—');
        expect(formatElevation(undefined)).toBe('—');
    });

    it('derives pending when no stage timestamp is present', () => {
        expect(stageState(null, 'peaks')).toBe('pending');
        expect(stageState({}, 'peaks')).toBe('pending');
        expect(stageState({ visitedPathsEpoch: 0 }, 'paths')).toBe('pending');
        expect(stageState({ summitedPeaksDoneAtUtc: null }, 'peaks')).toBe('pending');
        expect(stageState({ summitedPeaksDoneAtUtc: '' }, 'peaks')).toBe('pending');
    });

    it('derives done from the stage done timestamps', () => {
        expect(stageState({ summitedPeaksDoneAtUtc: '2026-12-01T09:00:00Z' }, 'peaks')).toBe(
            'done'
        );
        expect(stageState({ visitedPathsDoneAtUtc: '2026-12-01T09:00:00Z' }, 'paths')).toBe('done');
        expect(stageState({ visitedAreasDoneAtUtc: '2026-12-01T09:00:00Z' }, 'areas')).toBe('done');
    });

    it('derives richer states from optional backend fields, defensively', () => {
        expect(stageState({ sportTypeExcluded: true }, 'peaks')).toBe('excluded');
        expect(stageState({ enqueuedAtUtc: '2026-12-01T09:00:00Z' }, 'areas')).toBe('queued');
        expect(stageState({ summitedPeaksEpoch: 12345 }, 'peaks')).toBe('processing');
    });

    it('prefers done over the other states', () => {
        const status = {
            summitedPeaksDoneAtUtc: '2026-12-01T09:00:00Z',
            sportTypeExcluded: true,
            enqueuedAtUtc: '2026-12-01T08:00:00Z',
            summitedPeaksEpoch: 1,
        };
        expect(stageState(status, 'peaks')).toBe('done');
    });

    it('gives every stage state a stable label', () => {
        expect(STAGE_STATE_LABELS.done).toBe('done');
        expect(STAGE_STATE_LABELS.pending).toBe('pending');
        expect(STAGE_STATE_LABELS.queued).toBe('queued');
        expect(STAGE_STATE_LABELS.processing).toBe('processing');
        expect(STAGE_STATE_LABELS.excluded).toBe('excluded');
    });

    it('derives discovery chips with counts and display names', () => {
        const discoveries: NewDiscoveries = {
            peaks: [
                { name: 'Galdhøpiggen', elevation: 2469 },
                { name: null, elevation: null },
            ],
            paths: [{ name: 'Kungsleden' }],
            areas: [
                { name: 'Sarek', areaType: 'protected_area' },
                { name: 'Sweden', areaType: 'country' },
                { name: 'Norrbotten', areaType: 'region' },
            ],
        };

        expect(discoveryChips(discoveries)).toEqual([
            {
                label: '+2 peaks',
                names: ['Galdhøpiggen (2469 m)', 'Unnamed peak'],
            },
            { label: '+1 path', names: ['Kungsleden'] },
            {
                label: '+3 areas',
                names: ['Sarek', 'Sweden', 'Norrbotten'],
            },
        ]);
    });

    it('returns no discovery chips when everything is empty', () => {
        expect(discoveryChips({ peaks: [], paths: [], areas: [] })).toEqual([]);
        expect(discoveryChips(null)).toEqual([]);
        expect(discoveryChips(undefined)).toEqual([]);
    });

    it('fetches recent activities and normalizes the response', async () => {
        const fetchMock = vi.fn(
            async () =>
                new Response(
                    JSON.stringify([
                        {
                            activityId: '1',
                            activityName: 'Run',
                            startDateLocal: '2026-12-01T08:00:00',
                            processingStatus: null,
                            distance: 10000,
                        },
                        { activityName: 'no id, dropped' },
                    ]),
                    { status: 200 }
                )
        );
        vi.stubGlobal('fetch', fetchMock);

        const activities = await fetchRecentActivities();

        expect(fetchMock).toHaveBeenCalledWith(
            'http://localhost:7071/api/activityStatuses?limit=20',
            expect.objectContaining({ credentials: expect.any(String) })
        );
        expect(activities).toHaveLength(1);
        expect(activities[0]?.activityId).toBe('1');
        expect(activities[0]?.distance).toBe(10000);
        expect(activities[0]?.movingTime).toBeNull();
    });

    it('treats 401 as an empty list, not an error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(null, { status: 401 }))
        );

        expect(await fetchRecentActivities()).toEqual([]);
    });

    it('throws on other non-ok responses with the status', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(null, { status: 500 }))
        );

        await expect(fetchRecentActivities()).rejects.toThrow('500');
    });
});
