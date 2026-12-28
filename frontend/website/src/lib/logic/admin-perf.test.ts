import { describe, expect, it } from 'vitest';
import {
    buildPerfChartData,
    formatPerfBytes,
    formatPerfDuration,
    normalizePerfReportsResponse,
    summarizePerfReport,
} from './admin-perf';

function makeServerResponse() {
    return {
        reports: [
            {
                id: 7,
                sessionId: 'session-1',
                appVersion: 'v1.2.3',
                startedAtUtc: '2026-12-28T10:00:00Z',
                endedAtUtc: '2026-12-28T10:00:10Z',
                receivedAtUtc: '2026-12-28T10:00:12Z',
                payload: {
                    schemaVersion: 1,
                    sessionId: 'session-1',
                    appVersion: 'v1.2.3',
                    startedAt: '2026-12-28T10:00:00Z',
                    endedAt: '2026-12-28T10:00:10Z',
                    device: {
                        userAgent: 'Mozilla/5.0',
                        platform: 'iPhone',
                        language: 'en',
                        viewport: { width: 390, height: 844 },
                        screen: { width: 390, height: 844 },
                        devicePixelRatio: 3,
                        hardwareConcurrency: 6,
                        deviceMemoryGb: 4,
                        touchPoints: 5,
                        coarsePointer: true,
                        reducedMotion: false,
                        webglRenderer: 'Apple GPU',
                        webglVendor: 'Apple',
                        batterySupported: true,
                        standaloneDisplayMode: true,
                    },
                    buckets: [
                        {
                            start: '2026-12-28T10:00:00.000Z',
                            durationMs: 5000,
                            visibleMs: 5000,
                            interactions: { pointer: 3, key: 0, wheel: 1 },
                            frames: {
                                count: 100,
                                p50: 16,
                                p95: 33,
                                p99: 50,
                                max: 80,
                                jank50: 10,
                                jank100: 0,
                            },
                            longTasks: { count: 2, totalMs: 300, maxMs: 200 },
                            map: {
                                renders: 150,
                                moveEvents: 20,
                                moveEndEvents: 2,
                                idleEvents: 0,
                                sourceDataEvents: 5,
                                errorEvents: 0,
                            },
                            operations: {
                                'style.build': { count: 1, totalMs: 80, maxMs: 80 },
                                'geojson.setData:explored-trails': {
                                    count: 2,
                                    totalMs: 20,
                                    maxMs: 12,
                                },
                            },
                            memory: { usedJSHeapSize: 52428800, totalJSHeapSize: 104857600 },
                            battery: { level: 0.8, charging: false },
                            context: {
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
                            },
                        },
                        {
                            start: '2026-12-28T10:00:05.000Z',
                            durationMs: 5000,
                            visibleMs: 5000,
                            interactions: { pointer: 0, key: 0, wheel: 0 },
                            frames: {
                                count: 100,
                                p50: 20,
                                p95: 50,
                                p99: 100,
                                max: 200,
                                jank50: 30,
                                jank100: 5,
                            },
                            longTasks: { count: 1, totalMs: 600, maxMs: 600 },
                            map: {
                                renders: 50,
                                moveEvents: 0,
                                moveEndEvents: 1,
                                idleEvents: 1,
                                sourceDataEvents: 0,
                                errorEvents: 1,
                            },
                            operations: {
                                'style.build': { count: 1, totalMs: 40, maxMs: 40 },
                            },
                            context: {},
                        },
                    ],
                },
            },
        ],
    };
}

describe('normalizePerfReportsResponse', () => {
    it('normalizes a server response with payload JSON', () => {
        const reports = normalizePerfReportsResponse(makeServerResponse());
        expect(reports).toHaveLength(1);
        const report = reports[0];
        expect(report.id).toBe(7);
        expect(report.sessionId).toBe('session-1');
        expect(report.appVersion).toBe('v1.2.3');
        expect(report.receivedAt).toBe('2026-12-28T10:00:12Z');
        expect(report.durationMs).toBe(10000);
        expect(report.buckets).toHaveLength(2);
        expect(report.buckets[0].frames.p95).toBe(33);
        expect(report.buckets[0].context.basemap).toBe('openStreetMap');
        expect(report.buckets[0].memory?.usedJSHeapSize).toBe(52428800);
        expect(report.buckets[1].context.basemap).toBe('unknown');
        expect(report.buckets[1].context.visible).toBe(true);
        expect(report.device.coarsePointer).toBe(true);
        expect(report.device.hardwareConcurrency).toBe(6);
    });

    it('returns safe defaults for malformed payloads', () => {
        expect(normalizePerfReportsResponse(null)).toEqual([]);
        expect(normalizePerfReportsResponse({ reports: 'nope' })).toEqual([]);
        const reports = normalizePerfReportsResponse({
            reports: [{ id: 1 }, { id: 'bad' }, null],
        });
        expect(reports).toHaveLength(1);
        expect(reports[0].buckets).toEqual([]);
        expect(reports[0].durationMs).toBe(0);
        expect(reports[0].device.viewportWidth).toBe(0);
    });

    it('accepts a bare array of reports', () => {
        const reports = normalizePerfReportsResponse([{ id: 3, sessionId: 's', buckets: [] }]);
        expect(reports.map((r) => r.id)).toEqual([3]);
    });
});

