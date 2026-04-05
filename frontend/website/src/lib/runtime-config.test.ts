import { describe, expect, it } from 'vitest';
import { resolveRuntimeConfig, resolveSiteUrl } from './runtime-config';

describe('resolveSiteUrl', () => {
    it('uses the current browser origin for preview environments', () => {
        expect(
            resolveSiteUrl({
                browser: true,
                dev: false,
                origin: 'https://gentle-hill-42.azurestaticapps.net/',
                publicSiteUrl: 'https://adventureplanner.erikmagnusson.com/',
            })
        ).toBe('https://gentle-hill-42.azurestaticapps.net');
    });

    it('falls back to the configured public site URL during non-browser builds', () => {
        expect(
            resolveSiteUrl({
                browser: false,
                dev: false,
                publicSiteUrl: 'https://adventureplanner.erikmagnusson.com/',
            })
        ).toBe('https://adventureplanner.erikmagnusson.com');
    });
});

describe('resolveRuntimeConfig', () => {
    it('keeps preview callbacks aligned with the active origin', () => {
        expect(
            resolveRuntimeConfig({
                browser: true,
                dev: false,
                origin: 'https://gentle-hill-42.azurestaticapps.net',
                publicApiUrl: 'https://geo-api.erikmagnusson.com/api',
                publicStravaClientId: '99999',
            })
        ).toEqual({
            apiUrl: 'https://geo-api.erikmagnusson.com/api/',
            callBackUri: 'https://gentle-hill-42.azurestaticapps.net/',
            callBackUriAuth: 'https://gentle-hill-42.azurestaticapps.net/authenticate',
            stravaClientId: '99999',
        });
    });
});
