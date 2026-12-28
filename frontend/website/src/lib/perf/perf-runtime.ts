import { version } from '$app/env';
import * as maplibregl from 'maplibre-gl';
import { get } from 'svelte/store';
import { config } from '#lib/config.js';
import { settings } from '#lib/logic/settings.js';
import { map } from '#lib/components/map/map.js';
import { PerfRecorder } from './perf-recorder.js';
import { PerfQueue, type MinimalStorage } from './perf-queue.js';
import { setPerfOperationSink, startPerfTimer } from './perf-sink.js';
import {
    createEmptyDeviceInfo,
    type PerfBatterySnapshot,
    type PerfBucket,
    type PerfBucketContext,
    type PerfDeviceInfo,
    type PerfMemorySnapshot,
    type PerfReport,
} from './perf-model.js';

const BUCKET_MS = 5000;
const FLUSH_INTERVAL_MS = 30000;
/** How long the rAF frame sampler keeps running after the last activity. */
const FRAME_SAMPLER_IDLE_MS = 6000;
const TICK_INTERVAL_MS = 1000;
/** Keep keepalive requests under the browser's ~64KB payload limit. */
const KEEPALIVE_MAX_BYTES = 60000;

type SourceWithSetData = { setData?: (data: unknown) => unknown };
type MapEventTarget = {
    on: (type: string, listener: () => void) => void;
    off: (type: string, listener: () => void) => void;
};

let activeRuntime: PerfRuntime | null = null;
let geoJsonInstrumented = false;
const wrappedSources = new WeakSet<object>();

function nowMono(): number {
    return performance.now();
}

function round(value: number, digits: number): number {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
}

function createSessionId(): string {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
        }
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
            const bytes = crypto.getRandomValues(new Uint8Array(8));
            const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
            return `perf-${Date.now().toString(36)}-${suffix}`;
        }
    } catch {
        // Fall through to the timestamp fallback.
    }
    return `perf-${Date.now().toString(36)}-fallback`;
}

function getLocalStorage(): MinimalStorage | null {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
        return null;
    }
}

function readWebGlInfo(): { renderer: string | null; vendor: string | null } {
    try {
        const canvas = document.createElement('canvas');
        const gl = (canvas.getContext('webgl2') ??
            canvas.getContext('webgl')) as WebGLRenderingContext | null;
        if (!gl) return { renderer: null, vendor: null };
        const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = debugInfo
            ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
            : gl.getParameter(gl.RENDERER);
        const vendor = debugInfo
            ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)
            : gl.getParameter(gl.VENDOR);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return {
            renderer: renderer == null ? null : String(renderer),
            vendor: vendor == null ? null : String(vendor),
        };
    } catch {
        return { renderer: null, vendor: null };
    }
}

function collectDeviceInfo(batterySupported: boolean): PerfDeviceInfo {
    const info = createEmptyDeviceInfo();
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return info;

    const nav = navigator as Navigator & { deviceMemory?: number };
    const webgl = readWebGlInfo();
    const matchMedia =
        typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;
    const standalone =
        matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((nav as Navigator & { standalone?: boolean }).standalone);

    return {
        ...info,
        userAgent: nav.userAgent ?? '',
        platform: nav.platform ?? '',
        language: nav.language ?? '',
        viewport: { width: window.innerWidth, height: window.innerHeight },
        screen: {
            width: window.screen?.width ?? 0,
            height: window.screen?.height ?? 0,
        },
        devicePixelRatio: round(window.devicePixelRatio || 1, 2),
        hardwareConcurrency:
            typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
        deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
        touchPoints: typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0,
        coarsePointer: Boolean(matchMedia?.('(pointer: coarse)').matches),
        reducedMotion: Boolean(matchMedia?.('(prefers-reduced-motion: reduce)').matches),
        webglRenderer: webgl.renderer,
        webglVendor: webgl.vendor,
        batterySupported,
        standaloneDisplayMode: standalone,
    };
}

function installGeoJsonSetDataInstrumentation(): void {
    if (geoJsonInstrumented) return;
    const proto = (
        maplibregl.Map as unknown as {
            prototype?: { getSource?: (id: string) => unknown };
        }
    ).prototype;
    const originalGetSource = proto?.getSource;
    if (!proto || typeof originalGetSource !== 'function') return;
    geoJsonInstrumented = true;

    proto.getSource = function (this: unknown, id: string) {
        const source = originalGetSource.call(this, id) as SourceWithSetData | null | undefined;
        if (
            source &&
            typeof source.setData === 'function' &&
            typeof source === 'object' &&
            !wrappedSources.has(source)
        ) {
            wrappedSources.add(source);
            const originalSetData = source.setData.bind(source);
            source.setData = (data: unknown) => {
                const stop = startPerfTimer(`geojson.setData:${id}`);
                try {
                    const result = originalSetData(data);
                    if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
                        return Promise.resolve(result).finally(stop);
                    }
                    stop();
                    return result;
                } catch (error) {
                    stop();
                    throw error;
                }
            };
        }
        return source;
    };
}

