import type { PerfReport } from './perf-model.js';

export const PERF_QUEUE_STORAGE_KEY = 'stigar_perf_queue_v1';
export const DEFAULT_MAX_QUEUED_REPORTS = 30;

export type MinimalStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function tryReadPerfQueue(storage: MinimalStorage): PerfReport[] | null {
    try {
        const raw = storage.getItem(PERF_QUEUE_STORAGE_KEY);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (item): item is PerfReport =>
                Boolean(item) &&
                typeof item === 'object' &&
                typeof (item as { sessionId?: unknown }).sessionId === 'string' &&
                Array.isArray((item as { buckets?: unknown }).buckets)
        );
    } catch {
        return null;
    }
}

export function readPerfQueue(storage: MinimalStorage | null): PerfReport[] {
    if (!storage) return [];
    return tryReadPerfQueue(storage) ?? [];
}

export function writePerfQueue(storage: MinimalStorage | null, reports: PerfReport[]): boolean {
    if (!storage) return false;
    try {
        if (reports.length === 0) {
            storage.removeItem(PERF_QUEUE_STORAGE_KEY);
        } else {
            storage.setItem(PERF_QUEUE_STORAGE_KEY, JSON.stringify(reports));
        }
        return true;
    } catch {
        return false;
    }
}

/**
 * FIFO report queue backed by localStorage on a best-effort basis. Storage is
 * re-read while healthy so tabs share updates; on storage failures the in-memory
 * queue takes over so new reports are kept and a drained head cannot stick.
 */
export class PerfQueue {
    private reports: PerfReport[];
    private readonly storage: MinimalStorage | null;
    private readonly maxReports: number;
    private storageFailed: boolean;

    constructor(storage: MinimalStorage | null, maxReports = DEFAULT_MAX_QUEUED_REPORTS) {
        this.storage = storage;
        this.maxReports = maxReports;
        this.storageFailed = !storage;
        this.reports = readPerfQueue(storage).slice(-maxReports);
    }

    enqueue(report: PerfReport): void {
        const reports = this.currentReports();
        reports.push(report);
        while (reports.length > this.maxReports) {
            reports.shift();
        }
        this.persist();
    }

    peek(): PerfReport | null {
        return this.currentReports()[0] ?? null;
    }

    dropHead(): void {
        const reports = this.currentReports();
        if (reports.length === 0) return;
        reports.shift();
        this.persist();
    }

    private currentReports(): PerfReport[] {
        if (this.storage && !this.storageFailed) {
            const stored = tryReadPerfQueue(this.storage);
            if (stored === null) {
                this.storageFailed = true;
            } else {
                this.reports = stored.slice(-this.maxReports);
            }
        }
        return this.reports;
    }

    private persist(): void {
        if (!this.storage || this.storageFailed) return;
        if (!writePerfQueue(this.storage, this.reports)) {
            this.storageFailed = true;
        }
    }
}
