import { browser, dev } from '$app/environment';
import { env } from '$env/dynamic/public';
import { resolveRuntimeConfig, getApiUrl } from './runtime-config';

const { PUBLIC_API_URL, PUBLIC_SITE_URL, PUBLIC_STRAVA_CLIENT_ID, PUBLIC_GARMIN_ALLOWED_USER_IDS } =
    env;

let initialConfig = resolveRuntimeConfig({
    browser,
    dev,
    origin: browser ? window.location.origin : undefined,
    publicApiUrl: PUBLIC_API_URL,
    publicSiteUrl: PUBLIC_SITE_URL,
    publicStravaClientId: PUBLIC_STRAVA_CLIENT_ID,
    publicGarminAllowedUserIds: PUBLIC_GARMIN_ALLOWED_USER_IDS,
});

export let config = initialConfig;

let configReadyPromise: Promise<void> | null = null;

export function initializeConfig(): Promise<void> {
    if (!browser || !dev) {
        return Promise.resolve();
    }
    if (!configReadyPromise) {
        configReadyPromise = getApiUrl(dev, initialConfig.apiUrl, PUBLIC_API_URL).then((apiUrl) => {
            config.apiUrl = apiUrl;
        });
    }
    return configReadyPromise;
}

// Kick off the probe immediately so config is ready before any fetch fires
if (browser && dev) {
    void initializeConfig();
}
