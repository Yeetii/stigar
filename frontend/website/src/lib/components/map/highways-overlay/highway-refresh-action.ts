import type * as maplibregl from 'maplibre-gl';
import {
    HighwayRefreshRateLimitedError,
    HighwayRefreshUnauthorizedError,
} from '#lib/components/map/highways-overlay/highway-tiles.js';
import { refreshHighwaysInViewport } from '#lib/components/map/highways-overlay/highways-overlay.js';

export type HighwayRefreshActionResult =
    | { kind: 'refreshed'; refreshed: number; failed: number }
    | { kind: 'rate-limited'; retryAfterSeconds: number }
    | { kind: 'unauthorized' }
    | { kind: 'error'; message: string };

/**
 * Runs the "Refresh highways here" action for the current map viewport and turns
 * expected failures into a result the UI can show as a toast.
 */
export async function runHighwayRefreshAction(
    map: maplibregl.Map
): Promise<HighwayRefreshActionResult> {
    try {
        const { refreshed, failed } = await refreshHighwaysInViewport(map);
        return { kind: 'refreshed', refreshed, failed };
    } catch (error) {
        if (error instanceof HighwayRefreshRateLimitedError) {
            return { kind: 'rate-limited', retryAfterSeconds: error.retryAfterSeconds };
        }
        if (error instanceof HighwayRefreshUnauthorizedError) {
            return { kind: 'unauthorized' };
        }
        return {
            kind: 'error',
            message: error instanceof Error ? error.message : String(error),
        };
    }
}
