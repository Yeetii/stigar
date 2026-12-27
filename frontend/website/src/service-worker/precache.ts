import { languages } from '#lib/languages.js';

/** Locale dictionaries are emitted here by the custom Vite chunkFileNames rule. */
export const LOCALE_CHUNK_PREFIX = '_app/immutable/locales/';

/** Large docs screenshots under `_app/immutable/assets/` stay out of install precache. */
const IMAGE_ASSET_PATTERN = /\.(?:png|jpe?g|webp|avif|gif)$/i;

export function isImageAssetPath(path: string): boolean {
    return IMAGE_ASSET_PATTERN.test(path);
}

/**
 * Hashed immutable build files never change under the same URL, so the HTTP
 * cache can be reused during install precache; shell HTML stays revalidated.
 */
export function precacheFetchCacheMode(path: string): 'default' | 'reload' {
    return path.includes('/immutable/') ? 'default' : 'reload';
}

export function unique<T>(values: T[]): T[] {
    return [...new Set(values)];
}

export function addScopeToPath(path: string, scope: string): string {
    if (scope === '') return path;
    if (path === '/') return `${scope}/`;
    return `${scope}${path}`;
}

export function removeScopeFromPath(path: string, scope: string): string {
    if (scope === '') return path;
    if (path === scope) return '/';
    return path.startsWith(`${scope}/`) ? path.slice(scope.length) || '/' : path;
}

/** Returns the language code when a prerendered route path starts with one. */
export function languageFromRoutePath(path: string): string | null {
    const first = path.replace(/^\/+/, '').split('/')[0];
    return first && Object.prototype.hasOwnProperty.call(languages, first) ? first : null;
}

export interface PrecacheSelection {
    /** Manifest paths, relative to the app root (e.g. `_app/immutable/chunks/x.js`). */
    immutable: string[];
    /** Static asset paths, relative to the app root (e.g. `icon.svg`). */
    assets: string[];
    /** Prerendered route paths (e.g. `es/app`, `privacy`, `''`). */
    prerendered: string[];
    /** Language of the page that registered the service worker, when known. */
    activeLanguage: string | null;
    /** Normalized service worker scope, `''` or a path without a trailing slash. */
    scope: string;
    /** Already-scoped app shell paths that must always be available offline. */
    shellRoutes: string[];
}

/**
 * Install-time precache is limited to the app shell, the active language and
 * the JS/CSS/assets needed to boot the app. Other locales, images (docs
 * screenshots are multi-megabyte) and localized pages stay in APP_ASSETS so the
 * runtime cache-first handler stores them the first time they are requested.
 */
export function selectPrecachePaths({
    immutable,
    assets,
    prerendered,
    activeLanguage,
    scope,
    shellRoutes,
}: PrecacheSelection): string[] {
    const scoped = (path: string) => addScopeToPath(path, scope);
    const isLocaleChunk = (path: string) => path.startsWith(LOCALE_CHUNK_PREFIX);
    const isActiveLocaleChunk = (path: string) =>
        activeLanguage !== null && path.startsWith(`${LOCALE_CHUNK_PREFIX}${activeLanguage}.`);

    return unique([
        ...immutable
            .filter(
                (path) =>
                    !isImageAssetPath(path) && (!isLocaleChunk(path) || isActiveLocaleChunk(path))
            )
            .map((path) => scoped(`/${path}`)),
        ...assets.map((path) => scoped(`/${path}`)),
        ...prerendered
            .filter((path) => {
                const language = languageFromRoutePath(path);
                return language === null || language === activeLanguage;
            })
            .map((path) => {
                const trimmed = path.replace(/\/+$/, '');
                return trimmed === '' ? scoped('/') : scoped(`/${trimmed}.html`);
            }),
        ...shellRoutes,
    ]);
}
