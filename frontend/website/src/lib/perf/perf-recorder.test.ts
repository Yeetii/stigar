import { describe, expect, it } from 'vitest';
import { PerfRecorder } from './perf-recorder';
import { computeFrameStats, type PerfBucketContext } from './perf-model';

function makeContext(): PerfBucketContext {
    return {
        path: '/en/app',
        visible: true,
        online: true,
        serviceWorkerControlled: true,
        basemap: 'openStreetMap',
        activeOverlayPackages: ['highways'],
        terrainSource: 'none',
        terrainActive: false,
        showWeatherRadar: false,
        showExploredTrails: true,
        showPeaks: true,
        showProtectedAreas: false,
        zoom: 12.5,
        pitch: 0,
        bearing: 0,
        projection: 'globe',
        mapLoaded: true,
        center: [18.06, 59.33],
    };
}

describe('computeFrameStats', () => {
    it('returns zeros when no frames were sampled', () => {
        expect(computeFrameStats([])).toEqual({
            count: 0,
            p50: 0,
            p95: 0,
            p99: 0,
            max: 0,
            jank50: 0,
            jank100: 0,
        });
    });

    it('computes nearest-rank percentiles and jank counts', () => {
        const stats = computeFrameStats([16, 16, 80, 120]);
        expect(stats.count).toBe(4);
        expect(stats.p50).toBe(16);
        expect(stats.p95).toBe(120);
        expect(stats.p99).toBe(120);
        expect(stats.max).toBe(120);
        expect(stats.jank50).toBe(2);
        expect(stats.jank100).toBe(1);
    });
});

describe('PerfRecorder', () => {
    it('aggregates frames, map events, operations, interactions and long tasks into a bucket', () => {
        let now = 0;
        const recorder = new PerfRecorder({
            now: () => now,
            startedAtWallMs: Date.UTC(2026, 11, 28, 10, 0, 0),
            bucketMs: 1000,
            getContext: makeContext,
            isVisible: () => true,
        });

        recorder.recordFrameGap(16);
        recorder.recordFrameGap(16);
        recorder.recordFrameGap(80);
        recorder.recordFrameGap(120);
        // Pauses above 1s are ignored (hidden tab, breakpoint).
        recorder.recordFrameGap(5000);
        recorder.recordLongTask(140);
        recorder.recordLongTask(60);
        recorder.recordMapEvent('render');
        recorder.recordMapEvent('render');
        recorder.recordMapEvent('move');
        recorder.recordMapEvent('moveend');
        recorder.recordMapEvent('idle');
        recorder.recordMapEvent('sourcedata');
        recorder.recordMapEvent('error');
        recorder.recordInteraction('pointer');
        recorder.recordInteraction('wheel');
        recorder.recordOperation('style.build', 20);
        recorder.recordOperation('style.build', 40);
        recorder.recordOperation('highways.tile.ok', 5);

        now = 1000;
        const buckets = recorder.tick();

        expect(buckets).toHaveLength(1);
        expect(recorder.pendingBucketCount).toBe(1);
        const bucket = buckets[0];
        expect(bucket.start).toBe('2026-12-28T10:00:00.000Z');
        expect(bucket.durationMs).toBe(1000);
        expect(bucket.visibleMs).toBe(1000);
        expect(bucket.frames.count).toBe(4);
        expect(bucket.frames.p50).toBe(16);
        expect(bucket.frames.p95).toBe(120);
        expect(bucket.frames.jank50).toBe(2);
        expect(bucket.frames.jank100).toBe(1);
        expect(bucket.longTasks).toEqual({ count: 2, totalMs: 200, maxMs: 140 });
        expect(bucket.map).toEqual({
            renders: 2,
            moveEvents: 1,
            moveEndEvents: 1,
            idleEvents: 1,
            sourceDataEvents: 1,
            errorEvents: 1,
        });
        expect(bucket.interactions).toEqual({ pointer: 1, key: 0, wheel: 1 });
        expect(bucket.operations).toEqual({
            'style.build': { count: 2, totalMs: 60, maxMs: 40 },
            'highways.tile.ok': { count: 1, totalMs: 5, maxMs: 5 },
        });
        expect(bucket.context.path).toBe('/en/app');

        // Counters reset for the next bucket.
        now = 1500;
        expect(recorder.tick()).toEqual([]);
        now = 2000;
        const next = recorder.tick();
        expect(next).toHaveLength(1);
        expect(next[0].frames.count).toBe(0);
        expect(next[0].map.renders).toBe(0);
        expect(next[0].operations).toEqual({});
        expect(next[0].start).toBe('2026-12-28T10:00:01.000Z');

        expect(recorder.takePendingBuckets()).toHaveLength(2);
        expect(recorder.pendingBucketCount).toBe(0);
    });

    it('tracks visible and hidden time across visibility transitions', () => {
        let now = 0;
        const recorder = new PerfRecorder({
            now: () => now,
            startedAtWallMs: 0,
            bucketMs: 1000,
            getContext: makeContext,
        });

        now = 300;
        recorder.setVisible(false);
        now = 1000;
        const first = recorder.tick()[0];
        expect(first.visibleMs).toBe(300);
        expect(first.durationMs).toBe(1000);

        now = 1500;
        recorder.setVisible(true);
        now = 2000;
        const second = recorder.tick()[0];
        expect(second.visibleMs).toBe(500);
        expect(second.durationMs).toBe(1000);
    });

    it('closes a partial bucket on demand and skips empty short buckets', () => {
        let now = 0;
        const recorder = new PerfRecorder({
            now: () => now,
            startedAtWallMs: 0,
            bucketMs: 5000,
            getContext: makeContext,
        });

        recorder.recordMapEvent('render');
        now = 400;
        const closed = recorder.closeCurrentBucket();
        expect(closed).not.toBeNull();
        expect(closed?.durationMs).toBe(400);
        expect(closed?.map.renders).toBe(1);

        now = 700;
        expect(recorder.closeCurrentBucket()).toBeNull();
        expect(recorder.pendingBucketCount).toBe(1);
    });

    it('uses fallback context when context collection throws', () => {
        let now = 0;
        const recorder = new PerfRecorder({
            now: () => now,
            startedAtWallMs: 0,
            bucketMs: 1000,
            getContext: () => {
                throw new Error('map not ready');
            },
        });
        recorder.recordLongTask(55);
        now = 1000;
        const bucket = recorder.tick()[0];
        expect(bucket.context.path).toBe('');
        expect(bucket.longTasks.count).toBe(1);
    });
});