class PerfRuntime {
    readonly sessionId = createSessionId();
    readonly recorder: PerfRecorder;

    private device: PerfDeviceInfo;
    private batterySnapshot: PerfBatterySnapshot | null = null;
    private batteryManager: {
        addEventListener: (type: string, listener: () => void) => void;
        removeEventListener: (type: string, listener: () => void) => void;
    } | null = null;
    private readonly batteryUpdateHandler = () => void this.updateBatterySnapshot();

    private mapStoreUnsubscribe: (() => void) | null = null;
    private attachedMap: MapEventTarget | null = null;
    private mapHandlers: Array<[string, () => void]> = [];

    private tickTimer: ReturnType<typeof setInterval> | null = null;
    private nextFlushAt = nowMono() + FLUSH_INTERVAL_MS;

    private frameSamplerId: number | null = null;
    private lastFrameTs = 0;
    private lastFrameActivity = 0;

    private longTaskObserver: PerformanceObserver | null = null;
    private readonly queue = new PerfQueue(getLocalStorage());
    private draining = false;
    private started = false;

    private readonly interactionHandlers: Array<[string, () => void]> = [];

    constructor() {
        const batteryApi = this.getBatteryApi();
        this.device = collectDeviceInfo(typeof batteryApi === 'function');
        this.recorder = new PerfRecorder({
            now: nowMono,
            bucketMs: BUCKET_MS,
            getContext: () => this.readContext(),
            getMemory: () => this.readMemory(),
            getBattery: () => this.batterySnapshot,
            isVisible: () => document.visibilityState === 'visible',
        });
    }

    start(): void {
        if (this.started) return;
        this.started = true;

        setPerfOperationSink(this.recorder);
        installGeoJsonSetDataInstrumentation();
        this.subscribeToMap();
        this.attachInteractionListeners();
        this.attachLongTaskObserver();
        this.attachBattery();
        this.attachLifecycleListeners();

        this.tickTimer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
        this.armFrameSampler();
    }

    stop(): void {
        if (!this.started) return;
        this.started = false;
        this.flush(true);

        if (this.tickTimer !== null) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
        }
        if (this.frameSamplerId !== null) {
            cancelAnimationFrame(this.frameSamplerId);
            this.frameSamplerId = null;
        }
        this.lastFrameTs = 0;

        this.longTaskObserver?.disconnect();
        this.longTaskObserver = null;

        this.detachMap();
        this.mapStoreUnsubscribe?.();
        this.mapStoreUnsubscribe = null;

        for (const [type, handler] of this.interactionHandlers) {
            window.removeEventListener(type, handler, true);
        }
        this.interactionHandlers.length = 0;

        window.removeEventListener('pagehide', this.onPageHide);
        window.removeEventListener('online', this.onOnline);
        document.removeEventListener('visibilitychange', this.onVisibilityChange);

        if (this.batteryManager) {
            try {
                this.batteryManager.removeEventListener('levelchange', this.batteryUpdateHandler);
                this.batteryManager.removeEventListener(
                    'chargingchange',
                    this.batteryUpdateHandler
                );
            } catch {
                // Ignore battery teardown errors.
            }
            this.batteryManager = null;
        }

