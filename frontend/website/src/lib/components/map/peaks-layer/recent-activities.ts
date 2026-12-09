import { config } from '#lib/config.js';
import { decodePolyline } from '#lib/logic/strava-routes.js';

/**
 * Defensive mirror of the backend `ActivityProcessingStatus` (Stigar.Core). Only the
 * `*DoneAtUtc` fields are guaranteed; everything else may be absent on older payloads.
 */
export type ActivityProcessingStatus = {
    summitedPeaksDoneAtUtc?: string | null;
    visitedPathsDoneAtUtc?: string | null;
    visitedAreasDoneAtUtc?: string | null;
    summitedPeaksEpoch?: number | null;
    visitedPathsEpoch?: number | null;
    visitedAreasEpoch?: number | null;
    sportTypeExcluded?: boolean | null;
    enqueuedAtUtc?: string | null;
    lastUpdatedAtUtc?: string | null;
    lastProcessingError?: string | null;
};

export type DiscoveryPeak = {
    name: string | null;
    elevation: number | null;
};

export type DiscoveryPath = {
    name: string | null;
    /** Encoded Google polyline of the discovered highway's geometry; null when the
     * backend could not resolve it (or an old backend without the field). */
    polyline: string | null;
};

export type DiscoveryArea = {
    name: string | null;
    areaType: 'country' | 'region' | 'protected_area' | null;
};

export type NewDiscoveries = {
    peaks: DiscoveryPeak[];
    paths: DiscoveryPath[];
    areas: DiscoveryArea[];
};

export type RecentActivity = {
    activityId: string;
    activityName: string | null;
    startDateLocal: string | null;
    summaryPolyline: string | null;
    processingStatus: ActivityProcessingStatus | null;
    sportType: string | null;
    distance: number | null;
    movingTime: number | null;
    totalElevationGain: number | null;
    newDiscoveries: NewDiscoveries;
};

const EMPTY_DISCOVERIES: NewDiscoveries = { peaks: [], paths: [], areas: [] };

