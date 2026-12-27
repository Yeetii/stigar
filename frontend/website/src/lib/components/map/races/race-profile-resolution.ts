import type { RaceProfileSource } from './races-store';

export function getOptionalString(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }

    const trimmedValue = value.trim();
    return trimmedValue.length > 0 ? trimmedValue : undefined;
}

export function hasRaceProfileData(
    race: RaceProfileSource | null | undefined
): race is RaceProfileSource {
    if (!race) {
        return false;
    }

    if (typeof race.gpx === 'string' && race.gpx.trim().length > 0) {
        return true;
    }

    return (
        race.geometryType === 'LineString' &&
        Array.isArray(race.linestring) &&
        race.linestring.length > 0
    );
}

export function isMatchingRaceCandidate(
    currentRace: RaceProfileSource,
    candidate: RaceProfileSource
): boolean {
    if (currentRace.featureId != null && candidate.featureId != null) {
        return String(currentRace.featureId) === String(candidate.featureId);
    }

    return (
        currentRace.name === candidate.name &&
        currentRace.date === candidate.date &&
        currentRace.distance === candidate.distance
    );
}

export function buildRaceProfileSourceFromFeature(
    feature: GeoJSON.Feature
): RaceProfileSource | null {
    const props = feature.properties;
    if (!props) {
        return null;
    }

    const geometry = feature.geometry;
    const geometryType =
        geometry?.type === 'LineString' || geometry?.type === 'Point'
            ? (geometry.type as 'LineString' | 'Point')
            : undefined;
    const linestring =
        geometry?.type === 'LineString' ? (geometry as GeoJSON.LineString).coordinates : undefined;

    return {
        featureId: feature.id ?? props.featureId,
        name: getOptionalString(props.name),
        gpx: getOptionalString(props.gpx),
        distance: getOptionalString(props.distance),
        date: getOptionalString(props.date),
        geometryType,
        linestring,
        x: props.x != null ? String(props.x) : undefined,
        y: props.y != null ? String(props.y) : undefined,
        zoom: props.zoom != null ? String(props.zoom) : undefined,
    };
}

export function getCachedRaceProfileSource(
    activeRace: RaceProfileSource,
    cachedFeatures: Iterable<GeoJSON.Feature>
): RaceProfileSource | null {
    for (const feature of cachedFeatures) {
        const candidate = buildRaceProfileSourceFromFeature(feature);
        if (
            candidate &&
            hasRaceProfileData(candidate) &&
            isMatchingRaceCandidate(activeRace, candidate)
        ) {
            return candidate;
        }
    }

    return null;
}

export function resolveRaceProfileSource(
    activeRace: RaceProfileSource | null | undefined,
    raceItems: RaceProfileSource[],
    cachedFeatures: Iterable<GeoJSON.Feature>
): RaceProfileSource | null {
    if (!activeRace) {
        return null;
    }

    if (hasRaceProfileData(activeRace)) {
        return activeRace;
    }

    const matchingRace = raceItems.find(
        (candidate) =>
            hasRaceProfileData(candidate) && isMatchingRaceCandidate(activeRace, candidate)
    );
    if (matchingRace) {
        return matchingRace;
    }

    return getCachedRaceProfileSource(activeRace, cachedFeatures);
}

export function getPreferredRacePopupItemIndex(
    popupItems: Array<{ item: RaceProfileSource }>,
    cachedFeatures: Iterable<GeoJSON.Feature>
): number {
    const raceItems = popupItems.map(({ item }) => item);
    const preferredIndex = popupItems.findIndex(
        ({ item }) => resolveRaceProfileSource(item, raceItems, cachedFeatures) != null
    );
    return preferredIndex >= 0 ? preferredIndex : 0;
}
