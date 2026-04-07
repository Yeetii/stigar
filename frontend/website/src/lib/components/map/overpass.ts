const OVERPASS_ENDPOINTS = [
    'https://overpass.openstreetmap.fr/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
];

const DEFAULT_TIMEOUT_MS = 12000;

function withTimeout(timeoutMs: number) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    return {
        signal: controller.signal,
        clear: () => clearTimeout(timeoutId),
    };
}

export async function fetchOverpassJson(query: string, timeoutMs = DEFAULT_TIMEOUT_MS) {
    let lastError: Error | null = null;

    for (const endpoint of OVERPASS_ENDPOINTS) {
        const { signal, clear } = withTimeout(timeoutMs);

        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
                },
                body: `data=${encodeURIComponent(query)}`,
                signal,
            });

            if (!response.ok) {
                throw new Error(`Overpass ${response.status} from ${endpoint}`);
            }

            return await response.json();
        } catch (error) {
            lastError = error instanceof Error ? error : new Error(String(error));
        } finally {
            clear();
        }
    }

    throw lastError ?? new Error('Overpass request failed');
}
