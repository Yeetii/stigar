import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';
import { isByteRangeRequest } from './fetch-routing';
import {
    addScopeToPath,
    languageFromRoutePath,
    precacheFetchCacheMode,
    removeScopeFromPath,
    selectPrecachePaths,
    unique,
} from './precache';

const sw = self as ServiceWorkerGlobalScope;

const APP_CACHE = `stigar-app-${version}`;
const DEFAULT_BASEMAP_CACHE = 'stigar-basemaps-v1';
const scopePath = new URL(sw.registration.scope).pathname;
const normalizedScopePath = scopePath.endsWith('/') ? scopePath.slice(0, -1) : scopePath;
const scope = (path: string) => addScopeToPath(path, normalizedScopePath);
const unscope = (path: string) => removeScopeFromPath(path, normalizedScopePath);

const APP_SHELL_ROUTES = unique(['/', '/index.html', '/app', '/app/', '/app.html'].map(scope));
// Everything stays eligible for cache-first routing so a locale or page that
// was not part of the install precache is cached the first time it is used.
const APP_ASSETS = unique([
    ...immutable.map((entry) => scope(`/${entry.path}`)),
    ...assets.map((entry) => scope(`/${entry.path}`)),
    ...prerendered.map((entry) => scope(`/${entry.path}`)),
    ...APP_SHELL_ROUTES,
]);
const DOWNLOAD_CONCURRENCY = 4;
const INSTALL_CONCURRENCY = 6;

function isAppRoute(path: string) {
    return /^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?app\/?$/.test(path);
}

function navigationCandidates(pathname: string) {
    const trimmed = pathname.replace(/\/$/, '');
    if (trimmed === '') {
        return [pathname, scope('/'), scope('/index.html')];
    }

    return unique([
        pathname,
        pathname.endsWith('/') ? trimmed : `${pathname}/`,
        `${trimmed}.html`,
        `${pathname}/index.html`,
    ]);
}

function shouldCacheBasemapRequest(url: URL) {
    return (
        url.hostname === 'lately-lenient-feline.global.ssl.fastly.net' ||
        /(^|\.)maptiler\.com$/i.test(url.hostname) ||
        url.hostname.includes('tile.openstreetmap.org') ||
        url.hostname.includes('opentopomap.org') ||
        url.hostname.includes('openstreetmap.fr') ||
        url.hostname.includes('refuges.info') ||
        url.pathname.includes('/tiles/') ||
        url.pathname.endsWith('/style.json') ||
        url.pathname.endsWith('.pbf') ||
        url.pathname.endsWith('.mvt') ||
        url.pathname.endsWith('.webp') ||
        url.pathname.endsWith('.png') ||
        url.pathname.endsWith('.jpg') ||
        url.pathname.endsWith('.jpeg') ||
        url.pathname.endsWith('.json')
    );
}

function isHighwayForceRefreshRequest(url: URL) {
    return (
        url.pathname.includes('/tiles/highways/') && url.searchParams.get('forceRefresh') === 'true'
    );
}

function isHighwayTileRequest(url: URL) {
    return url.pathname.includes('/tiles/highways/');
}

function isLocalDevApiRequest(url: URL) {
    return url.origin === 'http://localhost:7071' && url.pathname.startsWith('/api/');
}

sw.addEventListener('install', (event) => {
    event.waitUntil(cacheAppAssets().then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((key) => key.startsWith('stigar-app-') && key !== APP_CACHE)
                        .map((key) => caches.delete(key))
                )
            )
            .then(() => sw.clients.claim())
    );
});

async function cacheFirst(request: Request, cacheName: string) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;

    const response = await fetch(request);
    // Only whole (200) or opaque responses can be stored: the Cache API
    // rejects partial (206) responses, and `ok` alone would let them through.
    if (response.status === 200 || response.type === 'opaque') {
        await cache.put(request, response.clone());
    }
    return response;
}

async function activeLanguage(): Promise<string | null> {
    const clients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
        const path = unscope(new URL(client.url).pathname);
        const language = languageFromRoutePath(path);
        if (language) return language;
    }
    return null;
}

async function withConcurrency<T>(
    items: T[],
    limit: number,
    task: (item: T) => Promise<void>
): Promise<void> {
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (true) {
                const index = next++;
                if (index >= items.length) return;
                await task(items[index]);
            }
        })
    );
}

async function cacheAppAssets() {
    const cache = await caches.open(APP_CACHE);
    const paths = selectPrecachePaths({
        immutable: immutable.map((entry) => entry.path),
        assets: assets.map((entry) => entry.path),
        prerendered: prerendered.map((entry) => entry.path),
        activeLanguage: await activeLanguage(),
        scope: normalizedScopePath,
        shellRoutes: APP_SHELL_ROUTES,
    });

    await withConcurrency(paths, INSTALL_CONCURRENCY, async (path) => {
        try {
            const response = await fetch(path, { cache: precacheFetchCacheMode(path) });
            if (response.ok) {
                await cache.put(path, response.clone());
            }
        } catch {
            // One optional asset must not prevent service worker install.
        }
    });
}

