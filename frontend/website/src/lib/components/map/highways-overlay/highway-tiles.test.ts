import { describe, expect, it } from 'vitest';
import { parseHighwayProtocolTileUrl } from './highway-tiles';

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