describe('summarizePerfReport', () => {
    it('computes weighted frame stats, rates and operation totals', () => {
        const report = normalizePerfReportsResponse(makeServerResponse())[0];
        const summary = summarizePerfReport(report);

        expect(summary.bucketCount).toBe(2);
        expect(summary.durationMs).toBe(10000);
        expect(summary.visibleMs).toBe(10000);
        expect(summary.sampledFrames).toBe(200);
        // weighted p50 = (16*100 + 20*100) / 200 = 18ms -> 55.6 fps
        expect(summary.avgFps).toBe(55.6);
        // weighted p95 = (33*100 + 50*100) / 200 = 41.5ms
        expect(summary.p95FrameGapMs).toBe(41.5);
        // jank frames = 10 + 30 = 40 of 200 -> 20%
        expect(summary.jankPct).toBe(20);
        expect(summary.longTaskCount).toBe(3);
        expect(summary.longTaskTotalMs).toBe(900);
        expect(summary.longTaskMsPerMin).toBe(5400);
        expect(summary.mapRenders).toBe(200);
        expect(summary.mapRendersPerSec).toBe(20);
        expect(summary.operations[0]).toEqual({
            name: 'style.build',
            count: 2,
            totalMs: 120,
            maxMs: 80,
            msPerSec: 12,
        });
        expect(summary.operations[1]).toEqual({
            name: 'geojson.setData:explored-trails',
            count: 2,
            totalMs: 20,
            maxMs: 12,
            msPerSec: 2,
        });
    });

    it('returns null frame metrics when no frames were sampled', () => {
        const report = normalizePerfReportsResponse({
            reports: [{ id: 1, sessionId: 's', payload: { buckets: [] } }],
        })[0];
        const summary = summarizePerfReport(report);
        expect(summary.avgFps).toBeNull();
        expect(summary.p95FrameGapMs).toBeNull();
        expect(summary.jankPct).toBeNull();
        expect(summary.mapRendersPerSec).toBe(0);
        expect(summary.operations).toEqual([]);
    });
});

describe('buildPerfChartData', () => {
    it('builds frame and activity series per bucket', () => {
        const report = normalizePerfReportsResponse(makeServerResponse())[0];
        const chart = buildPerfChartData(report);
        expect(chart.labels).toEqual(['2026-12-28T10:00:00.000Z', '2026-12-28T10:00:05.000Z']);
        expect(chart.frameSeries[0]).toEqual({
            name: 'FPS (median frame)',
            values: [62.5, 50],
        });
        expect(chart.frameSeries[1]).toEqual({
            name: 'FPS (p95 frame)',
            values: [30.3, 20],
        });
        expect(chart.activitySeries[0]).toEqual({
            name: 'Map renders/s',
            values: [30, 10],
        });
        expect(chart.activitySeries[1]).toEqual({
            name: 'Long tasks ms/s',
            values: [60, 120],
        });
        expect(chart.activitySeries[2]).toEqual({
            name: 'Instrumented ops ms/s',
            values: [20, 8],
        });
    });
});

describe('formatters', () => {
    it('formats durations and byte sizes', () => {
        expect(formatPerfDuration(0)).toBe('0s');
        expect(formatPerfDuration(450)).toBe('450ms');
        expect(formatPerfDuration(12345)).toBe('12.3s');
        expect(formatPerfDuration(125000)).toBe('2m 5s');
        expect(formatPerfBytes(0)).toBe('0 B');
        expect(formatPerfBytes(2048)).toBe('2 KB');
        expect(formatPerfBytes(5 * 1024 * 1024)).toBe('5 MB');
    });
});
