export type RuntimeConfigInput = {
    browser: boolean;
    dev: boolean;
    origin?: string;
    publicApiUrl?: string;
    publicSiteUrl?: string;
    publicStravaClientId?: string;
};

export type RuntimeConfig = {
    apiUrl: string;
    callBackUri: string;
    callBackUriAuth: string;
    stravaClientId: string;
};

const defaultProductionApiUrl = 'https://geo-api.erikmagnusson.com/api/';
const defaultProductionSiteUrl = 'https://adventureplanner.erikmagnusson.com';
const defaultStravaClientId = '26280';
const localApiUrl = 'http://localhost:7071/api/';

function trimTrailingSlash(value: string) {
    return value.replace(/\/+$/, '');
}

function toUrlWithTrailingSlash(value: string) {
    return `${trimTrailingSlash(value)}/`;
}

export function resolveSiteUrl({ browser, dev, origin, publicSiteUrl }: RuntimeConfigInput) {
    if (dev) {
        return 'http://localhost:5173';
    }

    if (browser && origin) {
        return trimTrailingSlash(origin);
    }

    if (publicSiteUrl) {
        return trimTrailingSlash(publicSiteUrl);
    }

    return defaultProductionSiteUrl;
}

export function resolveRuntimeConfig(input: RuntimeConfigInput): RuntimeConfig {
    const siteUrl = resolveSiteUrl(input);
    const apiUrl = input.dev
        ? localApiUrl
        : toUrlWithTrailingSlash(input.publicApiUrl || defaultProductionApiUrl);

    return {
        apiUrl,
        callBackUri: toUrlWithTrailingSlash(siteUrl),
        callBackUriAuth: `${siteUrl}/authenticate`,
        stravaClientId: input.publicStravaClientId || defaultStravaClientId,
    };
}

let localApiAvailable: boolean | null = null;

export async function isLocalApiAvailable(): Promise<boolean> {
    if (localApiAvailable !== null) {
        return localApiAvailable;
    }

    try {
        const response = await fetch(`${localApiUrl}health`, { method: 'HEAD', mode: 'cors' });
        localApiAvailable = response.ok;
    } catch {
        localApiAvailable = false;
    }

    return localApiAvailable;
}

export async function getApiUrl(dev: boolean, initialApiUrl: string): Promise<string> {
    if (!dev) {
        return initialApiUrl;
    }

    if (await isLocalApiAvailable()) {
        return localApiUrl;
    }

    return defaultProductionApiUrl;
}
