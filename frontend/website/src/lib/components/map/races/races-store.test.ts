import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { buildGPX } from 'gpx';

const {
    applySurfaceMetadataToTrackPoints,
    getElevation,
    toastSuccess,
    toastError,
    refinedRaceCourseGet,
    refinedRaceCoursePut,
    refinedRaceCourseDelete,
    fetchSourceGetBytes,
    pmTilesGetMetadata,
} = vi.hoisted(() => ({
    applySurfaceMetadataToTrackPoints: vi.fn(),
    getElevation: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
    refinedRaceCourseGet: vi.fn(),
    refinedRaceCoursePut: vi.fn(),
    refinedRaceCourseDelete: vi.fn(),
    fetchSourceGetBytes: vi.fn(),
    pmTilesGetMetadata: vi.fn(),
}));

vi.mock('pmtiles', () => ({
    FetchSource: class {
        getBytes(...args: unknown[]) {
            return fetchSourceGetBytes(...args);
        }
    },
    PMTiles: class {
        constructor(public source: unknown) {}
        getMetadata() {
            return pmTilesGetMetadata();
        }
    },
}));

vi.mock('#lib/logic/file-actions.js', () => ({
    applySurfaceMetadataToTrackPoints,
}));

vi.mock('#lib/utils.js', () => ({
    getElevation,
}));

vi.mock('svelte-sonner', () => ({
    toast: {
        success: toastSuccess,
        error: toastError,
    },
}));

vi.mock('#lib/db.js', () => ({
    db: {
        refinedracecourses: {
            get: refinedRaceCourseGet,
            put: refinedRaceCoursePut,
            delete: refinedRaceCourseDelete,
        },
    },
}));

import {
    addElevationToActiveRaceProfile,
    activeRaceProfile,
    buildRaceProfileFile,
    ensureRacesMetadataLoaded,
    getRaceProfileKey,
    getRacesPmTiles,
    racesSourceFeatureCount,
    setActiveRaceProfileSource,
} from './races-store';

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((innerResolve) => {
        resolve = innerResolve;
    });
    return { promise, resolve };
}

async function flushRaceStoreAsyncWork() {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
}

beforeEach(() => {
    refinedRaceCoursePut.mockResolvedValue(undefined);
    refinedRaceCourseDelete.mockResolvedValue(undefined);
});

afterEach(() => {
    setActiveRaceProfileSource(null);
    applySurfaceMetadataToTrackPoints.mockReset();
    getElevation.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
    refinedRaceCourseGet.mockReset();
    refinedRaceCoursePut.mockReset();
    refinedRaceCourseDelete.mockReset();
    fetchSourceGetBytes.mockReset();
    pmTilesGetMetadata.mockReset();
});

