import { describe, expect, it } from 'vitest';
import { languageFromRoutePath, precacheFetchCacheMode, selectPrecachePaths } from './precache';

describe('languageFromRoutePath', () => {
    it('recognizes language prefixes on prerendered route paths', () => {
        expect(languageFromRoutePath('es')).toBe('es');
        expect(languageFromRoutePath('es/app')).toBe('es');
        expect(languageFromRoutePath('pt-BR/terms')).toBe('pt-BR');
    });

    it('leaves unlocalized routes alone', () => {
        for (const path of ['', 'app', 'privacy', '404', 'admin', 'authenticate', 'embed']) {
            expect(languageFromRoutePath(path)).toBeNull();
        }
    });
});

describe('precacheFetchCacheMode', () => {
    it('reuses the HTTP cache for hashed immutable files only', () => {
        expect(precacheFetchCacheMode('/_app/immutable/chunks/main.ABC.js')).toBe('default');
        expect(precacheFetchCacheMode('/app.html')).toBe('reload');
        expect(precacheFetchCacheMode('/index.html')).toBe('reload');
    });
});

describe('selectPrecachePaths', () => {
    const base = {
        immutable: [
            '_app/immutable/chunks/main.ABC.js',
            '_app/immutable/locales/es.ES123.js',
            '_app/immutable/locales/de.DE456.js',
            '_app/immutable/assets/interface.ABC.png',
            '_app/immutable/assets/interface.DEF.webp',
        ],
        assets: ['icon.svg', 'en.manifest.webmanifest'],
        prerendered: [
            '',
            'app',
            'privacy',
            'es',
            'es/app',
            'es/privacy',
            'de',
            'de/app',
            'de/privacy',
        ],
        shellRoutes: ['/', '/index.html', '/app', '/app.html'],
    };

    it('keeps only the active language dictionaries, pages and the app shell', () => {
        const paths = selectPrecachePaths({ ...base, activeLanguage: 'es', scope: '' });

        expect(paths).toContain('/_app/immutable/chunks/main.ABC.js');
        expect(paths).toContain('/_app/immutable/locales/es.ES123.js');
        expect(paths).not.toContain('/_app/immutable/locales/de.DE456.js');

        expect(paths).toContain('/app.html');
        expect(paths).toContain('/es.html');
        expect(paths).toContain('/es/app.html');
        expect(paths).toContain('/es/privacy.html');
        expect(paths).not.toContain('/de.html');
        expect(paths).not.toContain('/de/app.html');
        expect(paths).not.toContain('/de/privacy.html');
    });

    it('keeps large image assets out of the install precache', () => {
        const paths = selectPrecachePaths({ ...base, activeLanguage: 'es', scope: '' });

        expect(paths).toContain('/_app/immutable/chunks/main.ABC.js');
        expect(paths).not.toContain('/_app/immutable/assets/interface.ABC.png');
        expect(paths).not.toContain('/_app/immutable/assets/interface.DEF.webp');
        expect(paths).toContain('/icon.svg');
    });

    it('drops every localized page and dictionary when no language is active', () => {
        const paths = selectPrecachePaths({ ...base, activeLanguage: null, scope: '' });

        expect(paths).not.toContain('/_app/immutable/locales/es.ES123.js');
        expect(paths).not.toContain('/_app/immutable/locales/de.DE456.js');
        expect(paths).not.toContain('/es.html');
        expect(paths).not.toContain('/de/privacy.html');
        expect(paths).toContain('/privacy.html');
    });

    it('applies the service worker scope and removes duplicates', () => {
        const paths = selectPrecachePaths({
            ...base,
            activeLanguage: 'es',
            scope: '/stigar',
            shellRoutes: base.shellRoutes.map((path) =>
                path === '/' ? '/stigar/' : `/stigar${path}`
            ),
        });

        expect(paths).toContain('/stigar/_app/immutable/locales/es.ES123.js');
        expect(paths).toContain('/stigar/es/app.html');
        expect(paths).toContain('/stigar/');
        expect(paths.filter((path) => path === '/stigar/')).toHaveLength(1);
        expect(paths.every((path) => path.startsWith('/stigar'))).toBe(true);
    });
});
