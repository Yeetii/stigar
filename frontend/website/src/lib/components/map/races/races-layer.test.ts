import { describe, expect, it } from 'vitest';
import {
    activeRaceLinePaint,
    getRaceHighlightName,
    RACE_LABEL_SORT_KEY,
    resolveMarkedRaceName,
    shouldClearMarkOnClose,
} from './races-layer';

describe('resolveMarkedRaceName', () => {
    const race = (name: string) => ({ _type: 'race', name });

    it('prefers the pinned popup race so the mark survives mouseleave', () => {
        expect(resolveMarkedRaceName({ item: race('Selected') }, true, 'Hovered')).toBe('Selected');
    });

    it('falls back to the hovered race when nothing is pinned', () => {
        expect(resolveMarkedRaceName(null, false, 'Hovered')).toBe('Hovered');
    });

    it('uses hover when a popup exists but is not pinned', () => {
        expect(resolveMarkedRaceName({ item: race('Shown') }, false, 'Hovered')).toBe('Hovered');
    });

    it('returns empty for a closed popup with no hover so the mark clears', () => {
        expect(resolveMarkedRaceName({ item: race('Closed') }, false, '')).toBe('');
    });
});

describe('shouldClearMarkOnClose', () => {
    it('clears the mark for a genuine close (popup no longer pinned)', () => {
        expect(shouldClearMarkOnClose(false)).toBe(true);
    });

    it('does not clear while the popup is still pinned (re-add close event)', () => {
        expect(shouldClearMarkOnClose(true)).toBe(false);
    });
});

describe('activeRaceLinePaint', () => {
    it('uses the category color expression so the selected race looks like hover', () => {
        const paint = activeRaceLinePaint();
        expect(Array.isArray(paint['line-color'])).toBe(true);
        expect((paint['line-color'] as unknown[])[0]).toBe('case');
    });

    it('uses a zoom-interpolated width like the hover layer', () => {
        const paint = activeRaceLinePaint();
        const width = paint['line-width'] as unknown[];
        expect(width[0]).toBe('interpolate');
        expect(width[1]).toEqual(['linear']);
        expect(width[2]).toEqual(['zoom']);
    });
});

describe('getRaceHighlightName', () => {
    const race = (name: string) => ({ _type: 'race', name, geometryType: 'LineString' });

    it('returns empty string when no popup is open', () => {
        expect(getRaceHighlightName(null)).toBe('');
    });

    it('returns the name of a single race popup so its highlight can be reapplied', () => {
        expect(getRaceHighlightName({ item: race('Tour du Mont Blanc') })).toBe(
            'Tour du Mont Blanc'
        );
    });

    it('returns the active race when a popup has multiple items', () => {
        const popup = {
            item: race('Fallback'),
            items: [{ item: race('First') }, { item: race('Second') }],
            itemIndex: 1,
        };
        expect(getRaceHighlightName(popup)).toBe('Second');
    });

    it('returns empty string for a non-race popup', () => {
        expect(getRaceHighlightName({ item: { _type: 'waypoint', name: 'Peak' } })).toBe('');
    });
});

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
