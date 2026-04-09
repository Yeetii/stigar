export type ProtectedAreaPopupItem = {
    _type: 'protected-area';
    id: string;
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
