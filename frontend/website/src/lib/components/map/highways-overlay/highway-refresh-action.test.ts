import { describe, expect, it, vi } from 'vitest';

const { refreshHighwaysInViewport } = vi.hoisted(() => ({
    refreshHighwaysInViewport: vi.fn(),
}));

vi.mock('#lib/components/map/highways-overlay/highways-overlay.js', () => ({
    refreshHighwaysInViewport,
}));

import { HighwayRefreshRateLimitedError, HighwayRefreshUnauthorizedError } from './highway-tiles';
import { runHighwayRefreshAction } from './highway-refresh-action';

const map = {} as never;

describe('runHighwayRefreshAction', () => {
    it('returns refreshed counts on success', async () => {
        refreshHighwaysInViewport.mockResolvedValueOnce({ refreshed: 2, failed: 1 });

        await expect(runHighwayRefreshAction(map)).resolves.toEqual({
            kind: 'refreshed',
            refreshed: 2,
            failed: 1,
        });
    });

    it('maps rate-limit errors with retry-after', async () => {
        refreshHighwaysInViewport.mockRejectedValueOnce(new HighwayRefreshRateLimitedError(120));

        await expect(runHighwayRefreshAction(map)).resolves.toEqual({
            kind: 'rate-limited',
            retryAfterSeconds: 120,
        });
    });

    it('maps unauthorized errors', async () => {
        refreshHighwaysInViewport.mockRejectedValueOnce(new HighwayRefreshUnauthorizedError());

        await expect(runHighwayRefreshAction(map)).resolves.toEqual({ kind: 'unauthorized' });
    });

    it('maps unexpected errors with their message', async () => {
        refreshHighwaysInViewport.mockRejectedValueOnce(new Error('Network down'));

        await expect(runHighwayRefreshAction(map)).resolves.toEqual({
            kind: 'error',
            message: 'Network down',
        });
    });
});
