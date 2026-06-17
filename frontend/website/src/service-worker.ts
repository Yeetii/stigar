/// <reference lib="webworker" />

import { build, files, version } from '$service-worker';

const sw = self as unknown as ServiceWorkerGlobalScope;

const APP_CACHE = `trailscope-app-${version}`;
const DEFAULT_BASEMAP_CACHE = 'trailscope-basemaps-v1';
const APP_ASSETS = [...build, ...files];
const DOWNLOAD_CONCURRENCY = 4;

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

sw.addEventListener('install', (event) => {
    event.waitUntil(
        caches
            .open(APP_CACHE)
            .then((cache) => cache.addAll(APP_ASSETS))
            .then(() => sw.skipWaiting())
    );
});

sw.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((key) => key.startsWith('trailscope-app-') && key !== APP_CACHE)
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
    if (response.ok || response.type === 'opaque') {
        await cache.put(request, response.clone());
    }
    return response;
}

sw.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);

    if (APP_ASSETS.includes(url.pathname)) {
        event.respondWith(cacheFirst(event.request, APP_CACHE));
        return;
    }

    if (shouldCacheBasemapRequest(url)) {
        event.respondWith(cacheFirst(event.request, DEFAULT_BASEMAP_CACHE));
    }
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
