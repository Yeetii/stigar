/**
 * Extracts the ISO 3166-1 alpha-2 country code from an admin-boundary feature's
 * properties. The API stores the canonical `countryCode` property; raw OSM tags
 * use a few different spellings and casings (e.g. `isO3166-1:alpha2`).
 */
const COUNTRY_CODE_KEYS = [
    'countryCode',
    'ISO3166-1:alpha2',
    'ISO3166-1',
    'country_code_iso3166_1_alpha_2',
];

export function getCountryCodeFromProperties(
    properties: Record<string, unknown> | null | undefined
): string | null {
    if (!properties) return null;

    const lowerCaseMap = new Map<string, unknown>();
    for (const [key, value] of Object.entries(properties)) {
        lowerCaseMap.set(key.toLowerCase(), value);
    }

    for (const key of COUNTRY_CODE_KEYS) {
        const value = lowerCaseMap.get(key.toLowerCase());
        if (typeof value === 'string' && value.trim().length > 0) {
            return value.trim().toUpperCase();
        }
    }

    return null;
}
