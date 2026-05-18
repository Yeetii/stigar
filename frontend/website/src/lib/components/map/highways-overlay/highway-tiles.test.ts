import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    fetchHighwayTile,
    isHighwayTileResponseIncomplete,
    parseHighwayProtocolTileUrl,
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

describe('isHighwayTileResponseIncomplete', () => {
    it('returns true when x-tile-incomplete header is true', () => {
        const headers = new Headers({ 'x-tile-incomplete': 'true' });
        expect(isHighwayTileResponseIncomplete(headers)).toBe(true);
    });

    it('returns true when cache-control is no-store', () => {
        const headers = new Headers({ 'cache-control': 'no-store' });
        expect(isHighwayTileResponseIncomplete(headers)).toBe(true);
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
});
