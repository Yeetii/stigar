/**
 * Shared types for mobile performance telemetry. Kept free of browser and
 * Svelte imports so the recorder, queue and admin logic can be unit tested.
 */

export type PerfFrameStats = {
    count: number;
    p50: number;
    p95: number;
    p99: number;
    max: number;
    /** Frame gaps slower than 50ms (below ~20fps). */
    jank50: number;
    /** Frame gaps slower than 100ms (below 10fps). */
    jank100: number;
};

export type PerfOperationStats = {
    count: number;
    totalMs: number;
    maxMs: number;
};

export type PerfMapStats = {
    renders: number;
    moveEvents: number;
    moveEndEvents: number;
    idleEvents: number;
    sourceDataEvents: number;
    errorEvents: number;
};

export type PerfLongTaskStats = {
    count: number;
    totalMs: number;
    maxMs: number;
};

export type PerfMemorySnapshot = {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
};

export type PerfBatterySnapshot = {
    level: number;
    charging: boolean;
};

export type PerfBucketContext = {
    path: string;
    visible: boolean;
    online: boolean;
    serviceWorkerControlled: boolean;
    basemap: string;
    activeOverlayPackages: string[];
    terrainSource: string;
    terrainActive: boolean;
    showWeatherRadar: boolean;
    showExploredTrails: boolean;
    showPeaks: boolean;
    showProtectedAreas: boolean;
    zoom: number | null;
    pitch: number | null;
    bearing: number | null;
    projection: string | null;
    mapLoaded: boolean;
    center: [number, number] | null;
};

export type PerfBucket = {
    /** ISO timestamp of the bucket start (wall clock). */
    start: string;
    durationMs: number;
    visibleMs: number;
    interactions: {
        pointer: number;
        key: number;
        wheel: number;
    };
    frames: PerfFrameStats;
    longTasks: PerfLongTaskStats;
    map: PerfMapStats;
    operations: Record<string, PerfOperationStats>;
    memory?: PerfMemorySnapshot;
    battery?: PerfBatterySnapshot;
    context: PerfBucketContext;
};

export type PerfDeviceInfo = {
    userAgent: string;
    platform: string;
    language: string;
    viewport: { width: number; height: number };
    screen: { width: number; height: number };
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

export type PerfReport = {
    schemaVersion: 1;
    sessionId: string;
    appVersion: string | null;
    startedAt: string;
    endedAt: string;
    device: PerfDeviceInfo;
    buckets: PerfBucket[];
};

export function roundMs(value: number): number {
    return Math.round(value * 10) / 10;
}

function percentile(sorted: number[], fraction: number): number {
    if (sorted.length === 0) return 0;
    const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1);
    return sorted[Math.max(0, index)];
}

export function computeFrameStats(gaps: number[]): PerfFrameStats {
    if (gaps.length === 0) {
        return { count: 0, p50: 0, p95: 0, p99: 0, max: 0, jank50: 0, jank100: 0 };
    }

    const sorted = [...gaps].sort((a, b) => a - b);
    let jank50 = 0;
    let jank100 = 0;
    for (const gap of gaps) {
        if (gap > 50) jank50++;
        if (gap > 100) jank100++;
    }

    return {
        count: gaps.length,
        p50: roundMs(percentile(sorted, 0.5)),
        p95: roundMs(percentile(sorted, 0.95)),
        p99: roundMs(percentile(sorted, 0.99)),
        max: roundMs(sorted[sorted.length - 1]),
        jank50,
        jank100,
    };
}

export function createEmptyContext(): PerfBucketContext {
    return {
        path: '',
        visible: true,
        online: true,
        serviceWorkerControlled: false,
        basemap: 'unknown',
        activeOverlayPackages: [],
        terrainSource: 'none',
        terrainActive: false,
        showWeatherRadar: false,
        showExploredTrails: false,
        showPeaks: false,
        showProtectedAreas: false,
        zoom: null,
        pitch: null,
        bearing: null,
        projection: null,
        mapLoaded: false,
        center: null,
    };
}

export function createEmptyDeviceInfo(): PerfDeviceInfo {
    return {
        userAgent: '',
        platform: '',
        language: '',
        viewport: { width: 0, height: 0 },
        screen: { width: 0, height: 0 },
        devicePixelRatio: 1,
        hardwareConcurrency: null,
        deviceMemoryGb: null,
        touchPoints: 0,
        coarsePointer: false,
        reducedMotion: false,
        webglRenderer: null,
        webglVendor: null,
        batterySupported: false,
        standaloneDisplayMode: false,
    };
}
