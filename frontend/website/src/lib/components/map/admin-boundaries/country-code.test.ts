import { describe, expect, it } from 'vitest';
import { getCountryCodeFromProperties } from './country-code';

describe('getCountryCodeFromProperties', () => {
    it('prefers the canonical countryCode property the API emits', () => {
        expect(getCountryCodeFromProperties({ countryCode: 'SE' })).toBe('SE');
    });

    it('uppercases lowercase codes', () => {
        expect(getCountryCodeFromProperties({ countryCode: 'se' })).toBe('SE');
    });

    it('falls back to raw OSM tag spellings and casings', () => {
        expect(getCountryCodeFromProperties({ 'isO3166-1:alpha2': 'no' })).toBe('NO');
        expect(getCountryCodeFromProperties({ 'ISO3166-1': 'FR' })).toBe('FR');
        expect(getCountryCodeFromProperties({ country_code_iso3166_1_alpha_2: 'de' })).toBe('DE');
    });

    it('matches keys case-insensitively', () => {
        expect(getCountryCodeFromProperties({ countrycode: 'NL' })).toBe('NL');
    });

    it('returns null when no country code is present', () => {
        expect(getCountryCodeFromProperties({ name: 'Sweden' })).toBeNull();
        expect(getCountryCodeFromProperties({ countryCode: '   ' })).toBeNull();
        expect(getCountryCodeFromProperties(null)).toBeNull();
    });
});