        setPerfOperationSink(null);
    }

    private subscribeToMap(): void {
        this.mapStoreUnsubscribe?.();
        this.mapStoreUnsubscribe = map.subscribe((mapInstance) => {
            this.detachMap();
            if (!mapInstance) return;
            this.attachMap(mapInstance as unknown as MapEventTarget);
            this.armFrameSampler();
        });
    }

    private attachMap(mapInstance: MapEventTarget): void {
        this.attachedMap = mapInstance;
        const bind = (type: string, kind: Parameters<PerfRecorder['recordMapEvent']>[0]) => {
            const handler = () => {
                if (kind === 'render' || kind === 'move' || kind === 'moveend') {
                    this.armFrameSampler();
                }
                this.recorder.recordMapEvent(kind);
            };
            this.mapHandlers.push([type, handler]);
            mapInstance.on(type, handler);
        };

        bind('render', 'render');
        bind('move', 'move');
        bind('moveend', 'moveend');
        bind('idle', 'idle');
        bind('sourcedata', 'sourcedata');
        bind('error', 'error');
    }

    private detachMap(): void {
        if (!this.attachedMap) return;
        for (const [type, handler] of this.mapHandlers) {
            this.attachedMap.off(type, handler);
        }
        this.mapHandlers = [];
        this.attachedMap = null;
    }

    private attachInteractionListeners(): void {
        const bind = (type: string, kind: Parameters<PerfRecorder['recordInteraction']>[0]) => {
            const handler = () => {
                this.recorder.recordInteraction(kind);
                this.armFrameSampler();
            };
            this.interactionHandlers.push([type, handler]);
            window.addEventListener(type, handler, { passive: true, capture: true });
        };
        bind('pointerdown', 'pointer');
        bind('keydown', 'key');
        bind('wheel', 'wheel');
    }

    private attachLongTaskObserver(): void {
        if (typeof PerformanceObserver === 'undefined') return;
        try {
            if (!PerformanceObserver.supportedEntryTypes?.includes('longtask')) return;
            this.longTaskObserver = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    this.recorder.recordLongTask(entry.duration);
                }
            });
            this.longTaskObserver.observe({ entryTypes: ['longtask'] });
        } catch {
            this.longTaskObserver = null;
        }
    }

    private getBatteryApi():
        | (() => Promise<{
              level: number;
              charging: boolean;
              addEventListener: (type: string, listener: () => void) => void;
              removeEventListener: (type: string, listener: () => void) => void;
          }>)
        | undefined {
        if (typeof navigator === 'undefined') return undefined;
        return (
            navigator as Navigator & {
                getBattery?: () => Promise<{
                    level: number;
                    charging: boolean;
                    addEventListener: (type: string, listener: () => void) => void;
                    removeEventListener: (type: string, listener: () => void) => void;
                }>;
            }
        ).getBattery?.bind(navigator);
    }

    private attachBattery(): void {
        const getBattery = this.getBatteryApi();
        if (!getBattery) return;
        void getBattery()
            .then((battery) => {
                if (!this.started) return;
                this.batteryManager = battery;
                battery.addEventListener('levelchange', this.batteryUpdateHandler);
                battery.addEventListener('chargingchange', this.batteryUpdateHandler);
                this.updateBatterySnapshotFrom(battery);
            })
            .catch(() => {
                // Battery API may reject on restricted contexts; ignore.
            });
    }

    private updateBatterySnapshot(): void {
        if (!this.batteryManager) return;
        this.updateBatterySnapshotFrom(
            this.batteryManager as unknown as { level: number; charging: boolean }
        );
    }

    private updateBatterySnapshotFrom(battery: { level: number; charging: boolean }): void {
        if (typeof battery.level !== 'number') return;
        this.batterySnapshot = {
            level: round(battery.level, 3),
            charging: Boolean(battery.charging),
        };
    }

    private onVisibilityChange = (): void => {
        const visible = document.visibilityState === 'visible';
        this.recorder.setVisible(visible);
        if (visible) {
            this.armFrameSampler();
        } else {
            this.flush(true);
        }
    };

    private onPageHide = (): void => {
        this.flush(true);
    };

    private onOnline = (): void => {
        void this.drainQueue();
    };

    private attachLifecycleListeners(): void {
        document.addEventListener('visibilitychange', this.onVisibilityChange);
        window.addEventListener('pagehide', this.onPageHide);
        window.addEventListener('online', this.onOnline);
    }

    private armFrameSampler(): void {
        if (!this.started) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        this.lastFrameActivity = nowMono();
        if (this.frameSamplerId !== null) return;
        this.lastFrameTs = 0;
        this.frameSamplerId = requestAnimationFrame(this.frameStep);
    }

    private frameStep = (timestamp: number): void => {
        this.frameSamplerId = null;
        if (!this.started) return;
        if (document.visibilityState === 'hidden') {
            this.lastFrameTs = 0;
            return;
        }
        if (this.lastFrameTs > 0) {
            this.recorder.recordFrameGap(timestamp - this.lastFrameTs);
        }
        this.lastFrameTs = timestamp;
        if (nowMono() - this.lastFrameActivity < FRAME_SAMPLER_IDLE_MS) {
            this.frameSamplerId = requestAnimationFrame(this.frameStep);
        } else {
            this.lastFrameTs = 0;
        }
    };

    private tick(): void {
        if (!this.started) return;
        this.recorder.tick();
        const now = nowMono();
        if (now >= this.nextFlushAt) {
            this.nextFlushAt = now + FLUSH_INTERVAL_MS;
            if (this.recorder.pendingBucketCount > 0) {
                this.flush(false);
            }
        }
    }

    private readContext(): PerfBucketContext {
        const mapInstance = get(map);
        const center = mapInstance?.getCenter?.();
        let projection: string | null = null;
        try {
            const rawProjection = mapInstance?.getProjection?.();
            projection = typeof rawProjection?.type === 'string' ? rawProjection.type : null;
        } catch {
            projection = null;
        }
        let terrainActive = false;
        try {
            const terrain = mapInstance?.getTerrain?.() as
                { exaggeration?: number } | null | undefined;
            terrainActive = Boolean(terrain && (terrain.exaggeration ?? 0) > 0);
        } catch {
            terrainActive = false;
        }
        const terrainSource = String(get(settings.terrainSource) ?? 'none');

        return {
            path: window.location.pathname,
            visible: document.visibilityState === 'visible',
            online: navigator.onLine !== false,
            serviceWorkerControlled:
                'serviceWorker' in navigator && Boolean(navigator.serviceWorker?.controller),
            basemap: String(get(settings.currentBasemap) ?? 'unknown'),
            activeOverlayPackages: [...(get(settings.activeOverlayPackages) ?? [])].map(String),
            terrainSource,
            terrainActive: terrainActive && Boolean(terrainSource && terrainSource !== 'none'),
            showWeatherRadar: Boolean(get(settings.showWeatherRadar)),
            showExploredTrails: Boolean(get(settings.showExploredTrails)),
            showPeaks: Boolean(get(settings.showPeaks)),
            showProtectedAreas: Boolean(get(settings.showProtectedAreas)),
            zoom:
                typeof mapInstance?.getZoom === 'function' ? round(mapInstance.getZoom(), 2) : null,
            pitch:
                typeof mapInstance?.getPitch === 'function'
                    ? round(mapInstance.getPitch(), 1)
                    : null,
            bearing:
                typeof mapInstance?.getBearing === 'function'
                    ? round(mapInstance.getBearing(), 1)
                    : null,
            projection,
            mapLoaded: Boolean(mapInstance?.loaded?.()),
            center: center ? [round(center.lng, 3), round(center.lat, 3)] : null,
        };
    }

    private readMemory(): PerfMemorySnapshot | null {
        const memory = (
            performance as Performance & {
                memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number };
            }
        ).memory;
        if (!memory) return null;
        const used = memory.usedJSHeapSize;
        const total = memory.totalJSHeapSize;
        if (typeof used !== 'number' || typeof total !== 'number') return null;
        return { usedJSHeapSize: used, totalJSHeapSize: total };
    }

    private flush(force: boolean): void {
        try {
            if (force) {
                this.recorder.closeCurrentBucket();
            }
            const buckets = this.recorder.takePendingBuckets();
            if (buckets.length === 0) return;
            const report = this.buildReport(buckets);
            this.queue.enqueue(report);
            void this.drainQueue();
        } catch {
            // Never let telemetry failures affect the app.
        }
    }

    private buildReport(buckets: PerfBucket[]): PerfReport {
        const first = buckets[0];
        const last = buckets[buckets.length - 1];
        const lastStartMs = Date.parse(last.start);
        const endedAt = Number.isFinite(lastStartMs)
            ? new Date(lastStartMs + last.durationMs).toISOString()
            : new Date().toISOString();
        return {
            schemaVersion: 1,
            sessionId: this.sessionId,
            appVersion: typeof version === 'string' && version.length > 0 ? version : null,
            startedAt: first.start,
            endedAt,
            device: this.device,
            buckets,
        };
    }

    private async drainQueue(): Promise<void> {
        if (this.draining) return;
        this.draining = true;
        try {
            while (true) {
                const report = this.queue.peek();
                if (!report) break;
                if (typeof navigator !== 'undefined' && navigator.onLine === false) break;

                const body = JSON.stringify(report);
                const url = `${config.apiUrl.replace(/\/+$/, '')}/perf/reports`;
                let response: Response;
                try {
                    response = await fetch(url, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body,
                        keepalive: body.length < KEEPALIVE_MAX_BYTES,
                        credentials: 'omit',
                    });
                } catch {
                    break;
                }

                const isPermanentClientError =
                    response.status >= 400 &&
                    response.status < 500 &&
                    response.status !== 408 &&
                    response.status !== 429;
                if (response.ok || isPermanentClientError) {
                    this.queue.dropHead();
                    continue;
                }
                break;
            }
        } finally {
            this.draining = false;
        }
    }
}

export function startPerfRecorder(): void {
    if (typeof window === 'undefined') return;
    if (activeRuntime) return;
    activeRuntime = new PerfRuntime();
    activeRuntime.start();
}

export function stopPerfRecorder(): void {
    if (!activeRuntime) return;
    const runtime = activeRuntime;
    activeRuntime = null;
    runtime.stop();
}
