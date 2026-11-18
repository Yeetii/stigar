import { get, writable } from 'svelte/store';
import { FetchSource, PMTiles, type RangeResponse } from 'pmtiles';
import { buildGPX, GPXFile, type GPXStatisticsGroup, parseGPX } from 'gpx';
import { RACES_PM_TILES_URL } from './races-layer';
import { applySurfaceMetadataToTrackPoints } from '#lib/logic/file-actions.js';
import { getElevation } from '#lib/utils.js';
import { toast } from 'svelte-sonner';
import { db } from '#lib/db.js';

export const racesSourceFeatureCount = writable<number | null>(null);

export type RaceProfileSource = {
    featureId?: string | number;
    name?: string;
    date?: string;
    distance?: string;
    lat?: number;
    lon?: number;
    gpx?: string;
    geometryType?: 'LineString' | 'Point';
    linestring?: number[][];
};

export type RaceProfile = {
    key: string;
    name: string;
    statistics: GPXStatisticsGroup;
};

export const activeRaceProfile = writable<RaceProfile | null>(null);

type RefinedRaceCourseCacheEntry = {
    featureId: string;
    distance?: string;
    updatedAt: number;
    gpx: string;
};

const DEFAULT_RACE_NAME = 'Race';
const REFINED_RACE_COURSE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const raceProfileCache = new Map<string, RaceProfile>();
const raceProfileFileCache = new Map<string, GPXFile>();
const raceProfileSourceCache = new Map<string, RaceProfileSource>();
const raceProfileElevationRequests = new Set<string>();
let activeRaceProfileLoadToken = 0;
let activeRaceProfileKey: string | null = null;

/**
 * Persistent cache of race features accumulated from loaded vector tiles.
 * Keyed by featureId so duplicates from overlapping tiles are deduplicated.
 * Grows as the user pans; never shrinks during a session.
 */
export const racesCache = writable<Map<string | number, GeoJSON.Feature>>(new Map());

export function addRaceFeaturesToCache(features: GeoJSON.Feature[]): void {
    racesCache.update((cache) => {
        let changed = false;
        for (const f of features) {
            const id = f.id ?? f.properties?.featureId;
            if (id == null) continue;
            if (!cache.has(id)) {
                cache.set(id, f);
                changed = true;
            }
        }
        // Return same reference if nothing changed to avoid re-renders
        return changed ? new Map(cache) : cache;
    });
}

export function getRaceProfileKey(race: RaceProfileSource): string {
    return JSON.stringify({
        featureId: race.featureId != null ? String(race.featureId) : undefined,
        name: race.name?.trim() || DEFAULT_RACE_NAME.toLowerCase(),
        date: race.date?.trim(),
        distance: race.distance?.trim(),
        coordinates:
            race.lat != null && race.lon != null ? { lat: race.lat, lon: race.lon } : undefined,
    });
}

function getRaceFeatureId(race: RaceProfileSource): string | undefined {
    if (race.featureId == null) {
        return undefined;
    }

    return String(race.featureId);
}

function normalizeRaceDistance(distance: string | undefined): string | undefined {
    const trimmedDistance = distance?.trim();
    return trimmedDistance ? trimmedDistance : undefined;
}

export function buildRaceProfileFile(race: RaceProfileSource): GPXFile | null {
    if (race.gpx) {
        return parseGPX(race.gpx);
    }

    if (race.geometryType !== 'LineString' || !race.linestring || race.linestring.length === 0) {
        return null;
    }

    const name = race.name?.trim() || DEFAULT_RACE_NAME;
    return new GPXFile({
        attributes: {},
        metadata: { name },
        wpt: [],
        trk: [
            {
                name,
                trkseg: [
                    {
                        trkpt: race.linestring.map((coord) => ({
                            attributes: { lat: coord[1], lon: coord[0] },
                            ...(coord[2] != null ? { ele: coord[2] } : {}),
                        })),
                    },
                ],
            },
        ],
        rte: [],
    });
}

function buildRaceProfile(race: RaceProfileSource, file: GPXFile): RaceProfile {
    return {
        key: getRaceProfileKey(race),
        name: race.name?.trim() || DEFAULT_RACE_NAME,
        statistics: file.getStatistics(),
    };
}

function isMatchingRefinedRaceCourseCacheEntry(
    race: RaceProfileSource,
    entry: RefinedRaceCourseCacheEntry
): boolean {
    const featureId = getRaceFeatureId(race);
    if (!featureId) {
        return false;
    }

    return (
        entry.featureId === featureId &&
        normalizeRaceDistance(entry.distance) === normalizeRaceDistance(race.distance)
    );
}

function isExpiredRefinedRaceCourseCacheEntry(
    entry: RefinedRaceCourseCacheEntry,
    now = Date.now()
): boolean {
    return now - entry.updatedAt > REFINED_RACE_COURSE_CACHE_TTL_MS;
}

