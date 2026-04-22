import { derived } from 'svelte/store';
import { racesData } from './races-store';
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

export const filteredRacesData = derived([racesData, raceFilters], ([$racesData, $filters]) => {
    const hasTypeFilter = $filters.raceTypes.length > 0;
    const hasDateFrom = $filters.dateFrom !== '';
    const hasDateTo = $filters.dateTo !== '';
    const hasDistMin = $filters.distanceMin != null;
    const hasDistMax = $filters.distanceMax != null;
    const hasElevMin = $filters.elevationMin != null;
    const hasElevMax = $filters.elevationMax != null;
    const hasMinStones = $filters.minStones != null;
    const hasMinItraPoints = $filters.minItraPoints != null;
    const hasMaxFee = $filters.maxFee != null;

    if (
        !hasTypeFilter &&
        !hasDateFrom &&
        !hasDateTo &&
        !hasDistMin &&
        !hasDistMax &&
        !hasElevMin &&
        !hasElevMax &&
        !hasMinStones &&
        !hasMinItraPoints &&
        !hasMaxFee
    ) {
        return $racesData;
    }

    const features = $racesData.features.filter((feature) => {
        const props = feature.properties ?? {};

        if (hasTypeFilter) {
            const raceTypes = props.raceType
                ? String(props.raceType)
                      .split(',')
                      .map((t: string) => t.trim())
                : [];
            if (!$filters.raceTypes.some((ft) => raceTypes.includes(ft))) return false;
        }

        if (hasDateFrom || hasDateTo) {
            const date = props.date;
            if (!date) return false;
            if (hasDateFrom && date < $filters.dateFrom) return false;
            if (hasDateTo && date > $filters.dateTo) return false;
        }

        if (hasDistMin || hasDistMax) {
            const distances = parseAllDistancesKm(props.distance);
            const fallback = parseDistanceKm(props.distanceVerbose);
            const candidates =
                distances.length > 0 ? distances : fallback != null ? [fallback] : [];
            if (candidates.length > 0) {
                const inRange = candidates.some((distKm) => {
                    if (hasDistMin && distKm < ($filters.distanceMin ?? 0)) return false;
                    if (hasDistMax && distKm > ($filters.distanceMax ?? Infinity)) return false;
                    return true;
                });
                if (!inRange) return false;
            }
        }

        if (hasElevMin || hasElevMax) {
            const elev =
                props.elevationGain != null && !isNaN(Number(props.elevationGain))
                    ? Number(props.elevationGain)
                    : null;
            if (elev != null) {
                if (hasElevMin && elev < ($filters.elevationMin ?? 0)) return false;
                if (hasElevMax && elev > ($filters.elevationMax ?? Infinity)) return false;
            }
        }

        if (hasMinStones && $filters.minStones != null) {
            const stones = Number(props.runningStones ?? 0);
            if (isNaN(stones) || stones < $filters.minStones) return false;
        }

        if (hasMinItraPoints && $filters.minItraPoints != null) {
            const points = Number(props.itraPoints ?? 0);
            if (isNaN(points) || points < $filters.minItraPoints) return false;
        }

        if (hasMaxFee && $filters.maxFee != null) {
            const fee = Number(props.startFee ?? 0);
            if (isNaN(fee) || fee > $filters.maxFee) return false;
        }

        return true;
    });

    return {
        type: 'FeatureCollection' as const,
        features,
    };
});
