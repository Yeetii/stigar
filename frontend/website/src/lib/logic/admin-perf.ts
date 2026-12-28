import type {
    PerfBatterySnapshot,
    PerfBucketContext,
    PerfFrameStats,
    PerfLongTaskStats,
    PerfMapStats,
    PerfMemorySnapshot,
    PerfOperationStats,
} from '#lib/perf/perf-model.js';

export type PerfContextView = PerfBucketContext;

export type PerfDeviceView = {
    userAgent: string;
    platform: string;
    language: string;
    viewportWidth: number;
    viewportHeight: number;
    screenWidth: number;
    screenHeight: number;
    devicePixelRatio: number;
    hardwareConcurrency: number | null;
    deviceMemoryGb: number | null;
    touchPoints: number;
    coarsePointer: boolean;
    reducedMotion: boolean;
    webglRenderer: string | null;
    webglVendor: string | null;
    batterySupported: boolean;
    standaloneDisplayMode: boolean;
};

export type PerfBucketView = {
    start: string;
    timestampMs: number;
    durationMs: number;
    visibleMs: number;
    interactions: { pointer: number; key: number; wheel: number };
    frames: PerfFrameStats;
    longTasks: PerfLongTaskStats;
    map: PerfMapStats;
    operations: Record<string, PerfOperationStats>;
    memory: PerfMemorySnapshot | null;
    battery: PerfBatterySnapshot | null;
    context: PerfContextView;
};

export type PerfReportView = {
    id: number;
    sessionId: string;
    appVersion: string | null;
    receivedAt: string | null;
    startedAt: string | null;
    endedAt: string | null;
    durationMs: number;
    device: PerfDeviceView;
    buckets: PerfBucketView[];
};

export type PerfOperationSummary = {
    name: string;
    count: number;
    totalMs: number;
    maxMs: number;
    msPerSec: number;
};

export type PerfReportSummary = {
    bucketCount: number;
    durationMs: number;
    visibleMs: number;
    sampledFrames: number;
    avgFps: number | null;
    p95FrameGapMs: number | null;
    jankPct: number | null;
    longTaskCount: number;
    longTaskTotalMs: number;
    longTaskMsPerMin: number | null;
    mapRenders: number;
    mapRendersPerSec: number | null;
    operations: PerfOperationSummary[];
};

export type PerfChartSeries = {
    name: string;
    values: (number | null)[];
};