function asString(value: unknown): string | null {
    return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

/**
 * Normalizes one raw API item. Tolerates the old backend (new fields missing → null /
 * empty discoveries) and never crashes on malformed input: items without a usable
 * `activityId` are dropped (null).
 */
export function normalizeRecentActivity(raw: unknown): RecentActivity | null {
    if (typeof raw !== 'object' || raw === null) {
        return null;
    }

    const record = raw as Record<string, unknown>;
    const activityId = asString(record.activityId);
    if (!activityId) {
        return null;
    }

    const discoveriesRaw = record.newDiscoveries;
    const newDiscoveries: NewDiscoveries =
        typeof discoveriesRaw === 'object' && discoveriesRaw !== null
            ? {
                  peaks: asArray((discoveriesRaw as Record<string, unknown>).peaks).map(
                      normalizeDiscoveryPeak
                  ),
                  paths: asArray((discoveriesRaw as Record<string, unknown>).paths).map(
                      normalizeDiscoveryPath
                  ),
                  areas: asArray((discoveriesRaw as Record<string, unknown>).areas).map(
                      normalizeDiscoveryArea
                  ),
              }
            : EMPTY_DISCOVERIES;

    return {
        activityId,
        activityName: asString(record.activityName),
        startDateLocal: asString(record.startDateLocal),
        summaryPolyline: asString(record.summaryPolyline),
        processingStatus:
            typeof record.processingStatus === 'object' && record.processingStatus !== null
                ? (record.processingStatus as ActivityProcessingStatus)
                : null,
        sportType: asString(record.sportType),
        distance: asNumber(record.distance),
        movingTime: asNumber(record.movingTime),
        totalElevationGain: asNumber(record.totalElevationGain),
        newDiscoveries,
    };
}

function normalizeDiscoveryPeak(raw: unknown): DiscoveryPeak {
    const record = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    return {
        name: asString(record.name),
        elevation: asNumber(record.elevation),
    };
}

function normalizeDiscoveryPath(raw: unknown): DiscoveryPath {
    const record = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    return {
        name: asString(record.name),
        polyline: asString(record.polyline),
    };
}

function normalizeDiscoveryArea(raw: unknown): DiscoveryArea {
    const record = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const areaType = asString(record.areaType);
    return {
        name: asString(record.name),
        areaType:
            areaType === 'country' || areaType === 'region' || areaType === 'protected_area'
                ? areaType
                : null,
    };
}

/** Distance in metres → "21.5 km"; null/undefined → "—". */
export function formatDistance(metres: number | null | undefined): string {
    if (metres == null) return '—';
    return `${(metres / 1000).toFixed(1)} km`;
}

/** Moving time in seconds → "45 min" below an hour, "1 h 30 min" above (hours may exceed 24). */
export function formatMovingTime(seconds: number | null | undefined): string {
    if (seconds == null) return '—';
    const totalMinutes = Math.round(seconds / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours === 0) return `${minutes} min`;
    if (minutes === 0) return `${hours} h`;
    return `${hours} h ${minutes} min`;
}

/** Elevation in metres → "850 m"; null/undefined → "—". */
export function formatElevation(metres: number | null | undefined): string {
    if (metres == null) return '—';
    return `${Math.round(metres)} m`;
}

export type ProcessingStage = 'peaks' | 'paths' | 'areas';

export type StageState = 'done' | 'pending' | 'queued' | 'processing' | 'excluded';

export const STAGE_STATE_LABELS: Record<StageState, string> = {
    done: 'done',
    pending: 'pending',
    queued: 'queued',
    processing: 'processing',
    excluded: 'excluded',
};

const STAGE_DONE_AT: Record<ProcessingStage, keyof ActivityProcessingStatus> = {
    peaks: 'summitedPeaksDoneAtUtc',
    paths: 'visitedPathsDoneAtUtc',
    areas: 'visitedAreasDoneAtUtc',
};

const STAGE_EPOCH: Record<ProcessingStage, keyof ActivityProcessingStatus> = {
    peaks: 'summitedPeaksEpoch',
    paths: 'visitedPathsEpoch',
    areas: 'visitedAreasEpoch',
};

/**
 * Derives the display state for one processing stage. `done` (from `*DoneAtUtc`) is the
 * only guaranteed signal; queued/processing/excluded come from optional backend fields
 * and are derived defensively when actually present.
 */
export function stageState(
    processingStatus: ActivityProcessingStatus | null | undefined,
    stage: ProcessingStage
): StageState {
    const doneAt = processingStatus?.[STAGE_DONE_AT[stage]];
    if (typeof doneAt === 'string' && doneAt.length > 0) {
        return 'done';
    }

    if (processingStatus?.sportTypeExcluded === true) {
        return 'excluded';
    }

    const enqueuedAt = processingStatus?.enqueuedAtUtc;
    if (typeof enqueuedAt === 'string' && enqueuedAt.length > 0) {
        return 'queued';
    }

    const epoch = processingStatus?.[STAGE_EPOCH[stage]];
    if (typeof epoch === 'number' && epoch > 0) {
        return 'processing';
    }

    return 'pending';
}

export type DiscoveryChip = {
    label: string;
    names: string[];
};

function discoveryName(name: string | null, fallback: string): string {
    return name && name.length > 0 ? name : fallback;
}

function formatPeakName(peak: DiscoveryPeak): string {
    const name = discoveryName(peak.name, 'Unnamed peak');
    return peak.elevation != null ? `${name} (${Math.round(peak.elevation)} m)` : name;
}

/**
 * Derives the per-activity discovery chips: one chip per kind with at least one
 * discovery, as `{ label: "+2 peaks", names: [...] }`. Empty discoveries → no chips
 * (the modal hides the discovery row).
 */
export function discoveryChips(discoveries: NewDiscoveries | null | undefined): DiscoveryChip[] {
    if (!discoveries) {
        return [];
    }

    const chips: DiscoveryChip[] = [];

    if (discoveries.peaks.length > 0) {
        chips.push({
            label: `+${discoveries.peaks.length} ${pluralize('peak', discoveries.peaks.length)}`,
            names: discoveries.peaks.map(formatPeakName),
        });
    }

    if (discoveries.paths.length > 0) {
        // Paths carry no names: the discovered highways are drawn on the row's
        // route render instead (RecentActivityPreview).
        chips.push({
            label: `+${discoveries.paths.length} ${pluralize('path', discoveries.paths.length)}`,
            names: [],
        });
    }

    if (discoveries.areas.length > 0) {
        chips.push({
            label: `+${discoveries.areas.length} ${pluralize('area', discoveries.areas.length)}`,
            names: discoveries.areas.map((area) => discoveryName(area.name, 'Unnamed area')),
        });
    }

    return chips;
}

function pluralize(word: string, count: number): string {
    return count === 1 ? word : `${word}s`;
}

/**
 * Fetches the user's recent activity statuses. 401 (signed out / expired session)
 * resolves to an empty list, not an error; other non-ok responses throw with the
 * status. The response is normalized so an old backend renders with "—" metrics.
 */
export async function fetchRecentActivities(limit = 20): Promise<RecentActivity[]> {
    const response = await fetch(`${config.apiUrl}activityStatuses?limit=${limit}`, {
        credentials: 'include',
    });

    if (response.status === 401) {
        return [];
    }

    if (!response.ok) {
        throw new Error(`Failed to load activity statuses: ${response.status}`);
    }

    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
        return [];
    }

    return data
        .map(normalizeRecentActivity)
        .filter((activity): activity is RecentActivity => activity !== null);
}

