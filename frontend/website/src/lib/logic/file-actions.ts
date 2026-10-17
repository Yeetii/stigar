import { fileStateCollection } from '#lib/logic/file-state.js';
import { fileActionManager } from '#lib/logic/file-action-manager.js';
import { applyToOrderedItemsFromFile, copied, cut, selection } from '#lib/logic/selection.js';
import { currentTool, Tool } from '#lib/components/toolbar/tools.js';
import { SplitType } from '#lib/components/toolbar/tools/scissors/scissors.js';
import {
    ListFileItem,
    ListLevel,
    ListRootItem,
    ListTrackItem,
    ListTrackSegmentItem,
    ListWaypointItem,
    ListWaypointsItem,
    sortItems,
    type ListItem,
} from '#lib/components/file-list/file-list.js';
import { i18n } from '#lib/i18n.svelte.js';
import { freeze, type WritableDraft } from 'immer';
import {
    GPXFile,
    parseGPX,
    Track,
    TrackPoint,
    TrackSegment,
    Waypoint,
    type Coordinates,
    type LineStyleExtension,
    type WaypointType,
} from 'gpx';
import { get } from 'svelte/store';
import { settings } from '#lib/logic/settings.js';
import { getClosestLinePoint, getClosestTrackSegments, getElevation } from '#lib/utils.js';
import { gpxStatistics } from '#lib/logic/statistics.js';
import { boundsManager } from './bounds';
import { buildFileForExport, getLinkedLocationsForFile, library } from './library';
import { config } from '#lib/config.js';
import { toast } from 'svelte-sonner';
import { db } from '#lib/db.js';
import { buildPathGrid, nearestPathMatch, type PathMatch } from '#lib/logic/path-grid.js';
import {
    getHighwayFeaturePathId,
    mergeHighwayFeatures,
    type HighwayFeature as TileFeature,
} from '#lib/logic/surface-recalc.js';
import { lngLatToTileIndices } from '#lib/components/map/geo.js';
import { HIGHWAYS_TILE_ZOOM } from '#lib/components/map/zoom-constants.js';
import { formatRoutingProfileLabel } from '#lib/components/toolbar/tools/routing/routing-profile-metadata.js';
import {
    fetchHighwayTile,
    hasHighwayFeatures,
} from '#lib/components/map/highways-overlay/highway-tiles.js';
import {
    deleteGarminCourse,
    sendGarminDeviceMessage,
    syncGarminCourse,
} from '#lib/logic/garmin.js';

const SURFACE_RECALC_MATCH_THRESHOLD_M = 50;
const SURFACE_RECALC_FETCH_BUFFER_M = 150;
const SURFACE_RECALC_SAMPLE_SPACING_M = 30;
const SURFACE_RECALC_COMPRESSED_RUN_NEAR_DISTANCE_M = 50;
const SURFACE_RECALC_COMPRESSED_RUN_MAX_NEAREST_DISTANCE_M = 250;
const SURFACE_RECALC_COMPRESSED_RUN_MAX_FARTHEST_DISTANCE_M = 50;
const SURFACE_RECALC_COMPRESSED_RUN_MIN_LENGTH_M = 300;
const SURFACE_RECALC_COMPRESSED_RUN_LENGTH_DISTANCE_RATIO = 2;
const SURFACE_RECALC_CONTEXT_BRIDGE_MAX_RUN_LENGTH_M = 800;
const SURFACE_RECALC_CONTEXT_BRIDGE_MAX_NEAREST_DISTANCE_M = 50;
const SURFACE_RECALC_MAX_SIMULTANEOUS_HIGHWAY_FETCHES = 2;

type SegmentSurfaceMatch = {
    match: PathMatch;
    segmentLengthMeters: number;
    sampleCount: number;
    bestSampleIndex: number;
};

type SegmentSurfaceEvaluation = {
    segmentMatch: SegmentSurfaceMatch;
    appliedFeature: GeoJSON.Feature | null;
    bridgedFromNearest: boolean;
};

function metersToLatitudeDegrees(meters: number) {
    return meters / 111_320;
}

function metersToLongitudeDegrees(meters: number, latitude: number) {
    const cosLatitude = Math.cos((latitude * Math.PI) / 180);
    if (Math.abs(cosLatitude) < 1e-6) {
        return metersToLatitudeDegrees(meters);
    }

    return meters / (111_320 * cosLatitude);
}

function approximateDistanceMeters(start: Coordinates, end: Coordinates) {
    const averageLatitude = (start.lat + end.lat) / 2;
    const latMeters = (end.lat - start.lat) * 111_320;
    const lonMeters =
        (end.lon - start.lon) * 111_320 * Math.max(Math.cos((averageLatitude * Math.PI) / 180), 0);

    return Math.hypot(latMeters, lonMeters);
}

function describeFeature(feature: GeoJSON.Feature | null) {
    return {
        surface:
            typeof feature?.properties?.surface === 'string'
                ? feature.properties.surface
                : undefined,
        highway:
            typeof feature?.properties?.highway === 'string'
                ? feature.properties.highway
                : undefined,
    };
}

function shouldBridgeCompressedRun(
    evaluations: SegmentSurfaceEvaluation[],
    startIndex: number,
    endIndex: number
) {
    let totalLengthMeters = 0;
    let nearestDistanceMeters: number | null = null;
    let farthestNearestDistanceMeters: number | null = null;

    for (let index = startIndex; index <= endIndex; index++) {
        totalLengthMeters += evaluations[index].segmentMatch.segmentLengthMeters;
        const distance = evaluations[index].segmentMatch.match.nearestDistanceMeters;
        if (distance == null) {
            continue;
        }

        if (nearestDistanceMeters == null || distance < nearestDistanceMeters) {
            nearestDistanceMeters = distance;
        }

        if (farthestNearestDistanceMeters == null || distance > farthestNearestDistanceMeters) {
            farthestNearestDistanceMeters = distance;
        }
    }

    if (nearestDistanceMeters == null || farthestNearestDistanceMeters == null) {
        return false;
    }

    if (farthestNearestDistanceMeters > SURFACE_RECALC_COMPRESSED_RUN_MAX_FARTHEST_DISTANCE_M) {
        return false;
    }

    if (nearestDistanceMeters <= SURFACE_RECALC_COMPRESSED_RUN_NEAR_DISTANCE_M) {
        return true;
    }

    return (
        nearestDistanceMeters <= SURFACE_RECALC_COMPRESSED_RUN_MAX_NEAREST_DISTANCE_M &&
        totalLengthMeters >= SURFACE_RECALC_COMPRESSED_RUN_MIN_LENGTH_M &&
        totalLengthMeters >=
            nearestDistanceMeters * SURFACE_RECALC_COMPRESSED_RUN_LENGTH_DISTANCE_RATIO
    );
}

function bridgeCompressedSurfaceRuns(evaluations: SegmentSurfaceEvaluation[]) {
    let runStartIndex: number | null = null;

    const applyRunBridge = (startIndex: number, endIndex: number) => {
        if (!shouldBridgeCompressedRun(evaluations, startIndex, endIndex)) {
            return;
        }

        let nearestFeature: GeoJSON.Feature | null = null;
        let nearestDistanceMeters: number | null = null;

        for (let index = startIndex; index <= endIndex; index++) {
            const match = evaluations[index].segmentMatch.match;
            if (match.nearestFeature == null || match.nearestDistanceMeters == null) {
                continue;
            }

            if (
                nearestDistanceMeters == null ||
                match.nearestDistanceMeters < nearestDistanceMeters
            ) {
                nearestDistanceMeters = match.nearestDistanceMeters;
                nearestFeature = match.nearestFeature;
            }
        }

        if (!nearestFeature) {
            return;
        }

        for (let index = startIndex; index <= endIndex; index++) {
            evaluations[index].appliedFeature = nearestFeature;
            evaluations[index].bridgedFromNearest = true;
        }
    };

    for (let index = 0; index < evaluations.length; index++) {
        const hasDirectMatch = evaluations[index].segmentMatch.match.feature != null;
        if (!hasDirectMatch) {
            runStartIndex ??= index;
            continue;
        }

        if (runStartIndex != null) {
            applyRunBridge(runStartIndex, index - 1);
            runStartIndex = null;
        }
    }

    if (runStartIndex != null) {
        applyRunBridge(runStartIndex, evaluations.length - 1);
    }
}

