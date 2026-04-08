import { fetchOverpassJson } from '$lib/components/map/overpass';

export type PeakPopupItem = {
    _type: 'peak';
    id: string;
    osmId: string;
    lat: number;
    lon: number;
    name?: string;
    country?: string;
    elevation?: number | string;
    summitsCount?: number | string;
    firstAscent?: string;
    lastAscent?: string;
    summited?: boolean;
};

export type PeakOsmDetails = {
    osmId: string;
    osmPath: string;
    tags: Record<string, string>;
};

type OsmElementType = 'node' | 'way' | 'relation';

const peakOsmDetailsCache = new Map<string, Promise<PeakOsmDetails | null>>();

function parsePeakOsmReference(osmId: string) {
    const normalized = osmId.trim();
    const prefixed = normalized.match(/^(node|way|relation|rel):(\d+)$/i);
    if (prefixed) {
        const rawType = prefixed[1].toLowerCase();
        const type = (rawType === 'rel' ? 'relation' : rawType) as OsmElementType;
        return {
            id: prefixed[2],
            query: `${type}(${prefixed[2]})[natural=peak];`,
            fallbackPath: `${type}/${prefixed[2]}`,
        };
    }

    const numeric = normalized.match(/^(\d+)$/);
    if (numeric) {
        return {
            id: numeric[1],
            query: `nwr(id:${numeric[1]})[natural=peak];`,
            fallbackPath: `node/${numeric[1]}`,
        };
    }

    return null;
}

export function getPeakOsmPath(osmId: string) {
    return parsePeakOsmReference(osmId)?.fallbackPath;
}

export function buildPeakOsmDetailsQuery(osmId: string) {
    const parsed = parsePeakOsmReference(osmId);
    if (!parsed) {
        return null;
    }

    return `[out:json];(${parsed.query});out center tags qt;`;
}

export async function fetchPeakOsmDetails(osmId: string): Promise<PeakOsmDetails | null> {
    const normalized = osmId.trim();
    const cached = peakOsmDetailsCache.get(normalized);
    if (cached) {
        return cached;
    }

    const query = buildPeakOsmDetailsQuery(normalized);
    const fallbackPath = getPeakOsmPath(normalized);
    if (!query || !fallbackPath) {
        return null;
    }

    const request = fetchOverpassJson(query)
        .then((data) => {
            const element = data?.elements?.[0];
            if (!element?.tags) {
                return null;
            }

            const type = (element.type ?? 'node') as OsmElementType;
            return {
                osmId: normalized,
                osmPath: `${type}/${element.id ?? fallbackPath.split('/')[1]}`,
                tags: element.tags as Record<string, string>,
            } satisfies PeakOsmDetails;
        })
        .catch((error) => {
            peakOsmDetailsCache.delete(normalized);
            throw error;
        });

    peakOsmDetailsCache.set(normalized, request);
    return request;
}
