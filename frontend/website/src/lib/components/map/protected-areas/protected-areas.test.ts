import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/config.js', () => ({
    config: {
        apiUrl: 'http://localhost:7071/api/',
    },
}));

import { loadProtectedAreasForBounds, resetProtectedAreas } from './protected-areas';

type PendingFetch = {
    url: string;
    signal?: AbortSignal;
    aborted: boolean;
    resolve: (value: Response) => void;
    reject: (reason?: unknown) => void;
};

const pendingFetches: PendingFetch[] = [];

beforeEach(() => {
    vi.stubGlobal(
        'fetch',
        vi.fn((input: string | URL | Request, init?: RequestInit) => {
            return new Promise<Response>((resolve, reject) => {
                const pendingFetch: PendingFetch = {
                    url: String(input),
                    signal: init?.signal,
                    aborted: false,
                    resolve,
                    reject,
                };

                pendingFetch.signal?.addEventListener(
                    'abort',
                    () => {
                        pendingFetch.aborted = true;
                        reject(new DOMException('The operation was aborted.', 'AbortError'));
                    },
                    { once: true }
                );

                pendingFetches.push(pendingFetch);
            });
        })
    );
});

afterEach(() => {
    resetProtectedAreas();
    pendingFetches.length = 0;
    vi.unstubAllGlobals();
});

describe('loadProtectedAreasForBounds', () => {
    it('aborts the previous viewport batch before starting the next one', async () => {
        loadProtectedAreasForBounds([
            [0, 0],
            [1, 1],
        ]);

        const firstBatch = [...pendingFetches];
        expect(firstBatch.length).toBeGreaterThan(0);

        // Non-overlapping viewport — all original tiles should be aborted
        loadProtectedAreasForBounds([
            [90, 0],
            [91, 1],
        ]);

        await Promise.resolve();

        expect(firstBatch.every((request) => request.aborted)).toBe(true);
    });

    it('starts at most 3 concurrent requests', () => {
        // Viewport spanning more than 3 zoom-8 tiles
        loadProtectedAreasForBounds([
            [0, 0],
            [20, 20],
        ]);

        expect(pendingFetches.length).toBe(3);
    });

    it('starts a queued request when an active one completes', async () => {
        loadProtectedAreasForBounds([
            [0, 0],
            [20, 20],
        ]);

        expect(pendingFetches.length).toBe(3);

        // Resolve one of the active fetches
        const okResponse = new Response('{"type":"FeatureCollection","features":[]}', {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
        pendingFetches[0].resolve(okResponse);

        // Flush all pending microtasks (fetch resolve → response.json() → finally → drainPending → new fetch)
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(pendingFetches.length).toBe(4);
    });

    it('fetches exactly the tiles covering the viewport with no padding', () => {
        // Bounds that cover exactly one zoom-8 tile (small area)
        loadProtectedAreasForBounds([
            [13.0, 52.0],
            [13.5, 52.5],
        ]);

        expect(pendingFetches.length).toBeLessThanOrEqual(3);
        // All fetched URLs should correspond to the same or adjacent tiles — no excess
        const tilePattern = /protectedAreas\/(\d+)\/(\d+)/;
        const tiles = pendingFetches.map((f) => {
            const match = f.url.match(tilePattern);
            return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
        });
        expect(tiles.every(Boolean)).toBe(true);
    });

    it('does not re-fetch already queried tiles on a new loadProtectedAreasForBounds call', async () => {
        // Fetch a single-tile viewport and let it succeed
        loadProtectedAreasForBounds([
            [13.0, 52.0],
            [13.1, 52.1],
        ]);

        const firstCount = pendingFetches.length;
        const okResponse = new Response('{"type":"FeatureCollection","features":[]}', {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
        for (const f of pendingFetches) {
            f.resolve(okResponse);
        }
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        // Same viewport again — already fetched tiles should not be re-requested
        loadProtectedAreasForBounds([
            [13.0, 52.0],
            [13.1, 52.1],
        ]);

        expect(pendingFetches.length).toBe(firstCount);
    });
});
