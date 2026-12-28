import { describe, expect, it } from 'vitest';
import {
    PERF_QUEUE_STORAGE_KEY,
    PerfQueue,
    readPerfQueue,
    writePerfQueue,
    type MinimalStorage,
} from './perf-queue';
import type { PerfReport } from './perf-model';

function makeStorage(): MinimalStorage {
    const map = new Map<string, string>();
    return {
        getItem: (key) => map.get(key) ?? null,
        setItem: (key, value) => void map.set(key, value),
        removeItem: (key) => void map.delete(key),
    };
}

function makeReport(id: number): PerfReport {
    return {
        schemaVersion: 1,
        sessionId: `session-${id}`,
        appVersion: 'test',
        startedAt: '2026-12-28T10:00:00.000Z',
        endedAt: '2026-12-28T10:00:30.000Z',
        device: {
            userAgent: 'test',
            platform: '',
            language: '',
            viewport: { width: 390, height: 844 },
            screen: { width: 390, height: 844 },
            devicePixelRatio: 2,
            hardwareConcurrency: 6,
            deviceMemoryGb: 4,
            touchPoints: 5,
            coarsePointer: true,
            reducedMotion: false,
            webglRenderer: null,
            webglVendor: null,
            batterySupported: false,
            standaloneDisplayMode: true,
        },
        buckets: [],
    };
}

describe('perf queue', () => {
    it('round-trips reports through storage', () => {
        const storage = makeStorage();
        const reports = [makeReport(1), makeReport(2)];
        writePerfQueue(storage, reports);
        expect(readPerfQueue(storage)).toEqual(reports);

        writePerfQueue(storage, []);
        expect(storage.getItem(PERF_QUEUE_STORAGE_KEY)).toBeNull();
        expect(readPerfQueue(storage)).toEqual([]);
    });

    it('drops the oldest reports when the queue cap is exceeded', () => {
        const storage = makeStorage();
        const queue = new PerfQueue(storage, 2);
        queue.enqueue(makeReport(1));
        queue.enqueue(makeReport(2));
        queue.enqueue(makeReport(3));

        expect(readPerfQueue(storage).map((r) => r.sessionId)).toEqual(['session-2', 'session-3']);
    });

    it('shifts reports in FIFO order', () => {
        const storage = makeStorage();
        const queue = new PerfQueue(storage);
        queue.enqueue(makeReport(1));
        queue.enqueue(makeReport(2));

        expect(queue.peek()?.sessionId).toBe('session-1');
        queue.dropHead();
        expect(readPerfQueue(storage).map((r) => r.sessionId)).toEqual(['session-2']);
        expect(queue.peek()?.sessionId).toBe('session-2');
        queue.dropHead();
        expect(queue.peek()).toBeNull();
    });

    it('ignores corrupt storage payloads and unavailable storage', () => {
        const storage = makeStorage();
        storage.setItem(PERF_QUEUE_STORAGE_KEY, '{not json');
        expect(readPerfQueue(storage)).toEqual([]);

        storage.setItem(PERF_QUEUE_STORAGE_KEY, JSON.stringify([{ foo: 'bar' }, makeReport(1)]));
        expect(readPerfQueue(storage).map((r) => r.sessionId)).toEqual(['session-1']);

        expect(readPerfQueue(null)).toEqual([]);
        expect(() => writePerfQueue(null, [makeReport(1)])).not.toThrow();
        const memoryOnly = new PerfQueue(null);
        expect(memoryOnly.peek()).toBeNull();
    });

    it('keeps new reports and advances the head when storage writes fail', () => {
        const storedReports = [makeReport(1), makeReport(2)];
        const failingStorage: MinimalStorage = {
            getItem: () => JSON.stringify(storedReports),
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
            removeItem: () => {
                throw new Error('SecurityError');
            },
        };
        const queue = new PerfQueue(failingStorage);
        queue.enqueue(makeReport(3));

        expect(queue.peek()?.sessionId).toBe('session-1');
        queue.dropHead();
        expect(queue.peek()?.sessionId).toBe('session-2');
        queue.dropHead();
        expect(queue.peek()?.sessionId).toBe('session-3');
        queue.dropHead();
        expect(queue.peek()).toBeNull();
    });

    it('ignores storage quota failures', () => {
        const failingStorage: MinimalStorage = {
            getItem: () => null,
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
            removeItem: () => {},
        };
        expect(() => writePerfQueue(failingStorage, [makeReport(1)])).not.toThrow();
    });
});
