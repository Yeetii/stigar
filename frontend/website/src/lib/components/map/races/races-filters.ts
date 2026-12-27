import { settings } from '#lib/logic/settings.js';
import type { RaceFilters } from '#lib/logic/settings.js';

export type { RaceFilters } from '#lib/logic/settings.js';

export const raceFilters = settings.raceFilters;

/**
 * One-shot check: if the persisted dateFrom is older than today, bump it to today.
 * Skips the initial default value and waits for the DB-restored value before checking.
 */
export function bumpRaceDateFromIfStale(): void {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;

    let emitCount = 0;
    const unsub = raceFilters.subscribe((filters) => {
        emitCount++;
        // First emit is the in-memory default; wait for the second (DB-restored) value.
        if (emitCount < 2) return;
        queueMicrotask(() => unsub());

        if (filters.dateFrom && filters.dateFrom < todayStr) {
            raceFilters.update((f) => ({ ...f, dateFrom: todayStr }));
        }
    });
}

export function parseDistanceKm(value: string | number | undefined | null): number | null {
    if (value == null) return null;
    if (typeof value === 'number') return isNaN(value) ? null : value;
    const first = parseAllDistancesKm(String(value))[0];
    return first ?? null;
}

/** Split on comma, keep only digits and `.`, then parse each segment (min/max via `raceDistanceKmBounds`). */
export function parseAllDistancesKm(value: unknown): number[] {
    if (value == null) return [];
    if (typeof value === 'number') {
        return Number.isFinite(value) ? [value] : [];
    }
    return String(value)
        .split(',')
        .map((part) => {
            const cleaned = part.replace(/[^\d.]/g, '');
            if (cleaned === '' || cleaned === '.') return null;
            const n = parseFloat(cleaned);
            return Number.isFinite(n) ? n : null;
        })
        .filter((n): n is number => n !== null);
}

/** Parsed km range from a `distance` property (e.g. `"12 km"`, `"12 km, 34 km"`). */
export function raceDistanceKmBounds(distance: unknown): { min: number; max: number } | null {
    const parts = parseAllDistancesKm(distance);
    if (parts.length === 0) return null;
    return { min: Math.min(...parts), max: Math.max(...parts) };
}

/**
 * Distance filters compare against all listed race distances:
 * - min filter: the longest option must be ≥ `distanceMin` (race offers something long enough).
 * - max filter: the shortest option must be ≤ `distanceMax` (race offers something short enough).
 */
export function raceDistanceMatchesFilters(
    distance: unknown,
    filters: Pick<RaceFilters, 'distanceMin' | 'distanceMax'>
): boolean {
    if (filters.distanceMin == null && filters.distanceMax == null) return true;
    const bounds = raceDistanceKmBounds(distance);
    if (!bounds) return false;
    if (filters.distanceMin != null && bounds.max < filters.distanceMin) return false;
    if (filters.distanceMax != null && bounds.min > filters.distanceMax) return false;
    return true;
}
