import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    fetchHighwayTile,
    getDescendantHighwayTileCoordinates,
    getStoredHighwayTileCoordinates,
    isHighwayTileResponseIncomplete,
    normalizeWrappedTileX,
    parseHighwayProtocolTileUrl,
    refreshHighwayTiles,
} from './highway-tiles';

describe('parseHighwayProtocolTileUrl', () => {
    it('parses standard highway protocol tile coordinates', () => {
        expect(parseHighwayProtocolTileUrl('idb-highways://12/2050/1363')).toEqual({
            z: 12,
            x: 2050,
            y: 1363,
        });
    });

    it('normalizes wrapped x coordinates used while zoomed out', () => {
        expect(parseHighwayProtocolTileUrl('idb-highways://2/-1/1')).toEqual({
            z: 2,
            x: 3,
            y: 1,
        });
        expect(parseHighwayProtocolTileUrl('idb-highways://2/4/1')).toEqual({
            z: 2,
            x: 0,
            y: 1,
        });
    });

    it('accepts optional query params in protocol URLs', () => {
        expect(parseHighwayProtocolTileUrl('idb-highways://7/90/55?foo=bar')).toEqual({
            z: 7,
            x: 90,
            y: 55,
        });
    });

    it('rejects malformed protocol URLs', () => {
        expect(() => parseHighwayProtocolTileUrl('idb-highways://invalid')).toThrow(
            /Invalid highway tile URL/
        );
        expect(() => parseHighwayProtocolTileUrl('idb-highways://5/1/-1')).toThrow(
            /Invalid highway tile coordinates/
        );
    });
});

describe('normalizeWrappedTileX', () => {
    it('normalizes wrapped x coordinates for cache keys', () => {
        expect(normalizeWrappedTileX(-1, 2)).toBe(3);
        expect(normalizeWrappedTileX(4, 2)).toBe(0);
    });
});

describe('getStoredHighwayTileCoordinates', () => {
    it('keeps z12+ tiles at their requested coordinates', () => {
        expect(getStoredHighwayTileCoordinates(14, 8203, 5454, 12)).toEqual({
            z: 14,
            x: 8203,
            y: 5454,
        });
    });

    it('keeps canonical-or-lower zoom tiles unchanged apart from wrapping x', () => {
        expect(getStoredHighwayTileCoordinates(12, -1, 1363, 12)).toEqual({
            z: 12,
            x: 4095,
            y: 1363,
        });
    });
});

describe('getDescendantHighwayTileCoordinates', () => {
    it('returns all descendant overzoom cache tiles for a stored tile', () => {
        expect(getDescendantHighwayTileCoordinates(12, 2050, 1363, 14)).toEqual([
            { z: 13, x: 4100, y: 2726 },
            { z: 13, x: 4100, y: 2727 },
            { z: 13, x: 4101, y: 2726 },
            { z: 13, x: 4101, y: 2727 },
            { z: 14, x: 8200, y: 5452 },
            { z: 14, x: 8200, y: 5453 },
            { z: 14, x: 8200, y: 5454 },
            { z: 14, x: 8200, y: 5455 },
            { z: 14, x: 8201, y: 5452 },
            { z: 14, x: 8201, y: 5453 },
            { z: 14, x: 8201, y: 5454 },
            { z: 14, x: 8201, y: 5455 },
            { z: 14, x: 8202, y: 5452 },
            { z: 14, x: 8202, y: 5453 },
            { z: 14, x: 8202, y: 5454 },
            { z: 14, x: 8202, y: 5455 },
            { z: 14, x: 8203, y: 5452 },
            { z: 14, x: 8203, y: 5453 },
            { z: 14, x: 8203, y: 5454 },
            { z: 14, x: 8203, y: 5455 },
        ]);
    });
});

describe('isHighwayTileResponseIncomplete', () => {
    it('returns true when x-tile-incomplete header is true', () => {
        const headers = new Headers({ 'x-tile-incomplete': 'true' });
        expect(isHighwayTileResponseIncomplete(headers)).toBe(true);
    });

    it('returns false when cache-control is no-store without the incomplete header', () => {
        // Force-refresh responses use no-store so browsers never cache them, but the
        // payload itself is complete and must be cached by the client as complete.
        const headers = new Headers({ 'cache-control': 'no-store' });
        expect(isHighwayTileResponseIncomplete(headers)).toBe(false);
    });

    it('returns false when neither incompleteness marker is present', () => {
        const headers = new Headers({ 'cache-control': 'public,max-age=60' });
        expect(isHighwayTileResponseIncomplete(headers)).toBe(false);
    });
});

describe('fetchHighwayTile', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('marks tile as incomplete when the API returns x-tile-incomplete=true', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(new Uint8Array(), {
                        status: 200,
                        headers: { 'x-tile-incomplete': 'true' },
                    })
                )
            )
        );

        const result = await fetchHighwayTile('https://example.com/', 8, 1, 2);
        expect(result.isComplete).toBe(false);
    });

    it('marks tile as complete by default', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(new Uint8Array(), {
                        status: 200,
                        headers: { 'cache-control': 'public,max-age=60' },
                    })
                )
            )
        );

        const result = await fetchHighwayTile('https://example.com/', 8, 1, 2);
        expect(result.isComplete).toBe(true);
    });

    it('throws a rate-limit error with Retry-After on 429', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(null, { status: 429, headers: { 'retry-after': '120' } })
                )
            )
        );

        await expect(fetchHighwayTile('https://example.com/', 12, 1, 2)).rejects.toMatchObject({
            name: 'HighwayRefreshRateLimitedError',
            retryAfterSeconds: 120,
        });
    });

    it('throws an unauthorized error on 401', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(null, { status: 401 })))
        );

        await expect(fetchHighwayTile('https://example.com/', 12, 1, 2)).rejects.toMatchObject({
            name: 'HighwayRefreshUnauthorizedError',
        });
    });
});

describe('refreshHighwayTiles', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('posts the tile list to the refresh endpoint and returns the JSON body', async () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve(
                new Response(JSON.stringify({ tiles: [{ z: 14, x: 1, y: 2, refreshed: true }] }), {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                })
            )
        );
        vi.stubGlobal('fetch', fetchMock);

        const result = await refreshHighwayTiles('https://example.com/api/', [
            { z: 14, x: 1, y: 2 },
        ]);

        expect(result.tiles[0].refreshed).toBe(true);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('https://example.com/api/tiles/highways/refresh');
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body as string)).toEqual({ tiles: [{ z: 14, x: 1, y: 2 }] });
    });

    it('throws a rate-limit error with Retry-After on 429', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(null, { status: 429, headers: { 'retry-after': '60' } })
                )
            )
        );

        await expect(
            refreshHighwayTiles('https://example.com/api/', [{ z: 14, x: 1, y: 2 }])
        ).rejects.toMatchObject({ name: 'HighwayRefreshRateLimitedError', retryAfterSeconds: 60 });
    });

    it('throws an unauthorized error on 401', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(null, { status: 401 })))
        );

        await expect(
            refreshHighwayTiles('https://example.com/api/', [{ z: 14, x: 1, y: 2 }])
        ).rejects.toMatchObject({ name: 'HighwayRefreshUnauthorizedError' });
    });
});
