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
        ? 'http://localhost:7071/api/'
        : toUrlWithTrailingSlash(input.publicApiUrl || defaultProductionApiUrl);

    return {
        apiUrl,
        callBackUri: toUrlWithTrailingSlash(siteUrl),
        callBackUriAuth: `${siteUrl}/authenticate`,
        stravaClientId: input.publicStravaClientId || defaultStravaClientId,
    };
}
