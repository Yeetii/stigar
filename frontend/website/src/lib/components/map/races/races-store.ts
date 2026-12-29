import { get, writable } from 'svelte/store';
import { FetchSource, PMTiles, type RangeResponse } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { lngLatToTileIndices } from '#lib/components/map/geo.js';
import { buildGPX, GPXFile, type GPXStatisticsGroup, parseGPX } from 'gpx';
import { RACES_PM_TILES_URL } from './races-layer';
import { applySurfaceMetadataToTrackPoints } from '#lib/logic/file-actions.js';
import { getElevation } from '#lib/utils.js';
import { toast } from 'svelte-sonner';
import { db } from '#lib/db.js';
import { startPerfTimer } from '#lib/perf/perf-sink.js';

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
    x?: string | number;
    y?: string | number;
    zoom?: string | number;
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

export function getRaceProfileFile(key: string): GPXFile | undefined {
    return raceProfileFileCache.get(key);
}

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
        const currentFile = raceProfileFileCache.get(key);
        if (currentFile && currentFile !== file) {
            return;
        }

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
    const currentFile = raceProfileFileCache.get(key) ?? file;
    const updated = await applySurfaceMetadataToTrackPoints(currentFile.getTrackPoints(), () => {
        const effectiveFile = raceProfileFileCache.get(key) ?? currentFile;
        const profile = buildRaceProfile(race, effectiveFile);
        raceProfileCache.set(key, profile);
        if (loadToken === activeRaceProfileLoadToken && activeRaceProfileKey === key) {
            activeRaceProfile.set(profile);
        }
    });
    if (!updated) {
        return;
    }

    const effectiveFile = raceProfileFileCache.get(key) ?? currentFile;
    const profile = buildRaceProfile(race, effectiveFile);
    raceProfileCache.set(key, profile);
    void persistRefinedRaceCourse(key, race, effectiveFile);
    if (loadToken === activeRaceProfileLoadToken && activeRaceProfileKey === key) {
        activeRaceProfile.set(profile);
    }
}

const completeRaceGeometryCache = new Map<string, number[][]>();

export async function fetchCompleteRaceGeometryFromPmTiles(
    race: RaceProfileSource
): Promise<number[][] | null> {
    const featureId = getRaceFeatureId(race);
    if (!featureId) return null;

    const cached = completeRaceGeometryCache.get(featureId);
    if (cached) {
        return cached;
    }

    const z = race.zoom != null && !Number.isNaN(Number(race.zoom)) ? Number(race.zoom) : 8;
    let x = race.x != null && !Number.isNaN(Number(race.x)) ? Number(race.x) : undefined;
    let y = race.y != null && !Number.isNaN(Number(race.y)) ? Number(race.y) : undefined;

    if (x == null || y == null) {
        if (race.lon != null && race.lat != null) {
            const tile = lngLatToTileIndices(race.lon, race.lat, z);
            x = tile.x;
            y = tile.y;
        } else if (race.linestring && race.linestring.length > 0) {
            const [lon, lat] = race.linestring[0];
            const tile = lngLatToTileIndices(lon, lat, z);
            x = tile.x;
            y = tile.y;
        } else {
            return null;
        }
    }

    try {
        const pmtiles = getRacesPmTiles();
        const tile = await pmtiles.getZxy(z, x, y);
        if (!tile?.data) return null;

        const tileData =
            tile.data instanceof Uint8Array ? tile.data : new Uint8Array(tile.data as ArrayBuffer);
        const vt = new VectorTile(new PbfReader(tileData));
        const layer = vt.layers['trails'];
        if (!layer) return null;

        for (let i = 0; i < layer.length; i++) {
            const f = layer.feature(i);
            const rawId = f.properties?.featureId ?? f.id;
            const matchesId = rawId != null && String(rawId) === featureId;
            const matchesName =
                race.name &&
                f.properties?.name === race.name &&
                (!race.distance || f.properties?.distance === race.distance);

            if ((matchesId || matchesName) && f.type === 2 /* LineString */) {
                const geo = f.toGeoJSON(x, y, z);
                let coords: number[][] | null = null;
                if (geo.geometry.type === 'LineString') {
                    coords = geo.geometry.coordinates as number[][];
                } else if (geo.geometry.type === 'MultiLineString') {
                    coords = (geo.geometry.coordinates as number[][][]).flat();
                }

                if (coords && coords.length > 0) {
                    completeRaceGeometryCache.set(featureId, coords);
                    return coords;
                }
            }
        }
    } catch (error) {
        console.error(
            'Failed to fetch complete race geometry from PMTiles:',
            featureId,
            race.name,
            error
        );
    }

    return null;
}

async function loadCompleteRaceProfile(
    race: RaceProfileSource,
    key: string,
    loadToken: number
): Promise<void> {
    if (race.gpx) {
        return;
    }

    const fullLinestring = await fetchCompleteRaceGeometryFromPmTiles(race);
    if (!fullLinestring || fullLinestring.length === 0) {
        return;
    }

    const currentFile = raceProfileFileCache.get(key);
    if (currentFile && currentFile.getTrackPoints().length >= fullLinestring.length) {
        return;
    }

    const fullRace: RaceProfileSource = {
        ...race,
        geometryType: 'LineString',
        linestring: fullLinestring,
    };

    let newFile: GPXFile | null = null;
    try {
        newFile = buildRaceProfileFile(fullRace);
    } catch (error) {
        console.error('Failed to build full race profile GPX file:', key, race.name, error);
        return;
    }

    if (!newFile) return;

    raceProfileFileCache.set(key, newFile);
    const updatedProfile = buildRaceProfile(fullRace, newFile);
    raceProfileCache.set(key, updatedProfile);

    if (loadToken === activeRaceProfileLoadToken && activeRaceProfileKey === key) {
        activeRaceProfile.set(updatedProfile);
    }

    requestElevationForRaceProfileIfMissing(key);
    enrichRaceProfileWithSurface(fullRace, newFile, key, loadToken).catch((error) => {
        console.error('Failed to enrich race profile surface data:', key, race.name, error);
    });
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
        if (!race.gpx) {
            void loadCompleteRaceProfile(race, key, loadToken);
        }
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

    if (file && file.getTrackPoints().length > 0) {
        raceProfileFileCache.set(key, file);
        const profile = buildRaceProfile(race, file);
        raceProfileCache.set(key, profile);
        activeRaceProfile.set(profile);
    } else {
        activeRaceProfile.set(null);
    }

    void hydrateRefinedRaceCourseFromCache(race, key).then((hydrated) => {
        const effectiveFile = raceProfileFileCache.get(key) ?? file;
        if (!hydrated && effectiveFile && hasEmbeddedRaceElevation(effectiveFile)) {
            void persistRefinedRaceCourse(key, race, effectiveFile);
        }
        if (effectiveFile) {
            requestElevationForRaceProfileIfMissing(key);
            enrichRaceProfileWithSurface(race, effectiveFile, key, loadToken).catch((error) => {
                console.error('Failed to enrich race profile surface data:', key, race.name, error);
            });
        }
    });

    if (!race.gpx) {
        void loadCompleteRaceProfile(race, key, loadToken);
    }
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
        const stopTimer = startPerfTimer('races.pmtiles.range');
        try {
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
        } finally {
            stopTimer();
        }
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
