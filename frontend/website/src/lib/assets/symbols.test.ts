import { describe, expect, it } from 'vitest';
import { getSymbolKey, resolveWaypointSymbol } from './symbols';

describe('resolveWaypointSymbol', () => {
    it('maps Gaia symbol names to built-in Trailscope symbols', () => {
        expect(getSymbolKey('building-24')).toBe('building');
        expect(getSymbolKey('restaurant-24')).toBe('restaurant');
        expect(getSymbolKey('campsite-24')).toBe('campground');
        expect(getSymbolKey('red-pin-down.png')).toBe('information');
    });

    it('maps natural feature aliases to the closest supported symbols', () => {
        expect(getSymbolKey('cave')).toBe('scenic_area');
        expect(getSymbolKey('cliff')).toBe('scenic_area');
        expect(getSymbolKey('hotspring')).toBe('water_source');
    });

    it('extracts emoji symbols from GPX sym values', () => {
        expect(resolveWaypointSymbol('emoji-🏠')).toEqual({
            raw: 'emoji-🏠',
            emoji: '🏠',
            id: 'emoji-1f3e0',
        });
    });
});
