import { lngLatToTileIndices } from './geo';

export type TileFetcherConfig = {
    tileZoom: number;
    getApiUrl: (x: number, y: number) => string;
    normalizeFeature?: (f: GeoJSON.Feature) => GeoJSON.Feature;
    ttlMs?: number;
    onTileLoaded?: () => void;
    /**
     * Maximum number of concurrent network fetches. When omitted (default) there
     * is no frontend cap and requests are issued immediately. Set this to a small
     * number (e.g. 6) to reduce fan-out lag when many tiles are requested at once.
     */
    maxConcurrency?: number;
};

export type TileFetcher = {
    fetchTile: (
        x: number,
        y: number,
        mode: 'viewport' | 'preload',
        signal?: AbortSignal
    ) => Promise<void>;
    ensureTilesNear: (center: { lng: number; lat: number }) => void;
    ensureTilesForBoundingBox: (
        bounds: { west: number; south: number; east: number; north: number },
        signal?: AbortSignal
    ) => Promise<void>;
    getFeatures: () => GeoJSON.Feature[];
    clear: () => void;
};

export function createTileFetcher(config: TileFetcherConfig): TileFetcher {
    const queriedTiles = new Set<string>();
    const activeTileRequests = new Map<
        string,
        { mode: 'viewport' | 'preload'; controller: AbortController | null; promise: Promise<void> }
    >();
    const features: GeoJSON.Feature[] = [];
    const featureIdSet = new Set<string>();

    // Per-fetcher concurrency semaphore (only active when maxConcurrency is set).
    let activeCount = 0;
    const waitingQueue: Array<() => void> = [];

    function acquireSlot(signal: AbortSignal | undefined): Promise<void> {
        const max = config.maxConcurrency;
        if (max === undefined || activeCount < max) {
            activeCount++;
            return Promise.resolve();
        }
        return new Promise<void>((resolve, reject) => {
            function tryResolve() {
                signal?.removeEventListener('abort', onAbort);
                resolve();
            }
            function onAbort() {
                const idx = waitingQueue.indexOf(tryResolve);
                if (idx >= 0) {
                    waitingQueue.splice(idx, 1);
                }
                reject(new DOMException('Aborted', 'AbortError'));
            }
            waitingQueue.push(tryResolve);
            signal?.addEventListener('abort', onAbort, { once: true });
        });
    }

    function releaseSlot(): void {
        // Transfer the slot to the next waiting request, or decrement if none.
        while (waitingQueue.length > 0) {
            const next = waitingQueue.shift()!;
            next();
            return;
        }
        activeCount = Math.max(0, activeCount - 1);
    }

    // Internal: fetch a single tile
    async function fetchTileInternal(
        x: number,
        y: number,
        mode: 'viewport' | 'preload',
        signal?: AbortSignal
    ): Promise<void> {
        const key = `${x},${y}`;
        if (signal?.aborted) {
            return;
        }
        if (queriedTiles.has(key)) {
            return;
        }

        const existingRequest = activeTileRequests.get(key);
        if (existingRequest) {
            if (mode === 'preload' && existingRequest.mode === 'viewport') {
                existingRequest.mode = 'preload';
            }
            return existingRequest.promise;
        }

        queriedTiles.add(key);

        const controller = mode === 'viewport' ? new AbortController() : null;
        const combinedSignal = signal
            ? controller
                ? AbortSignal.any([signal, controller.signal])
                : signal
            : controller?.signal;

        const request = (async () => {
            let slotAcquired = false;
            try {
                if (combinedSignal?.aborted) {
                    queriedTiles.delete(key);
                    return;
                }

                if (config.maxConcurrency !== undefined) {
                    await acquireSlot(combinedSignal);
                    slotAcquired = true;
                }

                if (combinedSignal?.aborted) {
                    queriedTiles.delete(key);
                    return;
                }
                const url = config.getApiUrl(x, y);
                const response = await fetch(url, { signal: combinedSignal });
                if (combinedSignal?.aborted) {
                    queriedTiles.delete(key);
                    return;
                }
                if (!response.ok) {
                    throw new Error(`Failed to fetch tile ${x},${y}`);
                }
                if (response.status === 204) {
                    return;
                }

                const data: GeoJSON.FeatureCollection = await response.json();
                const normalizedFeatures = config.normalizeFeature
                    ? data.features.map(config.normalizeFeature)
                    : data.features;

                for (const f of normalizedFeatures) {
                    const featureId = String(f.id ?? '');
                    if (!featureIdSet.has(featureId)) {
                        featureIdSet.add(featureId);
                        features.push(f);
                    }
                }
                config.onTileLoaded?.();
            } catch (err) {
                queriedTiles.delete(key);
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }
                throw err;
            } finally {
                activeTileRequests.delete(key);
                if (slotAcquired) {
                    releaseSlot();
                }
            }
        })();

        activeTileRequests.set(key, { mode, controller, promise: request });
        return request;
    }

    // Public API
    return {
        async fetchTile(
            x: number,
            y: number,
            mode: 'viewport' | 'preload' = 'viewport',
            signal?: AbortSignal
        ) {
            return fetchTileInternal(x, y, mode, signal);
        },

        ensureTilesNear(center: { lng: number; lat: number }) {
            const tile = lngLatToTileIndices(center.lng, center.lat, config.tileZoom);
            const nextViewportTileKeys = new Set<string>();

            // Calculate 3x3 grid around center tile, sorted by distance
            const tiles: Array<{ x: number; y: number; distanceSq: number }> = [];
            for (let x = tile.x - 1; x <= tile.x + 1; x++) {
                for (let y = tile.y - 1; y <= tile.y + 1; y++) {
                    const dx = x - tile.x;
                    const dy = y - tile.y;
                    tiles.push({ x, y, distanceSq: dx * dx + dy * dy });
                }
            }
            tiles.sort((a, b) => a.distanceSq - b.distanceSq);

            for (const { x, y } of tiles) {
                const key = `${x},${y}`;
                nextViewportTileKeys.add(key);
                void fetchTileInternal(x, y, 'viewport');
            }

            // Abort preload requests that are no longer needed
            for (const [key, request] of activeTileRequests) {
                if (request.mode === 'viewport' && !nextViewportTileKeys.has(key)) {
                    request.controller?.abort();
                }
            }
        },

        async ensureTilesForBoundingBox(
            bounds: { west: number; south: number; east: number; north: number },
            signal?: AbortSignal
        ) {
            const { x: x0, y: y0 } = lngLatToTileIndices(
                bounds.west,
                bounds.north,
                config.tileZoom
            );
            const { x: x1, y: y1 } = lngLatToTileIndices(
                bounds.east,
                bounds.south,
                config.tileZoom
            );

            const promises: Promise<void>[] = [];
            for (let x = x0; x <= x1; x++) {
                for (let y = y0; y <= y1; y++) {
                    promises.push(fetchTileInternal(x, y, 'viewport', signal));
                }
            }
            await Promise.all(promises);
        },

        getFeatures() {
            return [...features];
        },

        clear() {
            for (const request of activeTileRequests.values()) {
                request.controller?.abort();
            }
            queriedTiles.clear();
            activeTileRequests.clear();
            waitingQueue.length = 0;
            activeCount = 0;
            features.length = 0;
            featureIdSet.clear();
        },
    };
}