export type PerfChartData = {
    labels: string[];
    frameSeries: PerfChartSeries[];
    activitySeries: PerfChartSeries[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toNumber(value: unknown, fallback = 0): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function toNullableNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toBoolean(value: unknown, fallback = false): boolean {
    return typeof value === 'boolean' ? value : fallback;
}

function toText(value: unknown, fallback = ''): string {
    return typeof value === 'string' ? value : fallback;
}

function toNullableText(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 ? value : null;
}

function round(value: number, digits = 1): number {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
}

function normalizeDevice(value: unknown): PerfDeviceView {
    const raw = isRecord(value) ? value : {};
    const viewport = isRecord(raw.viewport) ? raw.viewport : {};
    const screen = isRecord(raw.screen) ? raw.screen : {};
    return {
        userAgent: toText(raw.userAgent),
        platform: toText(raw.platform),
        language: toText(raw.language),
        viewportWidth: toNumber(viewport.width),
        viewportHeight: toNumber(viewport.height),
        screenWidth: toNumber(screen.width),
        screenHeight: toNumber(screen.height),
        devicePixelRatio: toNumber(raw.devicePixelRatio, 1),
        hardwareConcurrency: toNullableNumber(raw.hardwareConcurrency),
        deviceMemoryGb: toNullableNumber(raw.deviceMemoryGb),
        touchPoints: toNumber(raw.touchPoints),
        coarsePointer: toBoolean(raw.coarsePointer),
        reducedMotion: toBoolean(raw.reducedMotion),
        webglRenderer: toNullableText(raw.webglRenderer),
        webglVendor: toNullableText(raw.webglVendor),
        batterySupported: toBoolean(raw.batterySupported),
        standaloneDisplayMode: toBoolean(raw.standaloneDisplayMode),
    };
}

function normalizeContext(value: unknown): PerfContextView {
    const raw = isRecord(value) ? value : {};
    const center =
        Array.isArray(raw.center) && raw.center.length === 2
            ? ([toNumber(raw.center[0]), toNumber(raw.center[1])] as [number, number])
            : null;
    const overlays = Array.isArray(raw.activeOverlayPackages)
        ? raw.activeOverlayPackages.filter((item): item is string => typeof item === 'string')
        : [];
    return {
        path: toText(raw.path),
        visible: toBoolean(raw.visible, true),
        online: toBoolean(raw.online, true),
        serviceWorkerControlled: toBoolean(raw.serviceWorkerControlled),
        basemap: toText(raw.basemap, 'unknown'),
        activeOverlayPackages: overlays,
        terrainSource: toText(raw.terrainSource, 'none'),
        terrainActive: toBoolean(raw.terrainActive),
        showWeatherRadar: toBoolean(raw.showWeatherRadar),
        showExploredTrails: toBoolean(raw.showExploredTrails),
        showPeaks: toBoolean(raw.showPeaks),
        showProtectedAreas: toBoolean(raw.showProtectedAreas),
        zoom: toNullableNumber(raw.zoom),
        pitch: toNullableNumber(raw.pitch),
        bearing: toNullableNumber(raw.bearing),
        projection: toNullableText(raw.projection),
        mapLoaded: toBoolean(raw.mapLoaded),
        center,
    };
}

function normalizeFrames(value: unknown): PerfFrameStats {
    const raw = isRecord(value) ? value : {};
    return {
        count: toNumber(raw.count),
        p50: toNumber(raw.p50),
        p95: toNumber(raw.p95),
        p99: toNumber(raw.p99),
        max: toNumber(raw.max),
        jank50: toNumber(raw.jank50),
        jank100: toNumber(raw.jank100),
    };
}

function normalizeLongTasks(value: unknown): PerfLongTaskStats {
    const raw = isRecord(value) ? value : {};
    return {
        count: toNumber(raw.count),
        totalMs: toNumber(raw.totalMs),
        maxMs: toNumber(raw.maxMs),
    };
}

function normalizeMapStats(value: unknown): PerfMapStats {
    const raw = isRecord(value) ? value : {};
    return {
        renders: toNumber(raw.renders),
        moveEvents: toNumber(raw.moveEvents),
        moveEndEvents: toNumber(raw.moveEndEvents),
        idleEvents: toNumber(raw.idleEvents),
        sourceDataEvents: toNumber(raw.sourceDataEvents),
        errorEvents: toNumber(raw.errorEvents),
    };
}

function normalizeOperations(value: unknown): Record<string, PerfOperationStats> {
    if (!isRecord(value)) return {};
    const result: Record<string, PerfOperationStats> = {};
    for (const [name, entry] of Object.entries(value)) {
        if (!isRecord(entry)) continue;
        result[name] = {
            count: toNumber(entry.count),
            totalMs: toNumber(entry.totalMs),
            maxMs: toNumber(entry.maxMs),
        };
    }
    return result;
}

function normalizeMemory(value: unknown): PerfMemorySnapshot | null {
    if (!isRecord(value)) return null;
    const used = toNullableNumber(value.usedJSHeapSize);
    const total = toNullableNumber(value.totalJSHeapSize);
    if (used === null || total === null) return null;
    return { usedJSHeapSize: used, totalJSHeapSize: total };
}

function normalizeBattery(value: unknown): PerfBatterySnapshot | null {
    if (!isRecord(value)) return null;
    const level = toNullableNumber(value.level);
    if (level === null) return null;
    return { level, charging: toBoolean(value.charging) };
}

function normalizeBucket(value: unknown): PerfBucketView | null {
    if (!isRecord(value)) return null;
    const start = toText(value.start);
    const timestampMs = Date.parse(start);
    const interactions = isRecord(value.interactions) ? value.interactions : {};
    return {
        start,
        timestampMs: Number.isFinite(timestampMs) ? timestampMs : 0,
        durationMs: toNumber(value.durationMs),
        visibleMs: toNumber(value.visibleMs),
        interactions: {
            pointer: toNumber(interactions.pointer),
            key: toNumber(interactions.key),
            wheel: toNumber(interactions.wheel),
        },
        frames: normalizeFrames(value.frames),
        longTasks: normalizeLongTasks(value.longTasks),
        map: normalizeMapStats(value.map),
        operations: normalizeOperations(value.operations),
        memory: normalizeMemory(value.memory),
        battery: normalizeBattery(value.battery),
        context: normalizeContext(value.context),
    };
}

function normalizeReport(value: unknown): PerfReportView | null {
    if (!isRecord(value)) return null;
    const id = toNullableNumber(value.id);
    if (id === null) return null;
    const payload = isRecord(value.payload) ? value.payload : value;
    const rawBuckets = Array.isArray(payload.buckets) ? payload.buckets : [];
    const buckets = rawBuckets
        .map((bucket) => normalizeBucket(bucket))
        .filter((bucket): bucket is PerfBucketView => bucket !== null);
    const durationMs = buckets.reduce((sum, bucket) => sum + bucket.durationMs, 0);
    const sessionId = toNullableText(value.sessionId) ?? toNullableText(payload.sessionId) ?? '';
    return {
        id,
        sessionId,
        appVersion: toNullableText(value.appVersion) ?? toNullableText(payload.appVersion),
        receivedAt: toNullableText(value.receivedAtUtc) ?? toNullableText(value.receivedAt),
        startedAt:
            toNullableText(value.startedAtUtc) ??
            toNullableText(payload.startedAt) ??
            buckets[0]?.start ??
            null,
        endedAt:
            toNullableText(value.endedAtUtc) ??
            toNullableText(payload.endedAt) ??
            buckets[buckets.length - 1]?.start ??
            null,
        durationMs,
        device: normalizeDevice(payload.device),
        buckets,
    };
}

export function normalizePerfReportsResponse(payload: unknown): PerfReportView[] {
    const rawReports = Array.isArray(payload)
        ? payload
        : isRecord(payload) && Array.isArray(payload.reports)
          ? payload.reports
          : [];
    return rawReports
        .map((entry) => normalizeReport(entry))
        .filter((report): report is PerfReportView => report !== null);
}

export function summarizePerfReport(report: PerfReportView): PerfReportSummary {
    const buckets = report.buckets;
    const durationMs = buckets.reduce((sum, bucket) => sum + bucket.durationMs, 0);
    const visibleMs = buckets.reduce((sum, bucket) => sum + bucket.visibleMs, 0);
    const effectiveMs = visibleMs > 0 ? visibleMs : durationMs;
    const seconds = Math.max(1, effectiveMs / 1000);

    let sampledFrames = 0;
    let weightedP50 = 0;
    let weightedP95 = 0;
    let jankFrames = 0;
    let longTaskCount = 0;
    let longTaskTotalMs = 0;
    let mapRenders = 0;
    const operationTotals = new Map<string, { count: number; totalMs: number; maxMs: number }>();

    for (const bucket of buckets) {
        const frameCount = bucket.frames.count;
        if (frameCount > 0) {
            sampledFrames += frameCount;
            weightedP50 += bucket.frames.p50 * frameCount;
            weightedP95 += bucket.frames.p95 * frameCount;
            jankFrames += bucket.frames.jank50;
        }
        longTaskCount += bucket.longTasks.count;
        longTaskTotalMs += bucket.longTasks.totalMs;
        mapRenders += bucket.map.renders;
        for (const [name, stats] of Object.entries(bucket.operations)) {
            const existing = operationTotals.get(name);
            if (existing) {
                existing.count += stats.count;
                existing.totalMs += stats.totalMs;
                existing.maxMs = Math.max(existing.maxMs, stats.maxMs);
            } else {
                operationTotals.set(name, { ...stats });
            }
        }
    }

    const operations: PerfOperationSummary[] = [...operationTotals.entries()]
        .map(([name, stats]) => ({
            name,
            count: stats.count,
            totalMs: round(stats.totalMs, 1),
            maxMs: round(stats.maxMs, 1),
            msPerSec: round(stats.totalMs / seconds, 2),
        }))
        .sort((a, b) => b.totalMs - a.totalMs || a.name.localeCompare(b.name));

    return {
        bucketCount: buckets.length,
        durationMs,
        visibleMs,
        sampledFrames,
        avgFps: sampledFrames > 0 ? round(1000 / (weightedP50 / sampledFrames), 1) : null,
        p95FrameGapMs: sampledFrames > 0 ? round(weightedP95 / sampledFrames, 1) : null,
        jankPct: sampledFrames > 0 ? round((jankFrames / sampledFrames) * 100, 1) : null,
        longTaskCount,
        longTaskTotalMs: round(longTaskTotalMs, 1),
        longTaskMsPerMin: round(longTaskTotalMs / (seconds / 60), 1),
        mapRenders,
        mapRendersPerSec: round(mapRenders / seconds, 2),
        operations,
    };
}

export function buildPerfChartData(report: PerfReportView): PerfChartData {
    const labels = report.buckets.map((bucket) => bucket.start);
    const medianFps: (number | null)[] = [];
    const p95Fps: (number | null)[] = [];
    const rendersPerSec: (number | null)[] = [];
    const longTaskMsPerSec: (number | null)[] = [];
    const operationsMsPerSec: (number | null)[] = [];

    for (const bucket of report.buckets) {
        const seconds = bucket.durationMs > 0 ? bucket.durationMs / 1000 : 0;
        medianFps.push(bucket.frames.p50 > 0 ? round(1000 / bucket.frames.p50, 1) : null);
        p95Fps.push(bucket.frames.p95 > 0 ? round(1000 / bucket.frames.p95, 1) : null);
        rendersPerSec.push(seconds > 0 ? round(bucket.map.renders / seconds, 2) : null);
        longTaskMsPerSec.push(seconds > 0 ? round(bucket.longTasks.totalMs / seconds, 1) : null);
        const operationsMs = Object.values(bucket.operations).reduce(
            (sum, stats) => sum + stats.totalMs,
            0
        );
        operationsMsPerSec.push(seconds > 0 ? round(operationsMs / seconds, 1) : null);
    }

    return {
        labels,
        frameSeries: [
            { name: 'FPS (median frame)', values: medianFps },
            { name: 'FPS (p95 frame)', values: p95Fps },
        ],
        activitySeries: [
            { name: 'Map renders/s', values: rendersPerSec },
            { name: 'Long tasks ms/s', values: longTaskMsPerSec },
            { name: 'Instrumented ops ms/s', values: operationsMsPerSec },
        ],
    };
}

export function formatPerfDuration(valueMs: number): string {
    if (!Number.isFinite(valueMs) || valueMs <= 0) return '0s';
    if (valueMs < 1000) return `${Math.round(valueMs)}ms`;
    if (valueMs < 60_000) return `${round(valueMs / 1000, 1)}s`;
    const minutes = Math.floor(valueMs / 60_000);
    const seconds = Math.round((valueMs % 60_000) / 1000);
    return `${minutes}m ${seconds}s`;
}

export function formatPerfBytes(value: number): string {
    if (!Number.isFinite(value) || value <= 0) return '0 B';
    if (value < 1024) return `${Math.round(value)} B`;
    if (value < 1024 * 1024) return `${round(value / 1024, 1)} KB`;
    return `${round(value / (1024 * 1024), 1)} MB`;
}