describe('races-store', () => {
    it('shares a single PMTiles instance between the map and metadata loader', () => {
        expect(getRacesPmTiles()).toBe(getRacesPmTiles());
    });

    it('retries a transient range request failure before giving up', async () => {
        fetchSourceGetBytes
            .mockRejectedValueOnce(new Error('temporary failure'))
            .mockRejectedValueOnce(new Error('temporary failure'))
            .mockResolvedValueOnce({ data: new ArrayBuffer(0) });

        await expect(getRacesPmTiles().source.getBytes(0, 10)).resolves.toBeDefined();
        expect(fetchSourceGetBytes).toHaveBeenCalledTimes(3);
    });

    it('reads the source feature count from PMTiles metadata', async () => {
        pmTilesGetMetadata.mockResolvedValueOnce({
            tilestats: { layers: [{ layer: 'trails', count: 42 }] },
        });

        await ensureRacesMetadataLoaded();

        expect(get(racesSourceFeatureCount)).toBe(42);
    });

    it('reports a metadata load failure instead of swallowing it', async () => {
        pmTilesGetMetadata.mockRejectedValueOnce(new Error('offline'));
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        await ensureRacesMetadataLoaded();

        expect(get(racesSourceFeatureCount)).toBeNull();
        expect(errorSpy).toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it('builds an in-memory GPX file from race linestring geometry', () => {
        const file = buildRaceProfileFile({
            featureId: 'race-1',
            name: 'Test Race',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1, 120],
                [18.2, 59.2, 180],
                [18.3, 59.3, 150],
            ],
        });

        expect(file).not.toBeNull();
        expect(file?.getTrackPoints()).toHaveLength(3);
        expect(file?.getTrackPoints()[1].ele).toBe(180);
        // `global.length` tracks the number of trackpoints represented in the computed statistics.
        expect(file?.getStatistics().global.length).toBe(3);
    });

    it('uses feature ids in race profile cache keys when available', () => {
        expect(
            getRaceProfileKey({
                featureId: 'race-42',
                name: 'Example Race',
                date: '2026-01-01',
            })
        ).toContain('race-42');
    });

    it('ignores stale surface enrichment results', async () => {
        const firstSurfaceUpdate = deferred<boolean>();
        const secondSurfaceUpdate = deferred<boolean>();
        applySurfaceMetadataToTrackPoints
            .mockImplementationOnce(() => firstSurfaceUpdate.promise)
            .mockImplementationOnce(() => secondSurfaceUpdate.promise);

        setActiveRaceProfileSource({
            featureId: 'race-1',
            name: 'First Race',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1, 120],
                [18.2, 59.2, 180],
            ],
        });
        expect(get(activeRaceProfile)?.name).toBe('First Race');

        setActiveRaceProfileSource({
            featureId: 'race-2',
            name: 'Second Race',
            geometryType: 'LineString',
            linestring: [
                [19.1, 60.1, 200],
                [19.2, 60.2, 250],
            ],
        });
        expect(get(activeRaceProfile)?.name).toBe('Second Race');

        firstSurfaceUpdate.resolve(true);
        await firstSurfaceUpdate.promise;
        await Promise.resolve();

        expect(get(activeRaceProfile)?.name).toBe('Second Race');

        secondSurfaceUpdate.resolve(false);
        await secondSurfaceUpdate.promise;
        await Promise.resolve();

        expect(get(activeRaceProfile)?.name).toBe('Second Race');
    });

    it('auto-requests elevation data for race courses that have no embedded elevation', async () => {
        applySurfaceMetadataToTrackPoints.mockResolvedValue(false);
        getElevation.mockResolvedValue([100, 160, 120]);
        refinedRaceCourseGet.mockResolvedValue(undefined);

        setActiveRaceProfileSource({
            featureId: 'race-auto-ele',
            name: 'Auto Elevation Race',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1],
                [18.2, 59.2],
                [18.3, 59.3],
            ],
        });

        await flushRaceStoreAsyncWork();

        const updatedProfile = get(activeRaceProfile);
        expect(getElevation).toHaveBeenCalledTimes(1);
        expect(updatedProfile?.statistics.global.elevation.gain).toBeGreaterThan(0);
        expect(updatedProfile?.statistics.global.elevation.loss).toBeGreaterThan(0);
        expect(toastSuccess).not.toHaveBeenCalled();
    });

    it('does not auto-request elevation data when the race already has elevation samples', async () => {
        applySurfaceMetadataToTrackPoints.mockResolvedValue(false);
        refinedRaceCourseGet.mockResolvedValue(undefined);

        setActiveRaceProfileSource({
            featureId: 'race-embedded-ele',
            name: 'Embedded Elevation Race',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1, 100],
                [18.2, 59.2, 160],
                [18.3, 59.3, 120],
            ],
        });

        await flushRaceStoreAsyncWork();

        expect(getElevation).not.toHaveBeenCalled();
    });

    it('requests DEM elevation data for the active race profile', async () => {
        applySurfaceMetadataToTrackPoints.mockResolvedValue(false);
        getElevation.mockResolvedValue([100, 160, 120]);
        refinedRaceCourseGet.mockResolvedValue(undefined);

        setActiveRaceProfileSource({
            featureId: 'race-3',
            name: 'Elevation Race',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1],
                [18.2, 59.2],
                [18.3, 59.3],
            ],
        });

        const initialProfile = get(activeRaceProfile);
        expect(initialProfile?.statistics.global.elevation.gain).toBe(0);

        await addElevationToActiveRaceProfile();

        const updatedProfile = get(activeRaceProfile);
        expect(updatedProfile?.statistics.global.elevation.gain).toBeGreaterThan(0);
        expect(updatedProfile?.statistics.global.elevation.loss).toBeGreaterThan(0);
        expect(toastSuccess).toHaveBeenCalledWith('Requested elevation data for the race course.');
    });

    it('hydrates a refined race course from IndexedDB when the PMTiles id and distance match', async () => {
        applySurfaceMetadataToTrackPoints.mockResolvedValue(false);
        const refinedFile = buildRaceProfileFile({
            featureId: 'race-cached',
            name: 'Cached Race',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1, 100],
                [18.2, 59.2, 160],
                [18.3, 59.3, 120],
            ],
        });
        refinedRaceCourseGet.mockResolvedValue({
            featureId: 'race-cached',
            distance: '42 km',
            updatedAt: Date.now(),
            gpx: buildGPX(refinedFile!, []),
        });

        setActiveRaceProfileSource({
            featureId: 'race-cached',
            name: 'Cached Race',
            distance: '42 km',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1],
                [18.2, 59.2],
                [18.3, 59.3],
            ],
        });

        await flushRaceStoreAsyncWork();

        expect(refinedRaceCourseGet).toHaveBeenCalledWith('race-cached');
        expect(get(activeRaceProfile)?.statistics.global.elevation.gain).toBeGreaterThan(0);
        expect(getElevation).not.toHaveBeenCalled();
    });

    it('invalidates a refined race course cache entry when the PMTiles distance changes', async () => {
        applySurfaceMetadataToTrackPoints.mockResolvedValue(false);
        getElevation.mockResolvedValue([100, 160, 120]);
        const refinedFile = buildRaceProfileFile({
            featureId: 'race-stale',
            name: 'Stale Race',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1, 100],
                [18.2, 59.2, 160],
            ],
        });
        refinedRaceCourseGet.mockResolvedValue({
            featureId: 'race-stale',
            distance: '50 km',
            updatedAt: Date.now(),
            gpx: buildGPX(refinedFile!, []),
        });

        setActiveRaceProfileSource({
            featureId: 'race-stale',
            name: 'Stale Race',
            distance: '42 km',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1],
                [18.2, 59.2],
            ],
        });

        await flushRaceStoreAsyncWork();

        expect(refinedRaceCourseDelete).toHaveBeenCalledWith('race-stale');
        expect(getElevation).toHaveBeenCalledTimes(1);
    });

    it('expires refined race course cache entries older than 30 days', async () => {
        applySurfaceMetadataToTrackPoints.mockResolvedValue(false);
        getElevation.mockResolvedValue([100, 160, 120]);
        const refinedFile = buildRaceProfileFile({
            featureId: 'race-expired',
            name: 'Expired Race',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1, 100],
                [18.2, 59.2, 160],
            ],
        });
        refinedRaceCourseGet.mockResolvedValue({
            featureId: 'race-expired',
            distance: '42 km',
            updatedAt: Date.now() - 31 * 24 * 60 * 60 * 1000,
            gpx: buildGPX(refinedFile!, []),
        });

        setActiveRaceProfileSource({
            featureId: 'race-expired',
            name: 'Expired Race',
            distance: '42 km',
            geometryType: 'LineString',
            linestring: [
                [18.1, 59.1],
                [18.2, 59.2],
            ],
        });

        await flushRaceStoreAsyncWork();

        expect(refinedRaceCourseDelete).toHaveBeenCalledWith('race-expired');
        expect(getElevation).toHaveBeenCalledTimes(1);
    });
});