/** Bounding box shared by every geometry drawn in an activity preview. */
export type SharedBounds = {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
};

/**
 * Computes one bounding box over all given coordinate sets (route + discovered
 * highway geometries) so a shared viewBox clips nothing. Returns null when no
 * set has any coordinate.
 */
export function computeSharedBounds(sets: [number, number][][]): SharedBounds | null {
    let minLat = Number.POSITIVE_INFINITY;
    let maxLat = Number.NEGATIVE_INFINITY;
    let minLng = Number.POSITIVE_INFINITY;
    let maxLng = Number.NEGATIVE_INFINITY;

    for (const coordinates of sets) {
        for (const [lat, lng] of coordinates) {
            minLat = Math.min(minLat, lat);
            maxLat = Math.max(maxLat, lat);
            minLng = Math.min(minLng, lng);
            maxLng = Math.max(maxLng, lng);
        }
    }

    if (
        !Number.isFinite(minLat) ||
        !Number.isFinite(maxLat) ||
        !Number.isFinite(minLng) ||
        !Number.isFinite(maxLng)
    ) {
        return null;
    }

    return { minLat, maxLat, minLng, maxLng };
}

/**
 * Projects decoded [lat, lng] coordinates into an SVG `points` string that fits
 * the given bounds inside a width × height viewBox with the given padding, using
 * the same normalization as the row thumbnails (y grows downwards).
 */
export function projectGeometryToSvgPoints(
    coordinates: [number, number][],
    bounds: SharedBounds,
    width: number,
    height: number,
    padding: number
): string {
    if (coordinates.length === 0) {
        return '';
    }

    const rangeLng = bounds.maxLng - bounds.minLng || 1e-9;
    const rangeLat = bounds.maxLat - bounds.minLat || 1e-9;
    const usableW = width - 2 * padding;
    const usableH = height - 2 * padding;
    const scale = Math.min(usableW / rangeLng, usableH / rangeLat);
    const offsetX = padding + (usableW - rangeLng * scale) / 2;
    const offsetY = padding + (usableH - rangeLat * scale) / 2;

    return coordinates
        .map(([lat, lng]) => {
            const x = offsetX + (lng - bounds.minLng) * scale;
            const y = height - offsetY - (lat - bounds.minLat) * scale;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
}

/**
 * Decodes the polylines of the activity's discovered paths (skipping nulls), as
 * [lat, lng] coordinate pairs. Old backends without the field yield an empty
 * list, which renders a route-only preview.
 */
export function decodeDiscoveryPaths(activity: RecentActivity): [number, number][][] {
    return activity.newDiscoveries.paths
        .map((path) => (path.polyline !== null ? decodePolyline(path.polyline) : []))
        .filter((coordinates) => coordinates.length > 0);
}

/**
 * Fetches one activity's full-detail geometry as [lon, lat] pairs via
 * `GET /activities/{id}`. 404 (missing/foreign activity), 401, 5xx, and
 * malformed responses throw an Error carrying the status (or cause).
 */
export async function fetchActivityGeometry(activityId: string): Promise<[number, number][]> {
    const response = await fetch(`${config.apiUrl}activities/${encodeURIComponent(activityId)}`, {
        credentials: 'include',
    });

    if (!response.ok) {
        throw new Error(`Failed to load activity: ${response.status}`);
    }

    let data: unknown;
    try {
        data = await response.json();
    } catch (cause) {
        throw new Error('Failed to load activity: malformed response', { cause });
    }

    const geometry =
        typeof data === 'object' && data !== null
            ? (data as { geometry?: unknown }).geometry
            : null;
    const typedGeometry =
        typeof geometry === 'object' && geometry !== null
            ? (geometry as { type?: unknown; coordinates?: unknown })
            : null;

    if (
        typedGeometry === null ||
        typedGeometry.type !== 'LineString' ||
        !Array.isArray(typedGeometry.coordinates) ||
        typedGeometry.coordinates.length === 0
    ) {
        throw new Error('Failed to load activity: malformed response');
    }

    return typedGeometry.coordinates as [number, number][];
}
