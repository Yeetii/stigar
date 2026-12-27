import { describe, expect, it } from 'vitest';
import { isTerrainActive, terrainStyleKey } from './terrain-style';

describe('isTerrainActive', () => {
    it('is false when terrain is null or no pitch is applied', () => {
        expect(isTerrainActive(null)).toBe(false);
        expect(isTerrainActive({ source: 'maptiler-dem', exaggeration: 0 })).toBe(false);
    });

    it('is true when pitched with a positive exaggeration', () => {
        expect(isTerrainActive({ source: 'maptiler-dem', exaggeration: 1 })).toBe(true);
    });
});

describe('terrainStyleKey', () => {
    it('omits the source when terrain is inactive so style rebuilds ignore it', () => {
        expect(terrainStyleKey(null)).toBe('terrain:none,0');
        expect(terrainStyleKey({ source: 'mapterhorn', exaggeration: 0 })).toBe('terrain:none,0');
    });

    it('includes source and exaggeration when active', () => {
        expect(terrainStyleKey({ source: 'maptiler-dem', exaggeration: 1 })).toBe(
            'terrain:maptiler-dem,1'
        );
    });
});
