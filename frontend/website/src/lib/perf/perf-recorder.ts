import {
    computeFrameStats,
    createEmptyContext,
    roundMs,
    type PerfBatterySnapshot,
    type PerfBucket,
    type PerfBucketContext,
    type PerfLongTaskStats,
    type PerfMapStats,
    type PerfMemorySnapshot,
    type PerfOperationStats,
} from './perf-model.js';
import type { PerfOperationSink } from './perf-sink.js';

export type PerfRecorderOptions = {
    /** Monotonic clock in milliseconds (performance.now in the browser). */
    now: () => number;
    /** Wall clock used to map monotonic bucket starts to ISO timestamps. */
    startedAtWallMs?: number;
    bucketMs?: number;
    getContext?: () => PerfBucketContext;
    getMemory?: () => PerfMemorySnapshot | null;
    getBattery?: () => PerfBatterySnapshot | null;
    isVisible?: () => boolean;
};

type InteractionKind = 'pointer' | 'key' | 'wheel';
type MapEventKind = 'render' | 'move' | 'moveend' | 'idle' | 'sourcedata' | 'error';

/** Frames slower than this are treated as a pause (hidden tab, breakpoint). */
const MAX_RECORDED_FRAME_GAP_MS = 1000;

/**
 * Aggregates raw events into fixed-duration performance buckets. Pure with
 * respect to timers and DOM: the runtime feeds it frames/events and ticks it.
 */
export class PerfRecorder implements PerfOperationSink {
    private readonly now: () => number;
    private readonly startedAtWallMs: number;
    private readonly bucketMs: number;
    private readonly getContext: () => PerfBucketContext;
    private readonly getMemory?: () => PerfMemorySnapshot | null;
    private readonly getBattery?: () => PerfBatterySnapshot | null;
    private readonly isVisible: () => boolean;

    private readonly startMono: number;
    private bucketStartMono: number;
    private lastFrameGap: number | null = null;

    private frameGaps: number[] = [];
    private longTasks: PerfLongTaskStats = { count: 0, totalMs: 0, maxMs: 0 };
    private mapStats: PerfMapStats = {
        renders: 0,
        moveEvents: 0,
        moveEndEvents: 0,
        idleEvents: 0,
        sourceDataEvents: 0,
        errorEvents: 0,
    };
    private operations = new Map<string, PerfOperationStats>();
    private interactions = { pointer: 0, key: 0, wheel: 0 };

    private visible: boolean;
    private visibilityChangedAtMono: number;
    private visibleAccumulatedMs = 0;

    private pendingBuckets: PerfBucket[] = [];

    constructor(options: PerfRecorderOptions) {
        this.now = options.now;
        this.startedAtWallMs = options.startedAtWallMs ?? Date.now();
        this.bucketMs = Math.max(1000, options.bucketMs ?? 5000);
        this.getContext = options.getContext ?? createEmptyContext;
        this.getMemory = options.getMemory;
        this.getBattery = options.getBattery;
        this.isVisible = options.isVisible ?? (() => true);

        this.startMono = this.now();
        this.bucketStartMono = this.startMono;
        this.visible = this.isVisible();
        this.visibilityChangedAtMono = this.startMono;
    }

    get currentBucketStartMono(): number {
        return this.bucketStartMono;
    }

    get pendingBucketCount(): number {
        return this.pendingBuckets.length;
    }

    recordFrameGap(gapMs: number): void {
        if (!Number.isFinite(gapMs) || gapMs <= 0 || gapMs > MAX_RECORDED_FRAME_GAP_MS) return;
        this.frameGaps.push(gapMs);
    }

    recordLongTask(durationMs: number): void {
        if (!Number.isFinite(durationMs) || durationMs <= 0) return;
        this.longTasks.count++;
        this.longTasks.totalMs += durationMs;
        this.longTasks.maxMs = Math.max(this.longTasks.maxMs, durationMs);
    }

    recordMapEvent(kind: MapEventKind): void {
        switch (kind) {
            case 'render':
                this.mapStats.renders++;
                break;
            case 'move':
                this.mapStats.moveEvents++;
                break;
            case 'moveend':
                this.mapStats.moveEndEvents++;
                break;
            case 'idle':
                this.mapStats.idleEvents++;
                break;
            case 'sourcedata':
                this.mapStats.sourceDataEvents++;
                break;
            case 'error':
                this.mapStats.errorEvents++;
                break;
        }
    }

