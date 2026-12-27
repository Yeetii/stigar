import { describe, expect, it } from 'vitest';
import { parseCoordinates } from './coordinates';

describe('parseCoordinates', () => {
    it('parses DMS coordinates used by feature search', () => {
        expect(parseCoordinates('63°14\'32.1"N 12°11\'50.2"E')).toEqual({
            lat: 63.24225,
            lon: 12.197277777777778,
        });
    });

    it('parses plain decimal coordinates', () => {
        expect(parseCoordinates('63.24225, 12.197278')).toEqual({
            lat: 63.24225,
            lon: 12.197278,
        });
    });
});
