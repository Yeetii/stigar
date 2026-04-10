import { idsMatch } from '$lib/components/map/id-matching';

export type ProtectedAreaPopupItem = {
    _type: 'protected-area';
    id: string;
    osmPath?: string;
    name?: string;
    areaType: string;
    lat: number;
    lon: number;
    visitsCount?: number;
    firstVisit?: string;
    lastVisit?: string;
    wikidata?: string | null;
    wikimediaCommons?: string | null;
};

export type ProtectedAreaVisitCandidate = {
    areaId?: string | null;
    name?: string | null;
    areaType?: string | null;
    wikidata?: string | null;
};

function toOptionalString(value: unknown) {
    if (value === null || value === undefined) {
        return undefined;
    }

    const stringValue = String(value);
    return stringValue.length > 0 ? stringValue : undefined;
}

export function buildProtectedAreaVisitCandidate(input: {
    areaId?: unknown;
    name?: unknown;
    areaType?: unknown;
    wikidata?: unknown;
}): ProtectedAreaVisitCandidate {
    return {
        areaId: toOptionalString(input.areaId),
        name: toOptionalString(input.name),
        areaType: toOptionalString(input.areaType),
        wikidata: toOptionalString(input.wikidata),
    };
}

export function protectedAreaVisitMatches(
    visitedArea: ProtectedAreaVisitCandidate,
    candidate: ProtectedAreaVisitCandidate
) {
    if (idsMatch(visitedArea.areaId, candidate.areaId)) {
        return true;
    }

    if (visitedArea.wikidata && candidate.wikidata && visitedArea.wikidata === candidate.wikidata) {
        return true;
    }

    return Boolean(
        visitedArea.name &&
        candidate.name &&
        visitedArea.areaType &&
        candidate.areaType &&
        visitedArea.name === candidate.name &&
        visitedArea.areaType === candidate.areaType
    );
}

export function findMatchingProtectedAreaVisit<T extends ProtectedAreaVisitCandidate>(
    visitedAreas: T[],
    candidate: ProtectedAreaVisitCandidate
) {
    return visitedAreas.find((visitedArea) => protectedAreaVisitMatches(visitedArea, candidate));
}

export function debugMatchingProtectedAreaVisit<T extends ProtectedAreaVisitCandidate>(
    visitedAreas: T[],
    candidate: ProtectedAreaVisitCandidate
) {
    console.groupCollapsed('[ProtectedAreaPopup] visit matching');
    console.log('candidate', candidate);
    console.log('visitedAreas.length', visitedAreas.length);

    const matchedArea = visitedAreas.find((visitedArea, index) => {
        const matched = protectedAreaVisitMatches(visitedArea, candidate);
        console.log('compare', {
            index,
            visitedAreaId: visitedArea.areaId,
            candidateAreaId: candidate.areaId,
            matched,
        });
        return matched;
    });

    console.log('matchedArea', matchedArea ?? null);
    console.groupEnd();

    return matchedArea;
}

export function getProtectedAreaOsmPath(osmId: string) {
    const normalized = osmId.trim();
    const prefixed = normalized.match(/^(node|way|relation|rel):(\d+)$/i);
    if (prefixed) {
        const rawType = prefixed[1].toLowerCase();
        const type = rawType === 'rel' ? 'relation' : rawType;
        return `${type}/${prefixed[2]}`;
    }

    return normalized ? `relation/${normalized}` : '';
}

export function getAreaTypeLabel(areaType: string): string {
    switch (areaType) {
        case 'national_park':
            return 'National park';
        case 'nature_reserve':
            return 'Nature reserve';
        default:
            return 'Protected area';
    }
}
