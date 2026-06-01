import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTileFetcher } from './tile-fetcher';

function okResponse(): Response {
    return new Response('{"type":"FeatureCollection","features":[]}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

describe('createTileFetcher', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('starts all tile requests immediately when no maxConcurrency is set', async () => {
        const resolveFetches: Array<() => void> = [];
        let started = 0;

        vi.stubGlobal(
            'fetch',
            vi.fn(() => {
                started++;
                return new Promise<Response>((resolve) => {
                    resolveFetches.push(() => resolve(okResponse()));
                });
            })
        );

        const fetcher = createTileFetcher({
            tileZoom: 8,
            getApiUrl: (x, y) => `https://example.com/${x}/${y}`,
        });

        const requests = Array.from({ length: 9 }, (_, index) =>
            fetcher.fetchTile(index, 0, 'viewport')
        );

        await Promise.resolve();
        expect(started).toBe(9);

        for (const resolve of resolveFetches) {
            resolve();
        }
        await Promise.all(requests);
    });

    it('respects maxConcurrency by queuing excess requests', async () => {
        let started = 0;

        vi.stubGlobal(
            'fetch',
            vi.fn(() => {
                started++;
                return new Promise<Response>(() => {}); // intentionally never resolves
            })
        );

        const fetcher = createTileFetcher({
            tileZoom: 8,
            getApiUrl: (x, y) => `https://example.com/${x}/${y}`,
            maxConcurrency: 2,
        });

        // Fire and forget — do not await, as the fetch mocks never resolve.
        void fetcher.fetchTile(0, 0, 'viewport');
        void fetcher.fetchTile(1, 0, 'viewport');
        void fetcher.fetchTile(2, 0, 'viewport');

        await Promise.resolve();
        await Promise.resolve();

        // Only 2 should have started; the third is queued behind the cap.
        expect(started).toBe(2);
    });

    it('drops queued requests when their abort signal fires', async () => {
        const resolveFetches: Array<() => void> = [];
        let started = 0;

        vi.stubGlobal(
            'fetch',
            vi.fn(() => {
                started++;
                return new Promise<Response>((resolve) => {
                    resolveFetches.push(() => resolve(okResponse()));
                });
            })
        );

        const fetcher = createTileFetcher({
            tileZoom: 8,
            getApiUrl: (x, y) => `https://example.com/${x}/${y}`,
            maxConcurrency: 1,
        });

        // Start tile 0 — occupies the single slot.
        const p0 = fetcher.fetchTile(0, 0, 'viewport');
        await Promise.resolve();
        await Promise.resolve();
        expect(started).toBe(1);

        // Tile 1 queues up because the slot is full.
        const abortCtrl = new AbortController();
        const p1 = fetcher.fetchTile(1, 0, 'viewport', abortCtrl.signal);
        await Promise.resolve();
        expect(started).toBe(1); // still only 1 in flight

        // Abort tile 1 before it gets a slot.
        abortCtrl.abort();
        await p1; // should resolve cleanly (AbortError is swallowed)

        // Complete tile 0 — slot is released; tile 1 was already dropped.
        resolveFetches[0]();
        await p0;
        expect(started).toBe(1); // tile 1 was never fetched
    });

    it('can retry a tile after an already-aborted signal', async () => {
        const fetchMock = vi.fn(() => Promise.resolve(okResponse()));
        vi.stubGlobal('fetch', fetchMock);

        const fetcher = createTileFetcher({
            tileZoom: 8,
            getApiUrl: (x, y) => `https://example.com/${x}/${y}`,
        });

        const abortedController = new AbortController();
        abortedController.abort();

        await fetcher.fetchTile(1, 2, 'viewport', abortedController.signal);
        expect(fetchMock).not.toHaveBeenCalled();

        await fetcher.fetchTile(1, 2, 'viewport');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