async function persistRefinedRaceCourse(key: string, race: RaceProfileSource, file: GPXFile) {
    const featureId = getRaceFeatureId(race);
    if (!featureId) {
        return;
    }

    const entry: RefinedRaceCourseCacheEntry = {
        featureId,
        distance: normalizeRaceDistance(race.distance),
        updatedAt: Date.now(),
        gpx: buildGPX(file, []),
    };

    try {
        await db.refinedracecourses.put(entry);
    } catch (error) {
        console.error('Failed to persist refined race course:', key, race.name, error);
    }
}

async function hydrateRefinedRaceCourseFromCache(
    race: RaceProfileSource,
    key: string
): Promise<boolean> {
    const featureId = getRaceFeatureId(race);
    if (!featureId) {
        return false;
    }

    let cachedCourse: RefinedRaceCourseCacheEntry | undefined;
    try {
        cachedCourse = await db.refinedracecourses.get(featureId);
    } catch (error) {
        console.error('Failed to read refined race course cache:', key, race.name, error);
        return false;
    }

    if (!cachedCourse) {
        return false;
    }

    if (isExpiredRefinedRaceCourseCacheEntry(cachedCourse)) {
        void db.refinedracecourses.delete(featureId).catch((error) => {
            console.error('Failed to expire refined race course cache:', key, race.name, error);
        });
        return false;
    }

    if (!isMatchingRefinedRaceCourseCacheEntry(race, cachedCourse)) {
        void db.refinedracecourses.delete(featureId).catch((error) => {
            console.error('Failed to invalidate refined race course cache:', key, race.name, error);
        });
        return false;
    }

    try {
        const file = parseGPX(cachedCourse.gpx);
        raceProfileFileCache.set(key, file);
        const profile = buildRaceProfile(race, file);
        raceProfileCache.set(key, profile);
        if (activeRaceProfileKey === key) {
            activeRaceProfile.set(profile);
        }
        return true;
    } catch (error) {
        console.error('Failed to hydrate refined race course cache:', key, race.name, error);
        return false;
    }
}

function hasEmbeddedRaceElevation(file: GPXFile): boolean {
    return file
        .getTrackPoints()
        .some((point) => typeof point.ele === 'number' && Number.isFinite(point.ele));
}

function updateCachedRaceProfile(key: string, file: GPXFile): RaceProfile | null {
    const currentActiveProfile = get(activeRaceProfile);
    const cachedProfile =
        currentActiveProfile?.key === key ? currentActiveProfile : raceProfileCache.get(key);
    if (!cachedProfile) {
        return null;
    }

    const updatedProfile = {
        ...cachedProfile,
        statistics: file.getStatistics(),
    };
    raceProfileCache.set(key, updatedProfile);
    if (currentActiveProfile?.key === key) {
        activeRaceProfile.set(updatedProfile);
    }

    return updatedProfile;
}

async function requestElevationForRaceProfile(
    key: string,
    options?: { showToast?: boolean }
): Promise<void> {
    const file = raceProfileFileCache.get(key);
    if (!file) {
        return;
    }

    const points = file.getTrackPoints();
    if (points.length === 0 || hasEmbeddedRaceElevation(file)) {
        return;
    }

    if (raceProfileElevationRequests.has(key)) {
        return;
    }

    raceProfileElevationRequests.add(key);
    try {
        const elevations = await getElevation(points);
        file.addElevation(elevations);
        updateCachedRaceProfile(key, file);

        const race = raceProfileSourceCache.get(key);
        if (race) {
            void persistRefinedRaceCourse(key, race, file);
        }

        if (options?.showToast) {
            toast.success('Requested elevation data for the race course.');
        }
    } catch (error) {
        console.error('Failed to request race elevation data:', error);
        if (options?.showToast) {
            toast.error('Failed to request elevation data.');
        }
    } finally {
        raceProfileElevationRequests.delete(key);
    }
}

function requestElevationForRaceProfileIfMissing(key: string): void {
    requestElevationForRaceProfile(key).catch((error) => {
        console.error('Failed to auto-request race elevation data:', error);
    });
}

/**
 * Race profiles are built immediately from the selected race geometry, then enriched lazily
 * with surface/highway metadata once the highway tiles finish loading.
 * `loadToken` prevents older async enrichments from overwriting a newer race selection.
 */
async function enrichRaceProfileWithSurface(
    race: RaceProfileSource,
    file: GPXFile,
    key: string,
    loadToken: number
) {
    const updated = await applySurfaceMetadataToTrackPoints(file.getTrackPoints(), () => {
        const profile = buildRaceProfile(race, file);
        raceProfileCache.set(key, profile);
        if (loadToken === activeRaceProfileLoadToken && activeRaceProfileKey === key) {
            activeRaceProfile.set(profile);
        }
    });
    if (!updated) {
        return;
    }

    const profile = buildRaceProfile(race, file);
    raceProfileCache.set(key, profile);
    void persistRefinedRaceCourse(key, race, file);
    if (loadToken === activeRaceProfileLoadToken && activeRaceProfileKey === key) {
        activeRaceProfile.set(profile);
    }
}

