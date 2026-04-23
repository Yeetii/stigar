import type { ExpressionSpecification } from 'maplibre-gl';

/** Default route / point fill (no stones and no ITRA points). */
export const RACE_COLOR_DEFAULT = '#e11d48';
/** Has UTMB Running Stones only. */
export const RACE_COLOR_UTMB_STONES = '#000d44';
/** Has ITRA points only. */
export const RACE_COLOR_ITRA_POINTS = '#8bd03c';

/** Swatch + label for the races overlay (keeps map colors and UI in sync). */
export const RACE_ROUTE_COLOR_LEDGER = [
    { key: 'default', color: RACE_COLOR_DEFAULT, label: 'Standard' },
    { key: 'utmb', color: RACE_COLOR_UTMB_STONES, label: 'UTMB' },
    { key: 'itra', color: RACE_COLOR_ITRA_POINTS, label: 'ITRA' },
] as const;

/** `line-color` / `circle-color` from tile `runningStones` + `itraPoints`. */
export function raceRouteFillColorExpression(): ExpressionSpecification {
    const stones = ['to-number', ['coalesce', ['get', 'runningStones'], 0]];
    const itra = ['to-number', ['coalesce', ['get', 'itraPoints'], 0]];
    // `case`: [cond, out, cond, out, …, default]
    return [
        'case',
        ['>', stones, 0],
        RACE_COLOR_UTMB_STONES,
        ['>', itra, 0],
        RACE_COLOR_ITRA_POINTS,
        RACE_COLOR_DEFAULT,
    ] as unknown as ExpressionSpecification;
}
