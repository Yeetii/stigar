/**
 * Byte-range requests (HTTP `Range` header) must bypass the service worker
 * cache entirely. The Cache API cannot store partial (206) responses and
 * ignores the `Range` header when matching, so a cached whole-file response
 * would be handed back for a range request, breaking HTTP byte serving
 * (PMTiles archives rely on it).
 */
export function isByteRangeRequest(request: Request): boolean {
    return request.headers.has('range');
}
