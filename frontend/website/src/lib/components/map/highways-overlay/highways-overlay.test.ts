import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const { addProtocol, highwaytiles, setTiles } = vi.hoisted(() => ({
    addProtocol: vi.fn(),
    highwaytiles: {
        get: vi.fn(),
        put: vi.fn(),
        bulkDelete: vi.fn(),
        delete: vi.fn(),
    },
    setTiles: vi.fn(),
}));

vi.mock('maplibre-gl', () => ({ addProtocol }));

vi.mock('#lib/config.js', () => ({
    config: { apiUrl: 'http://localhost:7071/api/' },
}));

vi.mock('#lib/db.js', () => ({ db: { highwaytiles } }));

vi.mock('#lib/logic/settings.js', () => ({
    settings: {
        showHighwaysOverlay: { subscribe: vi.fn(() => () => {}) },
        showExploredTrails: { subscribe: vi.fn(() => () => {}) },
    },
}));

vi.mock('#lib/stores/visited-paths.js', () => ({
    visitedPathVisitCounts: { subscribe: vi.fn(() => () => {}) },
}));

vi.mock('./visited-tiles', () => ({ loadVisitedTilesForViewport: vi.fn() }));

vi.mock('#lib/components/map/trails/highways-style.js', () => ({
    HIGHWAYS_VECTOR_SOURCE_ID: 'trails-highways-vector',
    HIGHWAYS_VECTOR_LAYER_IDS: {},
    HIGHWAYS_VISITED_GEOJSON_SOURCE_ID: 'trails-highways-visited',
    VISIT_COUNT_STATE_KEY: 'visitCount',
}));

import {
    attachHighwaysToMap,
    getCanonicalHighwayTileCoordinates,
    getVisibleHighwayTilesForRefresh,
    refreshHighwaysInViewport,
    registerHighwayTileProtocol,
} from './highways-overlay';

type ProtocolHandler = (
    params: { url: string },
    abortController: AbortController
) => Promise<{ data: ArrayBuffer }>;

let handler: ProtocolHandler;
let detach: (() => void) | null = null;

beforeAll(() => {
    registerHighwayTileProtocol();
    handler = addProtocol.mock.calls[0][1] as ProtocolHandler;
});

afterEach(() => {
    detach?.();
    detach = null;
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

describe('incomplete stale-while-revalidate', () => {
    it('overwrites IDB when a still-incomplete tile changes without a byte-length difference, without busting MapLibre', async () => {
        const map = {
            getZoom: () => 10,
            getCenter: () => ({ lng: 0, lat: 0 }),
            isMoving: () => true,
            areTilesLoaded: () => true,
            getSource: vi.fn(() => ({ setTiles })),
            on: vi.fn(),
            off: vi.fn(),
        };
        detach = attachHighwaysToMap(map as never);

        const stalePayload = new ArrayBuffer(8);
        const freshBytes = new Uint8Array(8).fill(7);
        highwaytiles.get.mockResolvedValue({
            z: 10,
            x: 100,
            y: 50,
            time: Date.now(),
            payload: stalePayload,
            isComplete: false,
        });
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(
                new Response(freshBytes, {
                    headers: { 'x-tile-incomplete': 'true' },
                })
            )
        );

        const result = await handler({ url: 'idb-highways://10/100/50' }, new AbortController());
        expect(result.data).toBe(stalePayload);

        await vi.waitFor(() => expect(highwaytiles.put).toHaveBeenCalledTimes(1));
        const written = highwaytiles.put.mock.calls[0][0];
        expect(written.z).toBe(10);
        expect(written.isComplete).toBe(false);
        expect(new Uint8Array(written.payload)).toEqual(freshBytes);
        expect(setTiles).not.toHaveBeenCalled();
    });
});

describe('getCanonicalHighwayTileCoordinates', () => {
    it('maps high zoom tiles to their parent z12 shard', () => {
        expect(getCanonicalHighwayTileCoordinates(13, 4400, 2640)).toEqual({
            z: 12,
            x: 2200,
            y: 1320,
        });
        expect(getCanonicalHighwayTileCoordinates(16, 35200, 21120)).toEqual({
            z: 12,
            x: 2200,
            y: 1320,
        });
    });

    it('maps low zoom tiles to the z12 tile containing them', () => {
        expect(getCanonicalHighwayTileCoordinates(10, 550, 330)).toEqual({
            z: 12,
            x: 2200,
            y: 1320,
        });
    });
});

describe('getVisibleHighwayTilesForRefresh', () => {
    function createMap(zoom: number) {
        return {
            getZoom: () => zoom,
            getBounds: () => ({
                getWest: () => 13.37,
                getEast: () => 13.43,
                getSouth: () => 53.7,
                getNorth: () => 53.74,
            }),
        };
    }

    it('returns the viewport tiles at the clamped floor tile zoom', () => {
        const tiles = getVisibleHighwayTilesForRefresh(createMap(12.7) as never);
        expect(tiles).toEqual([{ z: 12, x: 2200, y: 1320 }]);
    });

    it('clamps zoom to the overlay supported range', () => {
        const atMin = getVisibleHighwayTilesForRefresh(createMap(2) as never);
        expect(atMin.every((tile) => tile.z === 7)).toBe(true);
        const atMax = getVisibleHighwayTilesForRefresh(createMap(20) as never);
        expect(atMax.every((tile) => tile.z === 16)).toBe(true);
    });
});

describe('refreshHighwaysInViewport', () => {
    it('refreshes the canonical z12 shards and evicts ancestors and descendants', async () => {
        const map = {
            getZoom: () => 12.7,
            getCenter: () => ({ lng: 13.4, lat: 53.72 }),
            getBounds: () => ({
                getWest: () => 13.37,
                getEast: () => 13.43,
                getSouth: () => 53.7,
                getNorth: () => 53.74,
            }),
        };
        const fetchMock = vi.fn(() =>
            Promise.resolve(
                new Response(
                    JSON.stringify({
                        tiles: [{ z: 12, x: 2200, y: 1320, refreshed: true }],
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            )
        );
        vi.stubGlobal('fetch', fetchMock);

        const result = await refreshHighwaysInViewport(map as never);

        expect(result).toEqual({ refreshed: 1, failed: 0 });
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('http://localhost:7071/api/tiles/highways/refresh');
        expect(JSON.parse(init.body as string)).toEqual({
            tiles: [{ z: 12, x: 2200, y: 1320 }],
        });

        const deletedKeys = highwaytiles.bulkDelete.mock.calls[0][0] as number[][];
        expect(deletedKeys).toContainEqual([12, 2200, 1320]);
        expect(deletedKeys).toContainEqual([11, 1100, 660]);
        expect(deletedKeys).toContainEqual([13, 4400, 2640]);
        expect(deletedKeys).toContainEqual([16, 35200, 21120]);
    });
});
