import { settings } from '$lib/logic/settings';

export type { RaceFilters } from '$lib/logic/settings';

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
    const str = String(value);
    // Handle comma-separated distances (e.g. "50 km, 100 km, 170 km") — return first value
    const parts = str.split(',');
    for (const part of parts) {
        const match = part.trim().match(/^(\d+(?:[.,]\d+)?)\s*km?$/i);
        if (match) return parseFloat(match[1].replace(',', '.'));
    }
    return null;
}

export function parseAllDistancesKm(value: string | undefined | null): number[] {
    if (value == null) return [];
    return String(value)
        .split(',')
        .map((part) => {
            const match = part.trim().match(/^(\d+(?:[.,]\d+)?)\s*km?$/i);
            return match ? parseFloat(match[1].replace(',', '.')) : null;
        })
        .filter((n): n is number => n !== null);
}
