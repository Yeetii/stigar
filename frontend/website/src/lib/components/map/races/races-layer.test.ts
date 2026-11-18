import { describe, expect, it } from 'vitest';
import { RACE_LABEL_SORT_KEY } from './races-layer';

describe('RacesLayer label collision and prioritization', () => {
    it('defines a valid nested let expression for symbol-sort-key', () => {
        expect(Array.isArray(RACE_LABEL_SORT_KEY)).toBe(true);
        const expr = RACE_LABEL_SORT_KEY as unknown[];
        expect(expr[0]).toBe('let');
        expect(expr[1]).toBe('distStr');
        // Nested let expressions ensure variables are bound before being referenced
        const innerLet1 = expr[3] as unknown[];
        expect(innerLet1[0]).toBe('let');
        expect(innerLet1[1]).toBe('spaceIdx');
        const innerLet2 = innerLet1[3] as unknown[];
        expect(innerLet2[0]).toBe('let');
        expect(innerLet2[1]).toBe('parsedDist');
    });
});