function shouldBridgeFromContext(
    previousFeature: GeoJSON.Feature | null,
    nextFeature: GeoJSON.Feature | null,
    totalLengthMeters: number,
    farthestNearestDistanceMeters: number | null
) {
    if (
        !previousFeature ||
        !nextFeature ||
        totalLengthMeters > SURFACE_RECALC_CONTEXT_BRIDGE_MAX_RUN_LENGTH_M ||
        farthestNearestDistanceMeters == null ||
        farthestNearestDistanceMeters > SURFACE_RECALC_CONTEXT_BRIDGE_MAX_NEAREST_DISTANCE_M
    ) {
        return false;
    }

    const previousPathId = getHighwayFeaturePathId(previousFeature);
    const nextPathId = getHighwayFeaturePathId(nextFeature);
    if (previousPathId && nextPathId && previousPathId === nextPathId) {
        return true;
    }

    const previousDescription = describeFeature(previousFeature);
    const nextDescription = describeFeature(nextFeature);

    return (
        previousDescription.surface !== undefined &&
        previousDescription.surface === nextDescription.surface &&
        previousDescription.highway !== undefined &&
        previousDescription.highway === nextDescription.highway
    );
}

function bridgeSurfaceRunsFromContext(evaluations: SegmentSurfaceEvaluation[]) {
    let runStartIndex: number | null = null;

    const applyContextBridge = (startIndex: number, endIndex: number) => {
        let totalLengthMeters = 0;
        let farthestNearestDistanceMeters: number | null = null;
        for (let index = startIndex; index <= endIndex; index++) {
            totalLengthMeters += evaluations[index].segmentMatch.segmentLengthMeters;
            const nearestDistanceMeters =
                evaluations[index].segmentMatch.match.nearestDistanceMeters;
            if (nearestDistanceMeters == null) {
                continue;
            }

            if (
                farthestNearestDistanceMeters == null ||
                nearestDistanceMeters > farthestNearestDistanceMeters
            ) {
                farthestNearestDistanceMeters = nearestDistanceMeters;
            }
        }

        const previousFeature = startIndex > 0 ? evaluations[startIndex - 1].appliedFeature : null;
        const nextFeature =
            endIndex + 1 < evaluations.length ? evaluations[endIndex + 1].appliedFeature : null;

        if (
            !shouldBridgeFromContext(
                previousFeature,
                nextFeature,
                totalLengthMeters,
                farthestNearestDistanceMeters
            )
        ) {
            return;
        }

        const appliedFeature = previousFeature ?? nextFeature;
        for (let index = startIndex; index <= endIndex; index++) {
            evaluations[index].appliedFeature = appliedFeature;
        }
    };

    for (let index = 0; index < evaluations.length; index++) {
        const hasAppliedFeature = evaluations[index].appliedFeature != null;
        if (!hasAppliedFeature) {
            runStartIndex ??= index;
            continue;
        }

        if (runStartIndex != null) {
            applyContextBridge(runStartIndex, index - 1);
            runStartIndex = null;
        }
    }

    if (runStartIndex != null) {
        applyContextBridge(runStartIndex, evaluations.length - 1);
    }
}

function applySurfaceMetadata(point: TrackPoint, feature: GeoJSON.Feature | null) {
    const surface =
        typeof feature?.properties?.surface === 'string' ? feature.properties.surface : undefined;
    const highway =
        typeof feature?.properties?.highway === 'string' ? feature.properties.highway : undefined;

    if (surface && surface !== 'missing') {
        point.setExtension('surface', surface);
    } else if ((point.extensions as Record<string, unknown> | undefined)?.surface !== undefined) {
        delete (point.extensions as Record<string, unknown>).surface;
    }

    if (highway && highway !== 'missing') {
        point.setExtension('highway', highway);
    } else if ((point.extensions as Record<string, unknown> | undefined)?.highway !== undefined) {
        delete (point.extensions as Record<string, unknown>).highway;
    }
}

function findBestTrackPointMatch(point: TrackPoint, grid: ReturnType<typeof buildPathGrid>) {
    return nearestPathMatch(point.attributes.lon, point.attributes.lat, grid, {
        maxDistanceMeters: SURFACE_RECALC_MATCH_THRESHOLD_M,
    });
}

function findBestSegmentStartMatch(
    start: TrackPoint,
    end: TrackPoint,
    grid: ReturnType<typeof buildPathGrid>
): SegmentSurfaceMatch {
    let bestMatch = findBestTrackPointMatch(start, grid);
    const segmentLength = approximateDistanceMeters(start.attributes, end.attributes);
    const sampleCount = Math.max(1, Math.ceil(segmentLength / SURFACE_RECALC_SAMPLE_SPACING_M));
    let bestSampleIndex = 0;

    for (let sampleIndex = 1; sampleIndex <= sampleCount; sampleIndex++) {
        const ratio = sampleIndex / sampleCount;
        const lon = start.attributes.lon + (end.attributes.lon - start.attributes.lon) * ratio;
        const lat = start.attributes.lat + (end.attributes.lat - start.attributes.lat) * ratio;
        const match = nearestPathMatch(lon, lat, grid, {
            maxDistanceMeters: SURFACE_RECALC_MATCH_THRESHOLD_M,
        });

        if (
            match.feature &&
            (bestMatch.distanceMeters == null ||
                (match.distanceMeters != null && match.distanceMeters < bestMatch.distanceMeters))
        ) {
            bestMatch = match;
            bestSampleIndex = sampleIndex;
            if (match.distanceMeters != null && match.distanceMeters < 5) {
                break;
            }
        }
    }

    return {
        match: bestMatch,
        segmentLengthMeters: segmentLength,
        sampleCount,
        bestSampleIndex,
    };
}

async function loadHighwaysForTrackPoints(
    points: TrackPoint[],
    onFeaturesUpdated?: (features: TileFeature[]) => void
): Promise<TileFeature[]> {
    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;

    for (const point of points) {
        const { lon, lat } = point.attributes;
        minLon = Math.min(minLon, lon);
        minLat = Math.min(minLat, lat);
        maxLon = Math.max(maxLon, lon);
        maxLat = Math.max(maxLat, lat);
    }

    const centerLat = (minLat + maxLat) / 2;
    const latBuffer = metersToLatitudeDegrees(SURFACE_RECALC_FETCH_BUFFER_M);
    const lonBuffer = metersToLongitudeDegrees(SURFACE_RECALC_FETCH_BUFFER_M, centerLat);

    minLon -= lonBuffer;
    maxLon += lonBuffer;
    minLat -= latBuffer;
    maxLat += latBuffer;

    const minimum = lngLatToTileIndices(minLon, minLat, HIGHWAYS_TILE_ZOOM);
    const maximum = lngLatToTileIndices(maxLon, maxLat, HIGHWAYS_TILE_ZOOM);
    const xMin = Math.min(minimum.x, maximum.x);
    const xMax = Math.max(minimum.x, maximum.x);
    const yMin = Math.min(minimum.y, maximum.y);
    const yMax = Math.max(minimum.y, maximum.y);

    const tiles: Array<{ x: number; y: number }> = [];
    for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
            tiles.push({ x, y });
        }
    }

    let nextTileIndex = 0;
    let features: TileFeature[] = [];

    async function fetchNextTile(): Promise<void> {
        const currentTileIndex = nextTileIndex;
        nextTileIndex += 1;

        if (currentTileIndex >= tiles.length) {
            return;
        }

        const { x, y } = tiles[currentTileIndex];
        const highwayTile = await fetchHighwayTile(config.apiUrl, HIGHWAYS_TILE_ZOOM, x, y);
        if (highwayTile.isComplete && hasHighwayFeatures(highwayTile.data)) {
            void db.highwaytiles
                .put({
                    z: HIGHWAYS_TILE_ZOOM,
                    x,
                    y,
                    time: Date.now(),
                    payload: highwayTile.payload,
                    sourceWrittenAt: highwayTile.sourceWrittenAt,
                })
                .catch((error) => console.error('Failed to cache highway tile', x, y, error));
        }

        if (hasHighwayFeatures(highwayTile.data)) {
            features = mergeHighwayFeatures(features, highwayTile.data);
            onFeaturesUpdated?.(features);
        }

        await fetchNextTile();
    }

    await Promise.all(
        Array.from(
            { length: Math.min(SURFACE_RECALC_MAX_SIMULTANEOUS_HIGHWAY_FETCHES, tiles.length) },
            () => fetchNextTile()
        )
    );

    return features;
}

function applySurfaceMetadataToCurrentSelection(grid: ReturnType<typeof buildPathGrid>) {
    fileActionManager.applyGlobal((draft) => {
        selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
            const file = draft.get(fileId);
            if (!file) {
                return;
            }

            if (level === ListLevel.FILE) {
                file.trk.forEach((track) => {
                    track.trkseg.forEach((segment) => {
                        setTrackPointSurfaceMetadata(segment.trkpt, grid);
                    });
                });
            } else if (level === ListLevel.TRACK) {
                const trackIndices = items.map((item) => (item as ListTrackItem).getTrackIndex());
                trackIndices.forEach((trackIndex) => {
                    file.trk[trackIndex].trkseg.forEach((segment) => {
                        setTrackPointSurfaceMetadata(segment.trkpt, grid);
                    });
                });
            } else if (level === ListLevel.SEGMENT) {
                const trackIndex = (items[0] as ListTrackSegmentItem).getTrackIndex();
                const segmentIndices = items.map((item) =>
                    (item as ListTrackSegmentItem).getSegmentIndex()
                );
                segmentIndices.forEach((segmentIndex) => {
                    setTrackPointSurfaceMetadata(
                        file.trk[trackIndex].trkseg[segmentIndex].trkpt,
                        grid
                    );
                });
            }
        });
    });
}

