import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/config', () => ({
    config: {
        apiUrl: 'http://localhost:7071/api/',
    },
}));

import { loadProtectedAreasForBounds, resetProtectedAreas } from './protected-areas';

type PendingFetch = {
    url: string;
    signal?: AbortSignal;
    aborted: boolean;
};

const pendingFetches: PendingFetch[] = [];

beforeEach(() => {
    vi.stubGlobal(
        'fetch',
        vi.fn((input: string | URL | Request, init?: RequestInit) => {
            return new Promise<Response>((_, reject) => {
                const pendingFetch: PendingFetch = {
                    url: String(input),
                    signal: init?.signal,
                    aborted: false,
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
            [20, 20],
        ]);

        const firstBatch = [...pendingFetches];
        expect(firstBatch.length).toBeGreaterThan(0);

        loadProtectedAreasForBounds([
            [10, 0],
            [30, 20],
        ]);

        await Promise.resolve();

        expect(firstBatch.every((request) => request.aborted)).toBe(true);
    });
});
