/**
 * Lightweight indirection so hot paths (map style rebuilds, highway tile
 * protocol, GeoJSON updates) can report timings without importing the full
 * recorder runtime (which would create circular imports through the map store).
 */

export type PerfOperationSink = {
    recordOperation(name: string, durationMs: number): void;
};

let sink: PerfOperationSink | null = null;

export function setPerfOperationSink(next: PerfOperationSink | null): void {
    sink = next;
}

export function recordPerfOperation(name: string, durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    sink?.recordOperation(name, durationMs);
}

/**
 * Starts a timer for a synchronous or asynchronously awaited operation.
 * The returned callback reports the elapsed time once; extra calls are ignored.
 */
export function startPerfTimer(name: string): () => void {
    const startedAt =
        typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now()
            : Date.now();
    let reported = false;
    return () => {
        if (reported) return;
        reported = true;
        const now =
            typeof performance !== 'undefined' && typeof performance.now === 'function'
                ? performance.now()
                : Date.now();
        recordPerfOperation(name, now - startedAt);
    };
}

export function measurePerfOperation<T>(name: string, fn: () => T): T {
    const stop = startPerfTimer(name);
    try {
        return fn();
    } finally {
        stop();
    }
}
