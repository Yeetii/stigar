export const MAPTILER_FASTLY_HOST = 'lately-lenient-feline.global.ssl.fastly.net';

export function rewriteMapTilerUrl(url: string): string {
    try {
        const parsed = new URL(url);
        if (!/(^|\.)maptiler\.com$/i.test(parsed.hostname)) {
            return url;
        }
        parsed.hostname = MAPTILER_FASTLY_HOST;
        return parsed.toString();
    } catch {
        return url;
    }
}

export function buildMapTilerFastlyUrl(path: string, keyPlaceholderOrValue: string): string {
    return `https://${MAPTILER_FASTLY_HOST}${path}?key=${keyPlaceholderOrValue}`;
}