    recordInteraction(kind: InteractionKind): void {
        this.interactions[kind]++;
    }

    recordOperation(name: string, durationMs: number): void {
        if (!Number.isFinite(durationMs) || durationMs < 0) return;
        const existing = this.operations.get(name);
        if (existing) {
            existing.count++;
            existing.totalMs += durationMs;
            existing.maxMs = Math.max(existing.maxMs, durationMs);
            return;
        }
        this.operations.set(name, { count: 1, totalMs: durationMs, maxMs: durationMs });
    }

    setVisible(visible: boolean): void {
        if (visible === this.visible) return;
        const now = this.now();
        if (this.visible) {
            this.visibleAccumulatedMs += Math.max(0, now - this.visibilityChangedAtMono);
        }
        this.visible = visible;
        this.visibilityChangedAtMono = now;
    }

    /**
     * Closes the current bucket when the bucket duration elapsed and returns
     * the finalized buckets produced by the call.
     */
    tick(): PerfBucket[] {
        const now = this.now();
        const elapsed = now - this.bucketStartMono;
        if (elapsed < this.bucketMs) return [];
        return [this.finalizeBucket(now, true)];
    }

    /** Finalizes the in-progress bucket so a flush can include partial data. */
    closeCurrentBucket(): PerfBucket | null {
        const now = this.now();
        const elapsed = now - this.bucketStartMono;
        if (elapsed <= 0) return null;
        const hasData =
            this.frameGaps.length > 0 ||
            this.longTasks.count > 0 ||
            this.mapStats.renders > 0 ||
            this.operations.size > 0 ||
            this.interactions.pointer + this.interactions.key + this.interactions.wheel > 0;
        if (!hasData && elapsed < 1000) return null;
        return this.finalizeBucket(now, true);
    }

    takePendingBuckets(): PerfBucket[] {
        const buckets = this.pendingBuckets;
        this.pendingBuckets = [];
        return buckets;
    }

    private safeContext(): PerfBucketContext {
        try {
            return this.getContext();
        } catch {
            return createEmptyContext();
        }
    }

    private finalizeBucket(endMono: number, resetStart: boolean): PerfBucket {
        const elapsed = Math.max(0, endMono - this.bucketStartMono);
        const visibleNow =
            this.visibleAccumulatedMs +
            (this.visible ? Math.max(0, endMono - this.visibilityChangedAtMono) : 0);
        const visibleMs = Math.min(elapsed, Math.max(0, visibleNow));
        this.visibleAccumulatedMs = 0;
        this.visibilityChangedAtMono = endMono;

        const operations: Record<string, PerfOperationStats> = {};
        for (const [name, stats] of this.operations) {
            operations[name] = {
                count: stats.count,
                totalMs: roundMs(stats.totalMs),
                maxMs: roundMs(stats.maxMs),
            };
        }

        const bucket: PerfBucket = {
            start: new Date(
                this.startedAtWallMs + (this.bucketStartMono - this.startMono)
            ).toISOString(),
            durationMs: Math.round(elapsed),
            visibleMs: Math.round(visibleMs),
            interactions: { ...this.interactions },
            frames: computeFrameStats(this.frameGaps),
            longTasks: {
                count: this.longTasks.count,
                totalMs: roundMs(this.longTasks.totalMs),
                maxMs: roundMs(this.longTasks.maxMs),
            },
            map: { ...this.mapStats },
            operations,
            context: this.safeContext(),
        };

        const memory = this.getMemory?.();
        if (memory) bucket.memory = memory;
        const battery = this.getBattery?.();
        if (battery) bucket.battery = battery;

        this.pendingBuckets.push(bucket);

        this.frameGaps = [];
        this.longTasks = { count: 0, totalMs: 0, maxMs: 0 };
        this.mapStats = {
            renders: 0,
            moveEvents: 0,
            moveEndEvents: 0,
            idleEvents: 0,
            sourceDataEvents: 0,
            errorEvents: 0,
        };
        this.operations = new Map();
        this.interactions = { pointer: 0, key: 0, wheel: 0 };

        if (resetStart) {
            // If the tab was suspended for a long time, do not fabricate a long
            // series of empty buckets: just start the next bucket at `endMono`.
            this.bucketStartMono = endMono;
        }

        return bucket;
    }
}