export function setActiveRaceProfileSource(race: RaceProfileSource | null): void {
    activeRaceProfileLoadToken += 1;
    const loadToken = activeRaceProfileLoadToken;

    if (!race) {
        activeRaceProfileKey = null;
        activeRaceProfile.set(null);
        return;
    }

    const key = getRaceProfileKey(race);
    activeRaceProfileKey = key;
    raceProfileSourceCache.set(key, race);
    const cachedProfile = raceProfileCache.get(key);
    if (cachedProfile) {
        activeRaceProfile.set(cachedProfile);
        requestElevationForRaceProfileIfMissing(key);
        return;
    }

    let file: GPXFile | null = null;
    try {
        file = buildRaceProfileFile(race);
    } catch (error) {
        console.error('Failed to build race profile data:', key, race.name, error);
        activeRaceProfile.set(null);
        return;
    }

    if (!file) {
        activeRaceProfile.set(null);
        return;
    }

    const points = file.getTrackPoints();
    if (points.length === 0) {
        activeRaceProfile.set(null);
        return;
    }

    raceProfileFileCache.set(key, file);
    const profile = buildRaceProfile(race, file);
    raceProfileCache.set(key, profile);
    activeRaceProfile.set(profile);
    void hydrateRefinedRaceCourseFromCache(race, key).then((hydrated) => {
        const effectiveFile = raceProfileFileCache.get(key) ?? file;
        if (!hydrated && hasEmbeddedRaceElevation(file)) {
            void persistRefinedRaceCourse(key, race, effectiveFile);
        }
        requestElevationForRaceProfileIfMissing(key);
        enrichRaceProfileWithSurface(race, effectiveFile, key, loadToken).catch((error) => {
            console.error('Failed to enrich race profile surface data:', key, race.name, error);
        });
    });
}

export async function addElevationToActiveRaceProfile(): Promise<void> {
    const key = activeRaceProfileKey;
    if (!key) {
        return;
    }

    await requestElevationForRaceProfile(key, { showToast: true });
}

function extractSourceFeatureCount(
    metadata: Record<string, any> | null | undefined
): number | null {
    if (!metadata || typeof metadata !== 'object') return null;

    const directCount = metadata.raceCount ?? metadata.totalRaces ?? metadata.featureCount;
    if (typeof directCount === 'number' && Number.isFinite(directCount)) {
        return directCount;
    }

    const layers = metadata.tilestats?.layers;
    if (Array.isArray(layers)) {
        const trailsLayer = layers.find((layer: any) => layer?.layer === 'trails');
        const tilestatsCount = trailsLayer?.count;
        if (typeof tilestatsCount === 'number' && Number.isFinite(tilestatsCount)) {
            return tilestatsCount;
        }
    }

    return null;
}

const RACES_FETCH_MAX_ATTEMPTS = 3;
const RACES_FETCH_RETRY_DELAY_MS = 400;

/**
 * A transient failure on the first range request (cold connection, preflight hiccup)
 * used to leave the map source permanently empty while a later request succeeded.
 * Retry at the byte-range layer so the single shared PMTiles instance recovers on its own.
 */
class RetryingFetchSource extends FetchSource {
    async getBytes(
        offset: number,
        length: number,
        signal?: AbortSignal,
        etag?: string
    ): Promise<RangeResponse> {
        let lastError: unknown;
        for (let attempt = 1; attempt <= RACES_FETCH_MAX_ATTEMPTS; attempt++) {
            try {
                return await super.getBytes(offset, length, signal, etag);
            } catch (error) {
                if (signal?.aborted) throw error;
                lastError = error;
                if (attempt < RACES_FETCH_MAX_ATTEMPTS) {
                    await new Promise<void>((resolve) =>
                        setTimeout(resolve, RACES_FETCH_RETRY_DELAY_MS * attempt)
                    );
                }
            }
        }
        throw lastError;
    }
}

let sharedRacesPmTiles: PMTiles | null = null;

/**
 * The map source and the metadata loader must use the same instance: pmtiles caches
 * the header and directory per instance, and two clients race on the first fetch.
 */
export function getRacesPmTiles(): PMTiles {
    if (!sharedRacesPmTiles) {
        sharedRacesPmTiles = new PMTiles(new RetryingFetchSource(RACES_PM_TILES_URL));
    }
    return sharedRacesPmTiles;
}

export async function ensureRacesMetadataLoaded(): Promise<void> {
    try {
        const metadata = (await getRacesPmTiles().getMetadata()) as Record<string, any> | undefined;
        racesSourceFeatureCount.set(extractSourceFeatureCount(metadata));
    } catch (error) {
        console.error('Failed to load races PMTiles metadata:', error);
        racesSourceFeatureCount.set(null);
    }
}
