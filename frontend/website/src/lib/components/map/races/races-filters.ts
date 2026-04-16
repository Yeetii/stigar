import { writable, derived } from 'svelte/store';
import { racesData } from './races-store';

export type RaceFilters = {
    raceTypes: string[];
    dateFrom: string;
    dateTo: string;
    distanceMin: number | null;
    distanceMax: number | null;
    elevationMin: number | null;
    elevationMax: number | null;
};

export const raceFiltersOpen = writable(false);

export const raceFilters = writable<RaceFilters>({
    raceTypes: [],
    dateFrom: '',
    dateTo: '',
    distanceMin: null,
    distanceMax: null,
    elevationMin: null,
    elevationMax: null,
});

export function parseDistanceKm(value: string | number | undefined | null): number | null {
    if (value == null) return null;
    if (typeof value === 'number') return isNaN(value) ? null : value;
    const match = String(value).match(/^(\d+(?:[.,]\d+)?)\s*km?$/i);
    if (match) return parseFloat(match[1].replace(',', '.'));
    return null;
}

export const availableRaceTypes = derived(racesData, ($racesData) => {
    const types = new Set<string>();
    for (const feature of $racesData.features) {
        const rt = feature.properties?.raceType;
        if (rt) {
            for (const t of String(rt).split(',')) {
                const trimmed = t.trim();
                if (trimmed) types.add(trimmed);
            }
        }
    }
    return [...types].sort();
});

export const filteredRacesData = derived([racesData, raceFilters], ([$racesData, $filters]) => {
    const hasTypeFilter = $filters.raceTypes.length > 0;
    const hasDateFrom = $filters.dateFrom !== '';
    const hasDateTo = $filters.dateTo !== '';
    const hasDistMin = $filters.distanceMin != null;
    const hasDistMax = $filters.distanceMax != null;
    const hasElevMin = $filters.elevationMin != null;
    const hasElevMax = $filters.elevationMax != null;

    if (
        !hasTypeFilter &&
        !hasDateFrom &&
        !hasDateTo &&
        !hasDistMin &&
        !hasDistMax &&
        !hasElevMin &&
        !hasElevMax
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
            const distKm =
                parseDistanceKm(props.distance) ?? parseDistanceKm(props.distanceVerbose);
            if (distKm != null) {
                if (hasDistMin && distKm < ($filters.distanceMin ?? 0)) return false;
                if (hasDistMax && distKm > ($filters.distanceMax ?? Infinity)) return false;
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

        return true;
    });

    return {
        type: 'FeatureCollection' as const,
        features,
    };
});