async function cachedBasemapResponse(request: Request) {
    const cache = await caches.open(DEFAULT_BASEMAP_CACHE);
    return cache.match(request, { ignoreVary: true });
}

async function navigationResponse(request: Request) {
    const cache = await caches.open(APP_CACHE);

    try {
        const response = await fetch(request);
        if (response.ok) {
            await cache.put(request, response.clone());
        }
        return response;
    } catch {
        const url = new URL(request.url);
        const scopedPath = unscope(url.pathname);
        const candidates = [
            ...navigationCandidates(url.pathname),
            ...(isAppRoute(scopedPath) ? APP_SHELL_ROUTES : []),
        ];

        for (const candidate of unique(candidates)) {
            const cached = await cache.match(candidate, { ignoreSearch: true, ignoreVary: true });
            if (cached) return cached;
        }

        return new Response('This page is not available offline.', {
            status: 503,
            headers: { 'content-type': 'text/plain;charset=utf-8' },
        });
    }
}

sw.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);

    if (event.request.mode === 'navigate') {
        event.respondWith(navigationResponse(event.request));
        return;
    }

    // Byte-range requests (e.g. PMTiles archives) must go straight to the
    // network: the Cache API cannot serve or store them correctly.
    if (isByteRangeRequest(event.request)) {
        event.respondWith(fetch(event.request));
        return;
    }

    if (APP_ASSETS.includes(url.pathname)) {
        event.respondWith(cacheFirst(event.request, APP_CACHE));
        return;
    }

    event.respondWith(
        cachedBasemapResponse(event.request).then((cached) => {
            if (isHighwayTileRequest(url)) {
                return fetch(event.request);
            }
            if (isHighwayForceRefreshRequest(url)) {
                return fetch(event.request);
            }
            if (isLocalDevApiRequest(url)) {
                return fetch(event.request).catch(
                    () =>
                        new Response('', {
                            status: 503,
                            statusText: 'Local API unavailable',
                        })
                );
            }
            if (cached) return cached;
            if (shouldCacheBasemapRequest(url)) {
                return cacheFirst(event.request, DEFAULT_BASEMAP_CACHE);
            }
            return fetch(event.request);
        })
    );
});

function broadcast(message: unknown) {
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        clients.forEach((client) => client.postMessage(message));
    });
}

async function cachePack(packId: string, cacheName: string, urls: string[]) {
    const cache = await caches.open(cacheName);
    let completed = 0;
    let failed = 0;
    let actualBytes = 0;
    let nextIndex = 0;

    async function cacheNext(): Promise<void> {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= urls.length) return;

        const url = urls[index];
        try {
            const request = new Request(url, { mode: 'cors', credentials: 'omit' });
            const cached = await cache.match(url, { ignoreVary: true });
            if (cached) {
                actualBytes += Number(cached.headers.get('content-length') ?? 0);
            } else {
                const response = await fetch(request);
                if (!response.ok && response.type !== 'opaque') {
                    throw new Error(`HTTP ${response.status}`);
                }
                actualBytes += Number(response.headers.get('content-length') ?? 0);
                try {
                    await cache.put(url, response.clone());
                } catch {
                    throw new Error('Cache write failed');
                }
            }
            completed += 1;
        } catch {
            failed += 1;
        }

        broadcast({
            type: 'BASEMAP_PACK_PROGRESS',
            packId,
            completed,
            failed,
            total: urls.length,
            actualBytes,
        });

        await cacheNext();
    }

    await Promise.all(
        Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, urls.length) }, () => cacheNext())
    );

    broadcast({
        type: 'BASEMAP_PACK_COMPLETE',
        packId,
        completed,
        failed,
        total: urls.length,
        actualBytes,
    });
}

async function deletePack(cacheName: string, urls: string[]) {
    const cache = await caches.open(cacheName);
    await Promise.all(urls.map((url) => cache.delete(url)));
}

sw.addEventListener('message', (event) => {
    const data = event.data as {
        type?: string;
        packId?: string;
        cacheName?: string;
        urls?: string[];
    };

    if (data.type === 'CACHE_BASEMAP_PACK' && data.packId && data.urls) {
        event.waitUntil(cachePack(data.packId, data.cacheName ?? DEFAULT_BASEMAP_CACHE, data.urls));
    } else if (data.type === 'DELETE_BASEMAP_PACK' && data.urls) {
        event.waitUntil(deletePack(data.cacheName ?? DEFAULT_BASEMAP_CACHE, data.urls));
    }
});
