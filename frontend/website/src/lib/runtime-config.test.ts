import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    getApiUrl,
    resetLocalApiAvailabilityCacheForTests,
    resolveRuntimeConfig,
    resolveSiteUrl,
} from './runtime-config';

beforeEach(() => {
    resetLocalApiAvailabilityCacheForTests();
    vi.restoreAllMocks();
});

describe('resolveSiteUrl', () => {
    it('uses the current browser origin for preview environments', () => {
        expect(
            resolveSiteUrl({
                browser: true,
                dev: false,
                origin: 'https://gentle-hill-42.azurestaticapps.net/',
                publicSiteUrl: 'https://stigar.erikmagnusson.com/',
            })
        ).toBe('https://gentle-hill-42.azurestaticapps.net');
    });

    it('falls back to the configured public site URL during non-browser builds', () => {
        expect(
            resolveSiteUrl({
                browser: false,
                dev: false,
                publicSiteUrl: 'https://stigar.erikmagnusson.com/',
            })
        ).toBe('https://stigar.erikmagnusson.com');
    });
});

describe('resolveRuntimeConfig', () => {
    it('uses the default Garmin allowlist when none is configured', () => {
        expect(resolveRuntimeConfig({ browser: false, dev: false }).garminAllowedUserIds).toEqual([
            '11908635',
        ]);
    });

    it('parses a configured Garmin allowlist and trims whitespace', () => {
        expect(
            resolveRuntimeConfig({
                browser: false,
                dev: false,
                publicGarminAllowedUserIds: '111, 222 , ,333',
            }).garminAllowedUserIds
        ).toEqual(['111', '222', '333']);
    });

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
                'https://www.strava.com/oauth/authorize?client_id=99999&response_type=code&redirect_uri=https%3A%2F%2Fgentle-hill-42.azurestaticapps.net%2Fauthenticate&scope=read%2Cread_all%2Cactivity%3Aread%2Cactivity%3Aread_all%2Cactivity%3Awrite',
            stravaClientId: '99999',
            garminAllowedUserIds: ['11908635'],
        });
    });

    it('defaults to the local API URL during local dev even when a public API URL is configured', () => {
        expect(
            resolveRuntimeConfig({
                browser: true,
                dev: true,
                publicApiUrl: 'http://localhost:8787/api',
            })
        ).toMatchObject({
            apiUrl: 'http://localhost:7071/api/',
        });
    });
});

describe('getApiUrl', () => {
    it('keeps an explicit dev API URL without probing localhost fallback', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

        await expect(
            getApiUrl(true, 'http://localhost:7071/api/', 'http://localhost:7071/api')
        ).resolves.toBe('http://localhost:7071/api/');

        expect(fetchSpy).toHaveBeenCalledWith('http://localhost:7071/api/peaksGroups', {
            method: 'GET',
            mode: 'cors',
        });
    });

    it('keeps a non-default dev API URL without probing localhost fallback', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');

        await expect(getApiUrl(true, 'http://localhost:8787/api/')).resolves.toBe(
            'http://localhost:8787/api/'
        );

        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('keeps the local dev API URL when the probe endpoint responds', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

        await expect(
            getApiUrl(true, 'http://localhost:7071/api/', 'http://localhost:8787/api')
        ).resolves.toBe('http://localhost:7071/api/');
    });

    it('falls back to an explicit dev API URL when the local probe fails', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

        await expect(
            getApiUrl(true, 'http://localhost:7071/api/', 'http://localhost:8787/api')
        ).resolves.toBe('/api/');
    });

    it('falls back to the default production API URL when the local probe fails and no public API URL is configured', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

        await expect(getApiUrl(true, 'http://localhost:7071/api/')).resolves.toBe(
            'https://m920s.tail59cad8.ts.net/api/'
        );
    });
});
