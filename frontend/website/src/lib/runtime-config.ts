export type RuntimeConfigInput = {
    browser: boolean;
    dev: boolean;
    origin?: string;
    publicApiUrl?: string;
    publicSiteUrl?: string;
    publicStravaClientId?: string;
    publicGarminAllowedUserIds?: string;
};

export type RuntimeConfig = {
    apiUrl: string;
    callBackUri: string;
    callBackUriAuth: string;
    stravaClientId: string;
    stravaAuthUrl: string;
    garminAllowedUserIds: string[];
};

const defaultProductionApiUrl = 'https://m920s.tail59cad8.ts.net/api/';
const defaultProductionSiteUrl = 'https://stigar.erikmagnusson.com';
const defaultStravaClientId = '26280';
const defaultGarminAllowedUserIds = ['11908635'];
const localApiUrl = 'http://localhost:7071/api/';
const localProxyApiUrl = '/api/';
const localApiProbePath = 'peaksGroups';
const stravaOAuthScopes = [
    'read',
    'read_all',
    'activity:read',
    'activity:read_all',
    'activity:write',
].join(',');

function trimTrailingSlash(value: string) {
    return value.replace(/\/+$/, '');
}

function toUrlWithTrailingSlash(value: string) {
    return `${trimTrailingSlash(value)}/`;
}

function resolveConfiguredApiUrl(publicApiUrl?: string) {
    if (!publicApiUrl) {
        return undefined;
    }

    return toUrlWithTrailingSlash(publicApiUrl);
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
    const configuredApiUrl = resolveConfiguredApiUrl(input.publicApiUrl);
    const apiUrl = input.dev ? localApiUrl : configuredApiUrl || defaultProductionApiUrl;
    const callBackUriAuth = `${siteUrl}/authenticate`;
    const stravaClientId = input.publicStravaClientId || defaultStravaClientId;
    const garminAllowedUserIds = input.publicGarminAllowedUserIds
        ? input.publicGarminAllowedUserIds
              .split(',')
              .map((id) => id.trim())
              .filter((id) => id.length > 0)
        : defaultGarminAllowedUserIds;

    return {
        apiUrl,
        callBackUri: toUrlWithTrailingSlash(siteUrl),
        callBackUriAuth,
        stravaClientId,
        stravaAuthUrl: `https://www.strava.com/oauth/authorize?client_id=${stravaClientId}&response_type=code&redirect_uri=${encodeURIComponent(callBackUriAuth)}&scope=${encodeURIComponent(stravaOAuthScopes)}`,
        garminAllowedUserIds,
    };
}

let localApiAvailable: boolean | null = null;

export function resetLocalApiAvailabilityCacheForTests() {
    localApiAvailable = null;
}

export async function isLocalApiAvailable(): Promise<boolean> {
    if (localApiAvailable !== null) {
        return localApiAvailable;
    }

    try {
        const response = await fetch(`${localApiUrl}${localApiProbePath}`, {
            method: 'GET',
            mode: 'cors',
        });
        localApiAvailable = response.ok;
    } catch {
        localApiAvailable = false;
    }

    return localApiAvailable;
}

export async function getApiUrl(
    dev: boolean,
    initialApiUrl: string,
    publicApiUrl?: string
): Promise<string> {
    if (!dev) {
        return initialApiUrl;
    }

    if (initialApiUrl !== localApiUrl) {
        return initialApiUrl;
    }

    if (await isLocalApiAvailable()) {
        return localApiUrl;
    }

    if (publicApiUrl) {
        return localProxyApiUrl;
    }

    return defaultProductionApiUrl;
}
