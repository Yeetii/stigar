export type ParsedCoordinates = {
    lat: number;
    lon: number;
};

function dms(deg: number, min: number, sec: number, dir: string): number {
    const value = deg + min / 60 + sec / 3600;
    return dir === 'S' || dir === 'W' ? -value : value;
}

function isValidLatLon(lat: number, lon: number) {
    return (
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        lat >= -90 &&
        lat <= 90 &&
        lon >= -180 &&
        lon <= 180
    );
}

export function parseCoordinates(input: string): ParsedCoordinates | null {
    const trimmed = input.trim();
    if (!trimmed) return null;

    const dmsMatch = trimmed.match(
        /(\d+)[°d]\s*(\d+)[''′]\s*(\d+(?:[.,]\d+)?)["""″]\s*([NSns])[,;\s]+(\d+)[°d]\s*(\d+)[''′]\s*(\d+(?:[.,]\d+)?)["""″]\s*([EWew])/i
    );
    if (dmsMatch) {
        const lat = dms(
            +dmsMatch[1],
            +dmsMatch[2],
            +dmsMatch[3].replace(',', '.'),
            dmsMatch[4].toUpperCase()
        );
        const lon = dms(
            +dmsMatch[5],
            +dmsMatch[6],
            +dmsMatch[7].replace(',', '.'),
            dmsMatch[8].toUpperCase()
        );
        if (isValidLatLon(lat, lon)) return { lat, lon };
    }

    const dmMatch = trimmed.match(
        /(\d+)[°d]\s*(\d+(?:[.,]\d+)?)[''′]\s*([NSns])[,;\s]+(\d+)[°d]\s*(\d+(?:[.,]\d+)?)[''′]\s*([EWew])/i
    );
    if (dmMatch) {
        const lat = dms(+dmMatch[1], +dmMatch[2].replace(',', '.'), 0, dmMatch[3].toUpperCase());
        const lon = dms(+dmMatch[4], +dmMatch[5].replace(',', '.'), 0, dmMatch[6].toUpperCase());
        if (isValidLatLon(lat, lon)) return { lat, lon };
    }

    const decDirMatch = trimmed.match(
        /([NSns]?)\s*([-+]?\d+(?:[.,]\d+)?)\s*°?\s*([NSns]?)\s*[,;\s]+\s*([EWew]?)\s*([-+]?\d+(?:[.,]\d+)?)\s*°?\s*([EWew]?)/i
    );
    if (decDirMatch) {
        const latDir = (decDirMatch[1] || decDirMatch[3] || '').toUpperCase();
        const lonDir = (decDirMatch[4] || decDirMatch[6] || '').toUpperCase();
        let lat = +decDirMatch[2].replace(',', '.');
        let lon = +decDirMatch[5].replace(',', '.');
        if (latDir === 'S') lat = -Math.abs(lat);
        if (lonDir === 'W') lon = -Math.abs(lon);
        if (isValidLatLon(lat, lon)) return { lat, lon };
    }

    const parts = trimmed.replace(/[,;]/, ' ').trim().split(/\s+/);
    if (parts.length >= 2) {
        const lat = parseFloat(parts[0].replace(',', '.'));
        const lon = parseFloat(parts[1].replace(',', '.'));
        if (isValidLatLon(lat, lon)) return { lat, lon };
    }

    return null;
}
