import { describe, expect, it, vi } from 'vitest';
import { getApiUrl, resolveRuntimeConfig, resolveSiteUrl } from './runtime-config';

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
            stravaAuthUrl:
                'https://www.strava.com/oauth/authorize?client_id=99999&response_type=code&redirect_uri=https%3A%2F%2Fgentle-hill-42.azurestaticapps.net%2Fauthenticate&scope=activity:read',
            stravaClientId: '99999',
        });
    });

    it('uses an explicit public API URL during local dev', () => {
        expect(
            resolveRuntimeConfig({
                browser: true,
                dev: true,
                publicApiUrl: 'http://localhost:8787/api',
            })
        ).toMatchObject({
            apiUrl: 'http://localhost:8787/api/',
        });
    });
});

describe('getApiUrl', () => {
    it('keeps an explicit dev API URL without probing localhost fallback', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');

        await expect(
            getApiUrl(true, 'http://localhost:7071/api/', 'http://localhost:7071/api')
        ).resolves.toBe('http://localhost:7071/api/');

        expect(fetchSpy).not.toHaveBeenCalled();

        fetchSpy.mockRestore();
    });

    it('keeps a non-default dev API URL without probing localhost fallback', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');

        await expect(getApiUrl(true, 'http://localhost:8787/api/')).resolves.toBe(
            'http://localhost:8787/api/'
        );
        expect(fetchSpy).not.toHaveBeenCalled();

        fetchSpy.mockRestore();
    });
});
