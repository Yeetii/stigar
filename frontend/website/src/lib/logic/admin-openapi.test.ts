import { describe, expect, it } from 'vitest';
import {
    isAdminApiPath,
    isOpenApiDocument,
    normalizeOpenApiPaths,
    openApiSpecUrls,
} from './admin-openapi';

describe('openApiSpecUrls', () => {
    it('prefers the self-hosted spec locations and handles a trailing slash', () => {
        const urls = openApiSpecUrls('https://m920s.example.ts.net/api/');

        expect(urls.slice(0, 2)).toEqual([
            'https://m920s.example.ts.net/api/openapi/source.json',
            'https://m920s.example.ts.net/openapi/v1.json',
        ]);
    });

    it('produces the same locations without a trailing slash', () => {
        expect(openApiSpecUrls('https://m920s.example.ts.net/api')).toEqual(
            openApiSpecUrls('https://m920s.example.ts.net/api/')
        );
    });

    it('keeps legacy candidates as a fallback for older backends', () => {
        const urls = openApiSpecUrls('/api/');

        expect(urls).toContain('/api/openapi/v3.json');
        expect(urls).toContain('/api/openapi/v2.json');
        expect(urls).toContain('/api/swagger.json');
    });
});

describe('isOpenApiDocument', () => {
    it('accepts OpenAPI 3 and Swagger documents with paths', () => {
        expect(isOpenApiDocument({ openapi: '3.1.1', paths: {} })).toBe(true);
        expect(isOpenApiDocument({ swagger: '2.0', paths: {} })).toBe(true);
    });

    it.each([null, undefined, 'spec', 42, { openapi: '3.1.1' }, { paths: {} }])(
        'rejects incomplete documents (%p)',
        (value) => {
            expect(isOpenApiDocument(value)).toBe(false);
        }
    );
});

describe('normalizeOpenApiPaths', () => {
    it('strips the /api prefix that the generated spec adds on top of the /api base url', () => {
        const document = {
            openapi: '3.1.1',
            paths: {
                '/api/manage/status': { get: { operationId: 'GetAdminStatus_Get' } },
                '/manage/users': { get: { operationId: 'GetUsersStatus_Get' } },
            },
        };

        expect(normalizeOpenApiPaths(document).paths).toEqual({
            '/manage/status': { get: { operationId: 'GetAdminStatus_Get' } },
            '/manage/users': { get: { operationId: 'GetUsersStatus_Get' } },
        });
    });

    it('merges operations when both prefixed and unprefixed paths are present', () => {
        const document = {
            paths: {
                '/api/manage/users': { get: { operationId: 'get' } },
                '/manage/users': { delete: { operationId: 'delete' } },
            },
        };

        expect(normalizeOpenApiPaths(document).paths['/manage/users']).toEqual({
            get: { operationId: 'get' },
            delete: { operationId: 'delete' },
        });
    });

    it('leaves documents without paths untouched', () => {
        expect(normalizeOpenApiPaths({ openapi: '3.1.1' })).toEqual({ openapi: '3.1.1' });
    });
});

describe('isAdminApiPath', () => {
    it('matches manage endpoints without matching similarly named public paths', () => {
        expect(isAdminApiPath('/manage/status')).toBe(true);
        expect(isAdminApiPath('/manage')).toBe(true);
        expect(isAdminApiPath('/management')).toBe(false);
        expect(isAdminApiPath('/paths/manage/status')).toBe(false);
    });
});
