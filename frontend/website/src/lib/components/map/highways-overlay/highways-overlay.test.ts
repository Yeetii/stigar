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

import { attachHighwaysToMap, registerHighwayTileProtocol } from './highways-overlay';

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
