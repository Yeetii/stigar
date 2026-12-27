export type HighwayFeature = GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>;

function normalizePathId(value: unknown) {
    if (typeof value === 'bigint') {
        return value.toString();
    }

    if (typeof value !== 'string') {
        return null;
    }

    const trimmed = value.trim();
    if (trimmed.length === 0) {
        return null;
    }

    const withoutWayPrefix = trimmed.startsWith('way:') ? trimmed.slice('way:'.length) : trimmed;
    const compositeIdSuffix = withoutWayPrefix.match(/-(\d+)$/)?.[1];
    return compositeIdSuffix ?? withoutWayPrefix;
}

export function getHighwayFeaturePathId(feature: GeoJSON.Feature | null) {
    if (!feature) {
        return null;
    }

    return (
        normalizePathId(feature.properties?.pathId) ??
        normalizePathId(feature.properties?.rawFeatureId) ??
        normalizePathId(feature.properties?.osmId) ??
        normalizePathId(feature.id)
    );
}

function getFeatureGeometryKey(feature: HighwayFeature) {
    return `${String(feature.id ?? '')}:${JSON.stringify(feature.geometry.coordinates)}`;
}

function pickPreferredProperty(currentValue: unknown, candidateValue: unknown) {
    const isMeaningfulValue = (value: unknown) =>
        typeof value === 'string' && value !== 'missing' && value !== 'unknown' && value !== '';

    if (isMeaningfulValue(candidateValue)) {
        return candidateValue;
    }

    if (isMeaningfulValue(currentValue)) {
        return currentValue;
    }

    return candidateValue ?? currentValue;
}

function mergeClassificationProperties(
    baseProperties: Record<string, unknown>,
    candidateProperties: Record<string, unknown> | null | undefined
) {
    if (!candidateProperties) {
        return baseProperties;
    }

    return {
        ...baseProperties,
        ...candidateProperties,
        surface: pickPreferredProperty(baseProperties.surface, candidateProperties.surface),
        highway: pickPreferredProperty(baseProperties.highway, candidateProperties.highway),
    };
}

function mergeHighwayPropertiesByPathId(features: HighwayFeature[]) {
    const bestPropertiesByPathId = new Map<string, Record<string, unknown>>();

    for (const feature of features) {
        const pathId = getHighwayFeaturePathId(feature);
        if (!pathId) {
            continue;
        }

        const currentProperties = bestPropertiesByPathId.get(pathId) ?? {};
        bestPropertiesByPathId.set(
            pathId,
            mergeClassificationProperties(currentProperties, feature.properties)
        );
    }

    return features.map((feature) => {
        const pathId = getHighwayFeaturePathId(feature);
        if (!pathId) {
            return feature;
        }

        const mergedProperties = bestPropertiesByPathId.get(pathId);
        if (!mergedProperties) {
            return feature;
        }

        return {
            ...feature,
            properties: mergeClassificationProperties(
                mergedProperties,
                feature.properties as Record<string, unknown> | undefined
            ),
        } as HighwayFeature;
    });
}

export function mergeHighwayFeatures(
    existing: HighwayFeature[],
    incoming: GeoJSON.FeatureCollection
): HighwayFeature[] {
    const merged = [...existing];
    const existingByGeometryKey = new Map(
        merged.map(
            (feature, index) => [getFeatureGeometryKey(feature), { feature, index }] as const
        )
    );

    for (const feature of incoming.features) {
        if (
            !feature.geometry ||
            (feature.geometry.type !== 'LineString' && feature.geometry.type !== 'MultiLineString')
        ) {
            continue;
        }

        const typedFeature = feature as HighwayFeature;
        const geometryKey = getFeatureGeometryKey(typedFeature);
        const existingEntry = existingByGeometryKey.get(geometryKey);
        if (existingEntry) {
            merged[existingEntry.index] = {
                ...existingEntry.feature,
                properties: mergeClassificationProperties(
                    existingEntry.feature.properties as Record<string, unknown>,
                    typedFeature.properties as Record<string, unknown> | undefined
                ),
            } as HighwayFeature;
            continue;
        }

        merged.push(typedFeature);
        existingByGeometryKey.set(geometryKey, {
            feature: typedFeature,
            index: merged.length - 1,
        });
    }

    return mergeHighwayPropertiesByPathId(merged);
}
