export type PeakPopupItem = {
    _type: 'peak';
    id: string;
    osmId: string;
    osmPath: string;
    lat: number;
    lon: number;
    name?: string;
    country?: string;
    elevation?: number | string;
    summitsCount?: number | string;
    firstAscent?: string;
    lastAscent?: string;
    summited?: boolean;
    tags: Record<string, string>;
};

export type PeakFeatureProperties = Record<string, unknown> & {
    name?: string;
    country?: string;
    elevation?: number | string;
    ele?: number | string;
    summitsCount?: number | string;
    firstAscent?: string;
    lastAscent?: string;
    wikidata?: string;
    wikimedia_commons?: string;
    osmId?: string;
    osmPath?: string;
};

export function getPeakTags(properties: PeakFeatureProperties | undefined) {
    if (!properties) {
        return {};
    }

    return Object.fromEntries(
        Object.entries(properties)
            .filter(([, value]) => value !== undefined && value !== null)
            .map(([key, value]) => [key, String(value)])
    );
}

export function getPeakOsmId(feature: GeoJSON.Feature) {
    const properties = (feature.properties ?? {}) as PeakFeatureProperties;
    return String(properties.osmId ?? feature.id ?? '');
}

export function getPeakOsmPath(osmId: string, properties?: PeakFeatureProperties) {
    const explicitPath = properties?.osmPath;
    if (typeof explicitPath === 'string' && explicitPath.length > 0) {
        return explicitPath;
    }

    const normalized = osmId.trim();
    const prefixed = normalized.match(/^(node|way|relation|rel):(\d+)$/i);
    if (prefixed) {
        const rawType = prefixed[1].toLowerCase();
        const type = rawType === 'rel' ? 'relation' : rawType;
        return `${type}/${prefixed[2]}`;
    }

    return normalized ? `node/${normalized}` : '';
}

export function getPeakElevation(properties: PeakFeatureProperties | undefined) {
    if (!properties) {
        return undefined;
    }

    return properties.elevation ?? properties.ele;
}

export function normalizePeakFeature(feature: GeoJSON.Feature): GeoJSON.Feature {
    const properties = (feature.properties ?? {}) as PeakFeatureProperties;
    const osmId = getPeakOsmId(feature);
    const normalizedProperties: PeakFeatureProperties = {
        ...properties,
        osmId,
        osmPath: getPeakOsmPath(osmId, properties),
    };

    const elevation = getPeakElevation(normalizedProperties);
    if (elevation !== undefined) {
        normalizedProperties.elevation = elevation;
    }

    return {
        ...feature,
        properties: normalizedProperties,
    };
}