function setTrackPointSurfaceMetadata(
    points: TrackPoint[],
    grid: ReturnType<typeof buildPathGrid>
): void {
    if (points.length === 0) {
        return;
    }

    const evaluations: SegmentSurfaceEvaluation[] = [];

    for (let index = 0; index < points.length - 1; index++) {
        const segmentMatch = findBestSegmentStartMatch(points[index], points[index + 1], grid);
        evaluations.push({
            segmentMatch,
            appliedFeature: segmentMatch.match.feature,
            bridgedFromNearest: false,
        });
    }

    bridgeCompressedSurfaceRuns(evaluations);
    bridgeSurfaceRunsFromContext(evaluations);

    for (let index = 0; index < evaluations.length; index++) {
        const evaluation = evaluations[index];
        applySurfaceMetadata(points[index], evaluation.appliedFeature);
    }

    applySurfaceMetadata(points.at(-1)!, findBestTrackPointMatch(points.at(-1)!, grid).feature);
}

export async function applySurfaceMetadataToTrackPoints(
    points: TrackPoint[],
    onSurfaceUpdated?: () => void
): Promise<boolean> {
    if (points.length === 0) {
        return false;
    }

    const features = await loadHighwaysForTrackPoints(points, (partialFeatures) => {
        const grid = buildPathGrid(partialFeatures);
        setTrackPointSurfaceMetadata(points, grid);
        onSurfaceUpdated?.();
    });
    if (features.length === 0) {
        return false;
    }

    const grid = buildPathGrid(features);
    setTrackPointSurfaceMetadata(points, grid);
    onSurfaceUpdated?.();
    return true;
}

function getSelectedTrackPoints(): TrackPoint[] {
    const points: TrackPoint[] = [];
    selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
        const file = fileStateCollection.getFile(fileId);
        if (!file) {
            return;
        }

        if (level === ListLevel.FILE) {
            points.push(...file.getTrackPoints());
        } else if (level === ListLevel.TRACK) {
            const trackIndices = items.map((item) => (item as ListTrackItem).getTrackIndex());
            trackIndices.forEach((trackIndex) => {
                points.push(...file.trk[trackIndex].getTrackPoints());
            });
        } else if (level === ListLevel.SEGMENT) {
            const trackIndex = (items[0] as ListTrackSegmentItem).getTrackIndex();
            const segmentIndices = items.map((item) =>
                (item as ListTrackSegmentItem).getSegmentIndex()
            );
            segmentIndices.forEach((segmentIndex) => {
                points.push(...file.trk[trackIndex].trkseg[segmentIndex].getTrackPoints());
            });
        }
    });
    return points;
}

function deleteGarminCoursesForFiles(fileIds: string[]) {
    for (const fileId of fileIds) {
        const file = fileStateCollection.getFile(fileId);
        const courseId = file?._data?.garminCourseId;
        if (courseId) {
            deleteGarminCourse(courseId);
        }
    }
}

export async function syncFileToGarmin(fileId: string): Promise<void> {
    const file = fileStateCollection.getFile(fileId);
    if (!file) return;

    const name = file.metadata.name ?? 'Route';
    const exportFile = buildFileForExport(fileId, file);

    try {
        const existingCourseId = file._data?.garminCourseId;
        const courseId = await syncGarminCourse(file, exportFile);
        if (!existingCourseId && courseId !== null && courseId !== undefined) {
            await fileActionManager.applyToFile(fileId, (f) => {
                f._data.garminCourseId = courseId;
            });
        }

        toast.success(`"${name}" synced to Garmin`);
        if (courseId !== null && courseId !== undefined) {
            setTimeout(() => {
                sendGarminDeviceMessage(courseId, name)
                    .then(() => toast.success(`"${name}" sent to Garmin device`))
                    .catch((error) => {
                        toast.error(`Failed to send "${name}" to Garmin device`);
                        console.error('Failed to send Garmin device message:', error);
                    });
            }, 10_000);
        }
    } catch (e) {
        toast.error(`Failed to sync "${name}" to Garmin`);
        console.error('Failed to sync route to Garmin:', e);
    }
}

