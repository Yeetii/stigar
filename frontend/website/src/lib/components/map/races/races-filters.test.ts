import { describe, expect, it } from 'vitest';
import {
    parseAllDistancesKm,
    parseDistanceKm,
    raceDistanceKmBounds,
    raceDistanceMatchesFilters,
} from './races-filters';

describe('parseAllDistancesKm', () => {
    it('parses single km strings', () => {
        expect(parseAllDistancesKm('12 km')).toEqual([12]);
        expect(parseAllDistancesKm('12.5 KM')).toEqual([12.5]);
        expect(parseAllDistancesKm('12 k')).toEqual([12]);
        expect(parseAllDistancesKm('about 42 km')).toEqual([42]);
    });

    it('parses comma-separated lists', () => {
        expect(parseAllDistancesKm('12 km, 34 km')).toEqual([12, 34]);
        expect(parseAllDistancesKm('100 km, 50 km, 170 km')).toEqual([100, 50, 170]);
    });

    it('handles numbers', () => {
        expect(parseAllDistancesKm(42)).toEqual([42]);
    });
});

describe('parseDistanceKm', () => {
    it('returns first segment for lists', () => {
        expect(parseDistanceKm('12 km, 34 km')).toBe(12);
    });
});

describe('raceDistanceKmBounds', () => {
    it('returns min and max for multiple segments', () => {
        expect(raceDistanceKmBounds('12 km, 34 km')).toEqual({ min: 12, max: 34 });
    });
});

describe('raceDistanceMatchesFilters', () => {
    it('uses longest segment for min filter', () => {
        expect(
            raceDistanceMatchesFilters('12 km, 100 km', { distanceMin: 50, distanceMax: null })
        ).toBe(true);
        expect(
            raceDistanceMatchesFilters('12 km, 30 km', { distanceMin: 50, distanceMax: null })
        ).toBe(false);
    });

    it('uses shortest segment for max filter', () => {
        expect(
            raceDistanceMatchesFilters('12 km, 100 km', { distanceMin: null, distanceMax: 20 })
        ).toBe(true);
        expect(
            raceDistanceMatchesFilters('30 km, 100 km', { distanceMin: null, distanceMax: 20 })
        ).toBe(false);
    });

    it('passes when no distance filters', () => {
        expect(raceDistanceMatchesFilters('nope', { distanceMin: null, distanceMax: null })).toBe(
            true
        );
    });

    it('fails unparseable distance when a filter is set', () => {
        expect(
            raceDistanceMatchesFilters('unknown', { distanceMin: 1, distanceMax: null })
        ).toBe(false);
    });
});
