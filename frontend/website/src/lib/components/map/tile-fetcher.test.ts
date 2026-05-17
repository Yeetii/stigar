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

    it('starts all tile requests immediately without a frontend concurrency cap', async () => {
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