// Generate unique file ids using a gpx- prefix and 12 random hex chars (48 bits)
export function getFileIds(n: number) {
    let ids = [];
    while (ids.length < n) {
        let id = `gpx-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        if (!fileStateCollection.getFile(id)) {
            ids.push(id);
        }
    }
    return ids;
}

function todayString(): string {
    const date = new Date();
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function newGPXFile() {
    const activityType = formatRoutingProfileLabel(get(settings.routingProfile), i18n._);
    const baseFileName = `${activityType} ${todayString()}`;
    const numberedNamePattern = new RegExp(`^${escapeRegExp(baseFileName)} (\\d+)$`);

    let file = new GPXFile();

    let maxNewFileNumber = 0;
    fileStateCollection.forEach((fileId, file) => {
        if (file.metadata.name === baseFileName) {
            maxNewFileNumber = Math.max(maxNewFileNumber, 1);
            return;
        }

        const match = file.metadata.name?.match(numberedNamePattern);
        if (match) {
            const number = parseInt(match[1] ?? '0');
            if (!isNaN(number) && number > maxNewFileNumber) {
                maxNewFileNumber = number;
            }
        }
    });

    file.metadata.name =
        maxNewFileNumber === 0 ? baseFileName : `${baseFileName} ${maxNewFileNumber + 1}`;

    return file;
}

export function createFile() {
    if (get(currentTool) === Tool.ROUTING) {
        currentTool.set(null);
        return;
    }
    selection.clear();
    currentTool.set(Tool.ROUTING);
}

export function openPOITool() {
    if (get(currentTool) === Tool.WAYPOINT) {
        currentTool.set(null);
        return;
    }
    currentTool.set(Tool.WAYPOINT);
}

export function triggerFileInput() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gpx';
    input.multiple = true;
    input.className = 'hidden';
    input.onchange = () => {
        if (input.files) {
            loadFiles(input.files);
        }
    };
    input.click();
}

export function triggerFolderInput() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gpx';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.className = 'hidden';
    input.onchange = () => {
        if (input.files) {
            loadFiles(input.files);
        }
    };
    input.click();
}

type ImportedFile = {
    sourceFile: File;
    file: GPXFile;
    folderPath: string[];
};

type WebkitFileSystemEntry = FileSystemEntry & {
    createReader?: () => {
        readEntries: (callback: (entries: FileSystemEntry[]) => void) => void;
    };
};

function isSupportedImportFile(file: File) {
    return file.name.toLowerCase().endsWith('.gpx');
}

function getReadableFileName(file: File) {
    return file.name.split('.').slice(0, -1).join('.') || file.name;
}

function getFolderPathFromFile(file: File) {
    const relativePath =
        'webkitRelativePath' in file && typeof file.webkitRelativePath === 'string'
            ? file.webkitRelativePath.trim()
            : '';
    if (!relativePath) {
        return [];
    }

    const segments = relativePath.split('/').filter((segment) => segment !== '');
    return segments.slice(0, -1);
}

async function importFiles(files: ImportedFile[]) {
    if (files.length === 0) {
        return [] as string[];
    }

    const ids = fileActions.addMultiple(files.map((entry) => entry.file));
    files.forEach((entry, index) => {
        const targetFolderId = library.ensureFolderPath(entry.folderPath);
        if (targetFolderId !== null) {
            const fileId = ids[index];
            library.moveFileToFolder(fileId, targetFolderId);

            const currentLibraryState = get(library);
            getLinkedLocationsForFile(currentLibraryState, fileId).forEach((location) => {
                library.moveLocationToFolder(location.id, targetFolderId);
            });
        }
    });

    return ids;
}

export async function loadFiles(list: FileList | File[]) {
    const files: ImportedFile[] = [];
    for (let i = 0; i < list.length; i++) {
        const sourceFile = list[i];
        if (!isSupportedImportFile(sourceFile)) {
            continue;
        }

        const file = await loadFile(sourceFile);
        if (file) {
            files.push({
                sourceFile,
                file,
                folderPath: getFolderPathFromFile(sourceFile),
            });
        }
    }

    const ids = await importFiles(files);
    if (ids.length === 0) {
        return;
    }

    selection.selectFileWhenLoaded(ids[0]);
    boundsManager.fitBoundsOnLoad(ids);
}

async function readDroppedEntry(
    entry: FileSystemEntry,
    parentPath: string[] = []
): Promise<Array<{ file: File; folderPath: string[] }>> {
    if (entry.isFile) {
        const file = await new Promise<File | null>((resolve) => {
            (entry as FileSystemFileEntry).file(
                (resolvedFile) => resolve(resolvedFile),
                () => resolve(null)
            );
        });

        if (!file || !isSupportedImportFile(file)) {
            return [];
        }

        return [{ file, folderPath: parentPath }];
    }

    if (!entry.isDirectory) {
        return [];
    }

    const directory = entry as WebkitFileSystemEntry;
    const reader = directory.createReader?.();
    if (!reader) {
        return [];
    }

    const childEntries = await new Promise<FileSystemEntry[]>((resolve) => {
        const entries: FileSystemEntry[] = [];

        const readNext = () => {
            reader.readEntries((batch) => {
                if (batch.length === 0) {
                    resolve(entries);
                    return;
                }

                entries.push(...batch);
                readNext();
            });
        };

        readNext();
    });

    const files = await Promise.all(
        childEntries.map((child) => readDroppedEntry(child, [...parentPath, entry.name]))
    );
    return files.flat();
}

export async function loadDroppedFiles(dataTransfer: DataTransfer) {
    const items = Array.from(dataTransfer.items ?? []);
    const entries = items
        .map((item) => item.webkitGetAsEntry?.())
        .filter((entry): entry is FileSystemEntry => entry !== null && entry !== undefined);

    if (entries.length > 0) {
        const droppedFiles = (
            await Promise.all(entries.map((entry) => readDroppedEntry(entry)))
        ).flat();

        if (droppedFiles.length > 0) {
            const importedFiles: ImportedFile[] = [];
            for (const droppedFile of droppedFiles) {
                const file = await loadFile(droppedFile.file);
                if (file) {
                    importedFiles.push({
                        sourceFile: droppedFile.file,
                        file,
                        folderPath: droppedFile.folderPath,
                    });
                }
            }

            const ids = await importFiles(importedFiles);
            if (ids.length > 0) {
                selection.selectFileWhenLoaded(ids[0]);
                boundsManager.fitBoundsOnLoad(ids);
            }
            return;
        }
    }

    const itemFiles = items
        .map((item) => item.getAsFile?.())
        .filter((file): file is File => file !== null && file !== undefined);

    if (itemFiles.length > 0) {
        await loadFiles(itemFiles);
        return;
    }

    if (dataTransfer.files.length > 0) {
        await loadFiles(dataTransfer.files);
    }
}

export async function loadFile(file: File): Promise<GPXFile | null> {
    let result = await new Promise<GPXFile | null>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            try {
                let data = reader.result?.toString() ?? null;
                if (data) {
                    let gpx = parseGPX(data);
                    if (gpx.metadata === undefined) {
                        gpx.metadata = {};
                    }
                    if (gpx.metadata.name === undefined || gpx.metadata.name.trim() === '') {
                        gpx.metadata.name = getReadableFileName(file);
                    }
                    const routeActivity = getRouteActivityFromFile(gpx);
                    if (routeActivity) {
                        gpx._data.routeActivity = routeActivity;
                    }
                    resolve(gpx);
                } else {
                    resolve(null);
                }
            } catch (e) {
                reject(e);
            }
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
    });
    return result;
}

function normalizeRouteActivity(value: string | undefined): string | undefined {
    if (!value) return undefined;

    const normalized = value.trim().toLowerCase();
    if (normalized === '') return undefined;

    if (
        normalized.includes('water') ||
        normalized.includes('canoe') ||
        normalized.includes('kayak')
    ) {
        return 'water';
    }

    if (
        normalized.includes('motor') ||
        normalized.includes('moto') ||
        normalized.includes('nmotorbike')
    ) {
        return 'motorbike';
    }

    if (
        normalized.includes('mountain') ||
        normalized.includes('mtb') ||
        normalized.includes('mountain bike')
    ) {
        return 'mountain_bike';
    }

    if (normalized.includes('gravel')) {
        return 'gravel_bike';
    }

    if (
        normalized.includes('racing') ||
        normalized.includes('road') ||
        normalized.includes('road bike')
    ) {
        return 'racing_bike';
    }

    if (
        normalized.includes('bike') ||
        normalized.includes('cycling') ||
        normalized.includes('bicycle')
    ) {
        return 'bike';
    }

    if (
        normalized.includes('trail run') ||
        normalized.includes('trail_run') ||
        normalized.includes('trail-run') ||
        normalized.includes('hike') ||
        normalized.includes('walk') ||
        normalized.includes('hiking') ||
        normalized.includes('trail')
    ) {
        return 'hike';
    }

    if (
        normalized.includes('foot') ||
        normalized.includes('running') ||
        normalized.includes('run')
    ) {
        return 'foot';
    }

    if (
        normalized.includes('rail') ||
        normalized.includes('train') ||
        normalized.includes('tram')
    ) {
        return 'railway';
    }

    return undefined;
}

function getRouteActivityFromFile(file: GPXFile): string | undefined {
    if (file._data?.routeActivity) {
        return file._data.routeActivity;
    }

    const routes = file.rte ?? [];
    for (const route of routes) {
        const parsed = normalizeRouteActivity(route.type);
        if (parsed) {
            return parsed;
        }
    }

    const tracks = file.trk ?? [];
    for (const track of tracks) {
        const parsed = normalizeRouteActivity(track.type);
        if (parsed) {
            return parsed;
        }
    }

    return undefined;
}

// Helper functions for file operations
export const fileActions = {
    add: (file: GPXFile) => {
        if (file._data.id === undefined) {
            file._data.id = getFileIds(1)[0];
        }
        return fileActionManager.applyGlobal((draft) => {
            draft.set(file._data.id, freeze(file));
        });
    },
    addMultiple: (files: GPXFile[]) => {
        let ids = getFileIds(files.length);
        fileActionManager.applyGlobal((draft) => {
            files.forEach((file, index) => {
                file._data.id = ids[index];
                draft.set(file._data.id, freeze(file));
            });
        });
        return ids;
    },
    duplicateSelection: () => {
        if (get(selection).size === 0) {
            return;
        }
        fileActionManager.applyGlobal((draft) => {
            let ids = getFileIds(get(settings.fileOrder).length);
            let index = 0;
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                if (level === ListLevel.FILE) {
                    let file = fileStateCollection.getFile(fileId);
                    if (file) {
                        let newFile = file.clone();
                        newFile._data.id = ids[index++];
                        // Clear sync identity so the duplicate gets its own sync key
                        // and its own Garmin course slot instead of colliding with the original.
                        delete newFile._data.syncId;
                        delete newFile._data.garminCourseId;
                        draft.set(newFile._data.id, freeze(newFile));
                    }
                } else {
                    let file = draft.get(fileId);
                    if (file) {
                        if (level === ListLevel.TRACK) {
                            for (let item of items) {
                                let trackIndex = (item as ListTrackItem).getTrackIndex();
                                file.replaceTracks(trackIndex + 1, trackIndex, [
                                    file.trk[trackIndex].clone(),
                                ]);
                            }
                        } else if (level === ListLevel.SEGMENT) {
                            for (let item of items) {
                                let trackIndex = (item as ListTrackSegmentItem).getTrackIndex();
                                let segmentIndex = (item as ListTrackSegmentItem).getSegmentIndex();
                                file.replaceTrackSegments(
                                    trackIndex,
                                    segmentIndex + 1,
                                    segmentIndex,
                                    [file.trk[trackIndex].trkseg[segmentIndex].clone()]
                                );
                            }
                        } else if (level === ListLevel.WAYPOINTS) {
                            file.replaceWaypoints(
                                file.wpt.length,
                                file.wpt.length - 1,
                                file.wpt.map((wpt) => wpt.clone())
                            );
                        } else if (level === ListLevel.WAYPOINT) {
                            for (let item of items) {
                                let waypointIndex = (item as ListWaypointItem).getWaypointIndex();
                                file.replaceWaypoints(waypointIndex + 1, waypointIndex, [
                                    file.wpt[waypointIndex].clone(),
                                ]);
                            }
                        }
                    }
                }
            });
        });
    },
    addNewTrack: (fileId: string) => {
        const trackIndex = fileStateCollection.getFile(fileId)?.trk.length ?? 0;

        return fileActionManager
            .applyToFile(fileId, (file) =>
                file.replaceTracks(file.trk.length, file.trk.length, [new Track()])
            )
            .then(() => {
                selection.selectItem(new ListTrackItem(fileId, trackIndex));
            });
    },
    addNewSegment: (fileId: string, trackIndex: number) => {
        const segmentIndex =
            fileStateCollection.getFile(fileId)?.trk[trackIndex]?.trkseg.length ?? 0;

        return fileActionManager
            .applyToFile(fileId, (file) => {
                let track = file.trk[trackIndex];
                track.replaceTrackSegments(track.trkseg.length, track.trkseg.length, [
                    new TrackSegment(),
                ]);
            })
            .then(() => {
                selection.selectItem(new ListTrackSegmentItem(fileId, trackIndex, segmentIndex));
            });
    },
    reverseSelection: () => {
        if (
            !get(selection).hasAnyChildren(new ListRootItem(), true, ['waypoints']) ||
            get(gpxStatistics).global.length <= 1
        ) {
            return;
        }
        fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                let file = draft.get(fileId);
                if (file) {
                    if (level === ListLevel.FILE) {
                        file.reverse();
                    } else if (level === ListLevel.TRACK) {
                        for (let item of items) {
                            let trackIndex = (item as ListTrackItem).getTrackIndex();
                            file.reverseTrack(trackIndex);
                        }
                    } else if (level === ListLevel.SEGMENT) {
                        for (let item of items) {
                            let trackIndex = (item as ListTrackSegmentItem).getTrackIndex();
                            let segmentIndex = (item as ListTrackSegmentItem).getSegmentIndex();
                            file.reverseTrackSegment(trackIndex, segmentIndex);
                        }
                    }
                }
            });
        });
    },
    createRoundTripForSelection() {
        if (!get(selection).hasAnyChildren(new ListRootItem(), true, ['waypoints'])) {
            return;
        }
        fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                let file = draft.get(fileId);
                if (file) {
                    if (level === ListLevel.FILE) {
                        file.roundTrip();
                    } else if (level === ListLevel.TRACK) {
                        for (let item of items) {
                            let trackIndex = (item as ListTrackItem).getTrackIndex();
                            file.roundTripTrack(trackIndex);
                        }
                    } else if (level === ListLevel.SEGMENT) {
                        for (let item of items) {
                            let trackIndex = (item as ListTrackSegmentItem).getTrackIndex();
                            let segmentIndex = (item as ListTrackSegmentItem).getSegmentIndex();
                            file.roundTripTrackSegment(trackIndex, segmentIndex);
                        }
                    }
                }
            });
        });
    },
    mergeSelection: (mergeTraces: boolean, removeGaps: boolean) => {
        fileActionManager.applyGlobal((draft) => {
            let first = true;
            let target: ListItem = new ListRootItem();
            let targetFile: GPXFile | undefined = undefined;
            let toMerge: {
                trk: Track[];
                trkseg: TrackSegment[];
                wpt: Waypoint[];
            } = {
                trk: [],
                trkseg: [],
                wpt: [],
            };
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                let file = draft.get(fileId);
                let originalFile = fileStateCollection.getFile(fileId);
                if (file && originalFile) {
                    if (level === ListLevel.FILE) {
                        toMerge.trk.push(...originalFile.trk.map((track) => track.clone()));
                        for (const wpt of originalFile.wpt) {
                            if (!toMerge.wpt.some((w) => w.equals(wpt))) {
                                toMerge.wpt.push(wpt.clone());
                            }
                        }
                        if (first) {
                            target = items[0];
                            targetFile = file;
                        } else {
                            draft.delete(fileId);
                        }
                    } else {
                        if (level === ListLevel.TRACK) {
                            items.forEach((item, index) => {
                                let trackIndex = (item as ListTrackItem).getTrackIndex();
                                toMerge.trkseg.splice(
                                    0,
                                    0,
                                    ...originalFile.trk[trackIndex].trkseg.map((segment) =>
                                        segment.clone()
                                    )
                                );
                                if (index === items.length - 1) {
                                    // Order is reversed, so the last track is the first one and the one to keep
                                    target = item;
                                    file.trk[trackIndex].trkseg = [];
                                } else {
                                    file.trk.splice(trackIndex, 1);
                                }
                            });
                        } else if (level === ListLevel.SEGMENT) {
                            items.forEach((item, index) => {
                                let trackIndex = (item as ListTrackSegmentItem).getTrackIndex();
                                let segmentIndex = (item as ListTrackSegmentItem).getSegmentIndex();
                                if (index === items.length - 1) {
                                    // Order is reversed, so the last segment is the first one and the one to keep
                                    target = item;
                                }
                                toMerge.trkseg.splice(
                                    0,
                                    0,
                                    originalFile.trk[trackIndex].trkseg[segmentIndex].clone()
                                );
                                file.trk[trackIndex].trkseg.splice(segmentIndex, 1);
                            });
                        }
                        targetFile = file;
                    }
                    first = false;
                }
            });
            if (mergeTraces) {
                let statistics = get(gpxStatistics);
                let speed =
                    statistics.global.speed.moving > 0 ? statistics.global.speed.moving : undefined;
                let startTime: Date | undefined = undefined;
                if (speed !== undefined) {
                    if (
                        statistics.global.length > 0 &&
                        statistics.getTrackPoint(0)!.trkpt.time !== undefined
                    ) {
                        startTime = statistics.getTrackPoint(0)!.trkpt.time;
                    } else {
                        for (let i = 0; i < statistics.global.length; i++) {
                            const point = statistics.getTrackPoint(i)!;
                            if (point.trkpt.time !== undefined) {
                                startTime = new Date(
                                    point.trkpt.time.getTime() -
                                        (1000 * 3600 * point.distance.total) / speed
                                );
                                break;
                            }
                        }
                    }
                }
                if (toMerge.trk.length > 0 && toMerge.trk[0].trkseg.length > 0) {
                    let s = new TrackSegment();
                    toMerge.trk.map((track) => {
                        track.trkseg.forEach((segment) => {
                            s.replaceTrackPoints(
                                s.trkpt.length,
                                s.trkpt.length,
                                segment.trkpt.slice(),
                                speed,
                                startTime,
                                removeGaps
                            );
                        });
                    });
                    toMerge.trk = [toMerge.trk[0]];
                    toMerge.trk[0].trkseg = [s];
                }
                if (toMerge.trkseg.length > 0) {
                    let s = new TrackSegment();
                    toMerge.trkseg.forEach((segment) => {
                        s.replaceTrackPoints(
                            s.trkpt.length,
                            s.trkpt.length,
                            segment.trkpt.slice(),
                            speed,
                            startTime,
                            removeGaps
                        );
                    });
                    toMerge.trkseg = [s];
                }
            }
            if (targetFile) {
                targetFile = targetFile as GPXFile;
                if (target instanceof ListFileItem) {
                    targetFile.replaceTracks(0, targetFile.trk.length - 1, toMerge.trk);
                    targetFile.replaceWaypoints(0, targetFile.wpt.length - 1, toMerge.wpt);
                } else if (target instanceof ListTrackItem) {
                    let trackIndex = target.getTrackIndex();
                    targetFile.replaceTrackSegments(trackIndex, 0, -1, toMerge.trkseg);
                } else if (target instanceof ListTrackSegmentItem) {
                    let trackIndex = target.getTrackIndex();
                    let segmentIndex = target.getSegmentIndex();
                    targetFile.replaceTrackSegments(
                        trackIndex,
                        segmentIndex,
                        segmentIndex - 1,
                        toMerge.trkseg
                    );
                }
            }
        });
    },
    cropSelection: (start: number, end: number) => {
        if (get(selection).size === 0) {
            return;
        }
        fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                let file = draft.get(fileId);
                if (file) {
                    if (level === ListLevel.FILE) {
                        let length = file.getNumberOfTrackPoints();
                        if (start >= length || end < 0) {
                            draft.delete(fileId);
                        } else if (start > 0 || end < length - 1) {
                            file.crop(Math.max(0, start), Math.min(length - 1, end));
                        }
                        start -= length;
                        end -= length;
                    } else if (level === ListLevel.TRACK) {
                        let trackIndices = items.map((item) =>
                            (item as ListTrackItem).getTrackIndex()
                        );
                        file.crop(start, end, trackIndices);
                    } else if (level === ListLevel.SEGMENT) {
                        let trackIndices = [(items[0] as ListTrackSegmentItem).getTrackIndex()];
                        let segmentIndices = items.map((item) =>
                            (item as ListTrackSegmentItem).getSegmentIndex()
                        );
                        file.crop(start, end, trackIndices, segmentIndices);
                    }
                }
            }, false);
        });
    },
    extractSelection: () => {
        return fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                if (level === ListLevel.FILE) {
                    let file = fileStateCollection.getFile(fileId);
                    let statistics = fileStateCollection.getStatistics(fileId);
                    if (file && statistics) {
                        if (file.trk.length > 1) {
                            let fileIds = getFileIds(file.trk.length);
                            let closest = file.wpt.map((wpt) =>
                                getClosestTrackSegments(file, statistics, wpt.getCoordinates())
                            );
                            file.trk.forEach((track, index) => {
                                let newFile = file.clone();
                                let tracks = track.trkseg.map((segment, segmentIndex) => {
                                    let t = track.clone();
                                    t.replaceTrackSegments(0, track.trkseg.length - 1, [segment]);
                                    if (track.name) {
                                        t.name = `${track.name} (${segmentIndex + 1})`;
                                    }
                                    return t;
                                });
                                newFile.replaceTracks(0, file.trk.length - 1, tracks);
                                newFile.replaceWaypoints(
                                    0,
                                    file.wpt.length - 1,
                                    file.wpt.filter((wpt, wptIndex) =>
                                        closest[wptIndex].some(
                                            ([_trackIndex, _segmentIndex]) => _trackIndex === index
                                        )
                                    )
                                );
                                newFile._data.id = fileIds[index];
                                newFile.metadata.name =
                                    track.name ?? `${file.metadata.name} (${index + 1})`;
                                draft.set(newFile._data.id, freeze(newFile));
                            });
                        } else if (file.trk.length === 1) {
                            let fileIds = getFileIds(file.trk[0].trkseg.length);
                            let closest = file.wpt.map((wpt) =>
                                getClosestTrackSegments(file, statistics, wpt.getCoordinates())
                            );
                            file.trk[0].trkseg.forEach((segment, index) => {
                                let newFile = file.clone();
                                newFile.replaceTrackSegments(0, 0, file.trk[0].trkseg.length - 1, [
                                    segment,
                                ]);
                                newFile.replaceWaypoints(
                                    0,
                                    file.wpt.length - 1,
                                    file.wpt.filter((wpt, wptIndex) =>
                                        closest[wptIndex].some(
                                            ([_trackIndex, segmentIndex]) => segmentIndex === index
                                        )
                                    )
                                );
                                newFile._data.id = fileIds[index];
                                newFile.metadata.name = `${file.trk[0].name ?? file.metadata.name} (${index + 1})`;
                                draft.set(newFile._data.id, freeze(newFile));
                            });
                        }
                        draft.delete(fileId);
                    }
                } else if (level === ListLevel.TRACK) {
                    let file = draft.get(fileId);
                    if (file) {
                        for (let item of items) {
                            let trackIndex = (item as ListTrackItem).getTrackIndex();
                            let track = file.trk[trackIndex];
                            let tracks = track.trkseg.map((segment, segmentIndex) => {
                                let t = track.clone();
                                t.replaceTrackSegments(0, track.trkseg.length - 1, [segment]);
                                if (track.name) {
                                    t.name = `${track.name} (${segmentIndex + 1})`;
                                }
                                return t;
                            });
                            file.replaceTracks(trackIndex, trackIndex, tracks);
                        }
                    }
                }
            });
        });
    },
    split(
        splitType: SplitType,
        fileId: string,
        trackIndex: number,
        segmentIndex: number,
        coordinates: Coordinates,
        trkptIndex?: number
    ) {
        return fileActionManager.applyGlobal((draft) => {
            let file = fileStateCollection.getFile(fileId);
            if (file) {
                let segment = file.trk[trackIndex].trkseg[segmentIndex];
                let minIndex = 0;
                if (trkptIndex === undefined) {
                    // Find the point closest to split
                    let closest = getClosestLinePoint(segment.trkpt, coordinates);
                    minIndex = closest._data.index;
                } else {
                    minIndex = trkptIndex;
                }
                let absoluteIndex = minIndex;
                file.forEachSegment((seg, trkIndex, segIndex) => {
                    if (
                        (trkIndex < trackIndex && splitType === SplitType.FILES) ||
                        (trkIndex === trackIndex && segIndex < segmentIndex)
                    ) {
                        absoluteIndex += seg.trkpt.length;
                    }
                });
                if (splitType === SplitType.FILES) {
                    let newFile = draft.get(fileId);
                    if (newFile) {
                        newFile.crop(0, absoluteIndex);
                        let newFile2 = file.clone();
                        newFile2._data.id = getFileIds(1)[0];
                        newFile2.crop(absoluteIndex, file.getNumberOfTrackPoints() - 1);
                        draft.set(newFile2._data.id, freeze(newFile2));
                    }
                } else if (splitType === SplitType.TRACKS) {
                    let newFile = draft.get(fileId);
                    if (newFile) {
                        let start = file.trk[trackIndex].clone();
                        start.crop(0, absoluteIndex);
                        let end = file.trk[trackIndex].clone();
                        end.crop(absoluteIndex, file.trk[trackIndex].getNumberOfTrackPoints() - 1);
                        newFile.replaceTracks(trackIndex, trackIndex, [start, end]);
                    }
                } else if (splitType === SplitType.SEGMENTS) {
                    let newFile = draft.get(fileId);
                    if (newFile) {
                        let start = segment.clone();
                        start.crop(0, minIndex);
                        let end = segment.clone();
                        end.crop(minIndex, segment.trkpt.length - 1);
                        newFile.replaceTrackSegments(trackIndex, segmentIndex, segmentIndex, [
                            start,
                            end,
                        ]);
                    }
                }
            }
        });
    },
    cleanSelection: (
        bounds: [Coordinates, Coordinates],
        inside: boolean,
        deleteTrackPoints: boolean,
        deleteWaypoints: boolean
    ) => {
        if (get(selection).size === 0) {
            return;
        }
        fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                let file = draft.get(fileId);
                if (file) {
                    if (level === ListLevel.FILE) {
                        file.clean(bounds, inside, deleteTrackPoints, deleteWaypoints);
                    } else if (level === ListLevel.TRACK) {
                        let trackIndices = items.map((item) =>
                            (item as ListTrackItem).getTrackIndex()
                        );
                        file.clean(
                            bounds,
                            inside,
                            deleteTrackPoints,
                            deleteWaypoints,
                            trackIndices
                        );
                    } else if (level === ListLevel.SEGMENT) {
                        let trackIndices = [(items[0] as ListTrackSegmentItem).getTrackIndex()];
                        let segmentIndices = items.map((item) =>
                            (item as ListTrackSegmentItem).getSegmentIndex()
                        );
                        file.clean(
                            bounds,
                            inside,
                            deleteTrackPoints,
                            deleteWaypoints,
                            trackIndices,
                            segmentIndices
                        );
                    } else if (level === ListLevel.WAYPOINTS) {
                        file.clean(bounds, inside, false, deleteWaypoints);
                    } else if (level === ListLevel.WAYPOINT) {
                        let waypointIndices = items.map((item) =>
                            (item as ListWaypointItem).getWaypointIndex()
                        );
                        file.clean(bounds, inside, false, deleteWaypoints, [], [], waypointIndices);
                    }
                }
            });
        });
    },
    reduce: (itemsAndPoints: Map<ListItem, TrackPoint[]>) => {
        if (itemsAndPoints.size === 0) {
            return;
        }
        fileActionManager.applyGlobal((draft) => {
            let allItems = Array.from(itemsAndPoints.keys());
            applyToOrderedItemsFromFile(allItems, (fileId, level, items) => {
                let file = draft.get(fileId);
                if (file) {
                    for (let item of items) {
                        if (item instanceof ListTrackSegmentItem) {
                            let trackIndex = item.getTrackIndex();
                            let segmentIndex = item.getSegmentIndex();
                            let points = itemsAndPoints.get(item);
                            if (points) {
                                file.replaceTrackPoints(
                                    trackIndex,
                                    segmentIndex,
                                    0,
                                    file.trk[trackIndex].trkseg[
                                        segmentIndex
                                    ].getNumberOfTrackPoints() - 1,
                                    points
                                );
                            }
                        }
                    }
                }
            });
        });
    },
    addOrUpdateWaypoint: (waypoint: WaypointType, item?: ListWaypointItem) => {
        getElevation([waypoint.attributes]).then((elevation) => {
            if (item) {
                fileActionManager.applyToFile(item.getFileId(), (file) => {
                    let wpt = file.wpt[item.getWaypointIndex()];
                    wpt.name = waypoint.name;
                    wpt.desc = waypoint.desc;
                    wpt.cmt = waypoint.cmt;
                    wpt.sym = waypoint.sym;
                    wpt.link = waypoint.link;
                    wpt.setCoordinates(waypoint.attributes);
                    wpt.ele = elevation[0];
                });
            } else {
                let fileIds = new Set<string>();
                get(selection)
                    .getSelected()
                    .forEach((item) => {
                        fileIds.add(item.getFileId());
                    });
                let wpt = new Waypoint(waypoint);
                wpt.ele = elevation[0];
                if (fileIds.size === 0) {
                    library.createLocation(wpt.toWaypointType());
                    return;
                }
                fileActionManager.applyToFiles(Array.from(fileIds), (file) =>
                    file.replaceWaypoints(file.wpt.length, file.wpt.length, [wpt])
                );
            }
        });
    },
    deleteWaypoint: (fileId: string, waypointIndex: number) => {
        fileActionManager.applyToFile(fileId, (file) =>
            file.replaceWaypoints(waypointIndex, waypointIndex, [])
        );
    },
    setStyleToSelection: (style: LineStyleExtension) => {
        if (get(selection).size === 0) {
            return;
        }
        fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                let file = draft.get(fileId);
                if (file && (level === ListLevel.FILE || level === ListLevel.TRACK)) {
                    if (level === ListLevel.FILE) {
                        file.setStyle(style);
                    } else if (level === ListLevel.TRACK) {
                        if (items.length === file.trk.length) {
                            file.setStyle(style);
                        } else {
                            for (let item of items) {
                                let trackIndex = (item as ListTrackItem).getTrackIndex();
                                file.trk[trackIndex].setStyle(style);
                            }
                        }
                    }
                }
            });
        });
    },
    setHiddenToSelection: (hidden: boolean) => {
        if (get(selection).size === 0) {
            return;
        }
        fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                let file = draft.get(fileId);
                if (file) {
                    if (level === ListLevel.FILE) {
                        file.setHidden(hidden);
                    } else if (level === ListLevel.TRACK) {
                        let trackIndices = items.map((item) =>
                            (item as ListTrackItem).getTrackIndex()
                        );
                        file.setHidden(hidden, trackIndices);
                    } else if (level === ListLevel.SEGMENT) {
                        let trackIndices = [(items[0] as ListTrackSegmentItem).getTrackIndex()];
                        let segmentIndices = items.map((item) =>
                            (item as ListTrackSegmentItem).getSegmentIndex()
                        );
                        file.setHidden(hidden, trackIndices, segmentIndices);
                    } else if (level === ListLevel.WAYPOINTS) {
                        file.setHiddenWaypoints(hidden);
                    } else if (level === ListLevel.WAYPOINT) {
                        let waypointIndices = items.map((item) =>
                            (item as ListWaypointItem).getWaypointIndex()
                        );
                        file.setHiddenWaypoints(hidden, waypointIndices);
                    }
                }
            });
        });
    },
    setHiddenToItem: (item: ListItem, hidden: boolean) => {
        fileActionManager.applyToFile(item.getFileId(), (file) => {
            if (item.level === ListLevel.FILE) {
                file.setHidden(hidden);
            } else if (item.level === ListLevel.TRACK) {
                file.setHidden(hidden, [(item as ListTrackItem).getTrackIndex()]);
            } else if (item.level === ListLevel.SEGMENT) {
                const trackItem = item as ListTrackSegmentItem;
                file.setHidden(hidden, [trackItem.getTrackIndex()], [trackItem.getSegmentIndex()]);
            } else if (item.level === ListLevel.WAYPOINTS) {
                file.setHiddenWaypoints(hidden);
            } else if (item.level === ListLevel.WAYPOINT) {
                file.setHiddenWaypoints(hidden, [(item as ListWaypointItem).getWaypointIndex()]);
            }
        });
    },
    deleteSelection: () => {
        if (get(selection).size === 0) {
            return;
        }
        const fileIdsToDelete: string[] = [];
        selection.applyToOrderedSelectedItemsFromFile((fileId, level) => {
            if (level === ListLevel.FILE) fileIdsToDelete.push(fileId);
        });
        deleteGarminCoursesForFiles(fileIdsToDelete);
        fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                if (level === ListLevel.FILE) {
                    draft.delete(fileId);
                } else {
                    let file = draft.get(fileId);
                    if (file) {
                        if (level === ListLevel.TRACK) {
                            for (let item of items) {
                                let trackIndex = (item as ListTrackItem).getTrackIndex();
                                file.replaceTracks(trackIndex, trackIndex, []);
                            }
                        } else if (level === ListLevel.SEGMENT) {
                            for (let item of items) {
                                let trackIndex = (item as ListTrackSegmentItem).getTrackIndex();
                                let segmentIndex = (item as ListTrackSegmentItem).getSegmentIndex();
                                file.replaceTrackSegments(
                                    trackIndex,
                                    segmentIndex,
                                    segmentIndex,
                                    []
                                );
                            }
                        } else if (level === ListLevel.WAYPOINTS) {
                            file.replaceWaypoints(0, file.wpt.length - 1, []);
                        } else if (level === ListLevel.WAYPOINT) {
                            for (let item of items) {
                                let waypointIndex = (item as ListWaypointItem).getWaypointIndex();
                                file.replaceWaypoints(waypointIndex, waypointIndex, []);
                            }
                        }
                    }
                }
            });
        });
    },
    addElevationToSelection: async () => {
        if (get(selection).size === 0) {
            return;
        }
        let points: (TrackPoint | Waypoint)[] = [];
        selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
            let file = fileStateCollection.getFile(fileId);
            if (file) {
                if (level === ListLevel.FILE) {
                    points.push(...file.getTrackPoints());
                    points.push(...file.wpt);
                } else if (level === ListLevel.TRACK) {
                    let trackIndices = items.map((item) => (item as ListTrackItem).getTrackIndex());
                    trackIndices.forEach((trackIndex) => {
                        points.push(...file.trk[trackIndex].getTrackPoints());
                    });
                } else if (level === ListLevel.SEGMENT) {
                    let trackIndex = (items[0] as ListTrackSegmentItem).getTrackIndex();
                    let segmentIndices = items.map((item) =>
                        (item as ListTrackSegmentItem).getSegmentIndex()
                    );
                    segmentIndices.forEach((segmentIndex) => {
                        points.push(...file.trk[trackIndex].trkseg[segmentIndex].getTrackPoints());
                    });
                } else if (level === ListLevel.WAYPOINTS) {
                    points.push(...file.wpt);
                } else if (level === ListLevel.WAYPOINT) {
                    let waypointIndices = items.map((item) =>
                        (item as ListWaypointItem).getWaypointIndex()
                    );
                    points.push(...waypointIndices.map((waypointIndex) => file.wpt[waypointIndex]));
                }
            }
        });
        if (points.length === 0) {
            return;
        }
        try {
            const elevations = await getElevation(points);
            fileActionManager.applyGlobal((draft) => {
                selection.applyToOrderedSelectedItemsFromFile((fileId, level, items) => {
                    let file = draft.get(fileId);
                    if (file) {
                        if (level === ListLevel.FILE) {
                            file.addElevation(elevations);
                        } else if (level === ListLevel.TRACK) {
                            let trackIndices = items.map((item) =>
                                (item as ListTrackItem).getTrackIndex()
                            );
                            file.addElevation(elevations, trackIndices, undefined, []);
                        } else if (level === ListLevel.SEGMENT) {
                            let trackIndices = [(items[0] as ListTrackSegmentItem).getTrackIndex()];
                            let segmentIndices = items.map((item) =>
                                (item as ListTrackSegmentItem).getSegmentIndex()
                            );
                            file.addElevation(elevations, trackIndices, segmentIndices, []);
                        } else if (level === ListLevel.WAYPOINTS) {
                            file.addElevation(elevations, [], [], undefined);
                        } else if (level === ListLevel.WAYPOINT) {
                            let waypointIndices = items.map((item) =>
                                (item as ListWaypointItem).getWaypointIndex()
                            );
                            file.addElevation(elevations, [], [], waypointIndices);
                        }
                    }
                });
            });
            toast.success('Requested elevation data for the selection.');
        } catch (error) {
            console.error('Failed to request elevation data:', error);
            toast.error('Failed to request elevation data.');
        }
    },
    recalculateSurfaceToSelection: async () => {
        if (get(selection).size === 0) {
            return;
        }

        const points = getSelectedTrackPoints();
        if (points.length === 0) {
            return;
        }

        try {
            const features = await loadHighwaysForTrackPoints(points, (partialFeatures) => {
                applySurfaceMetadataToCurrentSelection(buildPathGrid(partialFeatures));
            });
            if (features.length === 0) {
                toast.error('No path data found for the selected track.');
                return;
            }
            applySurfaceMetadataToCurrentSelection(buildPathGrid(features));

            toast.success('Recalculated surface and category for the selected track.');
        } catch (error) {
            console.error('Failed to recalculate surface data:', error);
            toast.error('Failed to recalculate surface and category.');
        }
    },
    deleteSelectedFiles: () => {
        if (get(selection).size === 0) {
            return;
        }
        const fileIdsToDelete: string[] = [];
        selection.applyToOrderedSelectedItemsFromFile((fileId) => fileIdsToDelete.push(fileId));
        deleteGarminCoursesForFiles(fileIdsToDelete);
        fileActionManager.applyGlobal((draft) => {
            selection.applyToOrderedSelectedItemsFromFile((fileId, _level, _items) => {
                draft.delete(fileId);
            });
        });
    },
    deleteAllFiles: () => {
        const allFileIds = Array.from(get(fileStateCollection).keys());
        deleteGarminCoursesForFiles(allFileIds);
        fileActionManager.applyGlobal((draft) => {
            draft.clear();
        });
    },
};

export function pasteSelection() {
    let fromItems = get(copied);
    if (fromItems === undefined || fromItems.length === 0) {
        return;
    }

    let selected = get(selection).getSelected();
    if (selected.length === 0) {
        selected = [new ListRootItem()];
    }

    let fromParent = fromItems[0].getParent();
    let toParent = selected[selected.length - 1];

    let startIndex: number | undefined = undefined;

    if (fromItems[0].level === toParent.level) {
        if (
            toParent instanceof ListTrackItem ||
            toParent instanceof ListTrackSegmentItem ||
            toParent instanceof ListWaypointItem
        ) {
            startIndex = toParent.getId() + 1;
        }
        toParent = toParent.getParent();
    }

    let toItems: ListItem[] = [];
    if (toParent.level === ListLevel.ROOT) {
        let fileIds = getFileIds(fromItems.length);
        fileIds.forEach((fileId) => {
            toItems.push(new ListFileItem(fileId));
        });
    } else {
        let toFile = fileStateCollection.getFile(toParent.getFileId());
        if (toFile) {
            fromItems.forEach((item, index) => {
                if (toParent instanceof ListFileItem) {
                    if (item instanceof ListTrackItem || item instanceof ListTrackSegmentItem) {
                        toItems.push(
                            new ListTrackItem(
                                toParent.getFileId(),
                                (startIndex ?? toFile.trk.length) + index
                            )
                        );
                    } else if (item instanceof ListWaypointsItem) {
                        toItems.push(new ListWaypointsItem(toParent.getFileId()));
                    } else if (item instanceof ListWaypointItem) {
                        toItems.push(
                            new ListWaypointItem(
                                toParent.getFileId(),
                                (startIndex ?? toFile.wpt.length) + index
                            )
                        );
                    }
                } else if (toParent instanceof ListTrackItem) {
                    if (item instanceof ListTrackSegmentItem) {
                        let toTrackIndex = toParent.getTrackIndex();
                        toItems.push(
                            new ListTrackSegmentItem(
                                toParent.getFileId(),
                                toTrackIndex,
                                (startIndex ?? toFile.trk[toTrackIndex].trkseg.length) + index
                            )
                        );
                    }
                } else if (toParent instanceof ListWaypointsItem) {
                    if (item instanceof ListWaypointItem) {
                        toItems.push(
                            new ListWaypointItem(
                                toParent.getFileId(),
                                (startIndex ?? toFile.wpt.length) + index
                            )
                        );
                    }
                }
            });
        }
    }

    if (fromItems.length === toItems.length) {
        moveItems(fromParent, toParent, fromItems, toItems, get(cut));
        selection.resetCopied();
    }
}

export function moveItems(
    fromParent: ListItem,
    toParent: ListItem,
    fromItems: ListItem[],
    toItems: ListItem[],
    remove: boolean = true
) {
    if (fromItems.length === 0) {
        return;
    }

    sortItems(fromItems, false);
    sortItems(toItems, false);

    let context: (GPXFile | Track | TrackSegment | Waypoint[] | Waypoint)[] = [];
    fromItems.forEach((item) => {
        let file = fileStateCollection.getFile(item.getFileId());
        if (file) {
            if (item instanceof ListFileItem) {
                context.push(file.clone());
            } else if (item instanceof ListTrackItem && item.getTrackIndex() < file.trk.length) {
                context.push(file.trk[item.getTrackIndex()].clone());
            } else if (
                item instanceof ListTrackSegmentItem &&
                item.getTrackIndex() < file.trk.length &&
                item.getSegmentIndex() < file.trk[item.getTrackIndex()].trkseg.length
            ) {
                context.push(file.trk[item.getTrackIndex()].trkseg[item.getSegmentIndex()].clone());
            } else if (item instanceof ListWaypointsItem) {
                context.push(file.wpt.map((wpt) => wpt.clone()));
            } else if (
                item instanceof ListWaypointItem &&
                item.getWaypointIndex() < file.wpt.length
            ) {
                context.push(file.wpt[item.getWaypointIndex()].clone());
            }
        }
    });

    if (remove && !(fromParent instanceof ListRootItem)) {
        sortItems(fromItems, true);
    }

    let files = [fromParent.getFileId(), toParent.getFileId()];
    let callbacks = [
        (
            file: WritableDraft<GPXFile>,
            _context: (GPXFile | Track | TrackSegment | Waypoint[] | Waypoint)[]
        ) => {
            fromItems.forEach((item) => {
                if (item instanceof ListTrackItem) {
                    file.replaceTracks(item.getTrackIndex(), item.getTrackIndex(), []);
                } else if (item instanceof ListTrackSegmentItem) {
                    file.replaceTrackSegments(
                        item.getTrackIndex(),
                        item.getSegmentIndex(),
                        item.getSegmentIndex(),
                        []
                    );
                } else if (item instanceof ListWaypointsItem) {
                    file.replaceWaypoints(0, file.wpt.length - 1, []);
                } else if (item instanceof ListWaypointItem) {
                    file.replaceWaypoints(item.getWaypointIndex(), item.getWaypointIndex(), []);
                }
            });
        },
        (
            file: WritableDraft<GPXFile>,
            context: (GPXFile | Track | TrackSegment | Waypoint[] | Waypoint)[]
        ) => {
            toItems.forEach((item, i) => {
                if (item instanceof ListTrackItem) {
                    if (context[i] instanceof Track) {
                        file.replaceTracks(item.getTrackIndex(), item.getTrackIndex() - 1, [
                            context[i],
                        ]);
                    } else if (context[i] instanceof TrackSegment) {
                        file.replaceTracks(item.getTrackIndex(), item.getTrackIndex() - 1, [
                            new Track({
                                trkseg: [context[i]],
                            }),
                        ]);
                    }
                } else if (
                    item instanceof ListTrackSegmentItem &&
                    context[i] instanceof TrackSegment
                ) {
                    file.replaceTrackSegments(
                        item.getTrackIndex(),
                        item.getSegmentIndex(),
                        item.getSegmentIndex() - 1,
                        [context[i]]
                    );
                } else if (item instanceof ListWaypointsItem) {
                    if (
                        Array.isArray(context[i]) &&
                        context[i].length > 0 &&
                        context[i][0] instanceof Waypoint
                    ) {
                        file.replaceWaypoints(file.wpt.length, file.wpt.length - 1, context[i]);
                    } else if (context[i] instanceof Waypoint) {
                        file.replaceWaypoints(file.wpt.length, file.wpt.length - 1, [context[i]]);
                    }
                } else if (item instanceof ListWaypointItem && context[i] instanceof Waypoint) {
                    file.replaceWaypoints(item.getWaypointIndex(), item.getWaypointIndex() - 1, [
                        context[i],
                    ]);
                }
            });
        },
    ];

    if (fromParent instanceof ListRootItem) {
        files = [];
        callbacks = [];
    } else if (!remove) {
        files.splice(0, 1);
        callbacks.splice(0, 1);
    }

    fileActionManager.applyEachToFilesAndGlobal(
        files,
        callbacks,
        (files, context: (GPXFile | Track | TrackSegment | Waypoint[] | Waypoint)[]) => {
            toItems.forEach((item, i) => {
                if (item instanceof ListFileItem) {
                    if (context[i] instanceof GPXFile) {
                        let newFile = context[i];
                        if (remove) {
                            files.delete(newFile._data.id);
                        } else {
                            // Copy (not cut): clear sync identity so the paste gets its own
                            // sync key and Garmin course slot instead of colliding with the original.
                            delete newFile._data.syncId;
                            delete newFile._data.garminCourseId;
                        }
                        newFile._data.id = item.getFileId();
                        files.set(item.getFileId(), freeze(newFile));
                    } else if (context[i] instanceof Track) {
                        let newFile = newGPXFile();
                        newFile._data.id = item.getFileId();
                        if (context[i].name) {
                            newFile.metadata.name = context[i].name;
                        }
                        newFile.replaceTracks(0, 0, [context[i]]);
                        files.set(item.getFileId(), freeze(newFile));
                    } else if (context[i] instanceof TrackSegment) {
                        let newFile = newGPXFile();
                        newFile._data.id = item.getFileId();
                        newFile.replaceTracks(0, 0, [
                            new Track({
                                trkseg: [context[i]],
                            }),
                        ]);
                        files.set(item.getFileId(), freeze(newFile));
                    }
                }
            });
        },
        context
    );

    selection.set(toItems);
}
