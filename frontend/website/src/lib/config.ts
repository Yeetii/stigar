import { browser, dev } from '$app/environment';
import { env } from '$env/dynamic/public';
import { resolveRuntimeConfig, getApiUrl } from './runtime-config';

const { PUBLIC_API_URL, PUBLIC_SITE_URL, PUBLIC_STRAVA_CLIENT_ID } = env;

let initialConfig = resolveRuntimeConfig({
    browser,
    dev,
    origin: browser ? window.location.origin : undefined,
    publicApiUrl: PUBLIC_API_URL,
    publicSiteUrl: PUBLIC_SITE_URL,
    publicStravaClientId: PUBLIC_STRAVA_CLIENT_ID,
});

export let config = initialConfig;

export async function initializeConfig() {
    if (browser && dev) {
        const apiUrl = await getApiUrl(dev, initialConfig.apiUrl, PUBLIC_API_URL);
        config.apiUrl = apiUrl;
    }
}
