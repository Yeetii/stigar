import { browser, dev } from '$app/environment';
import { PUBLIC_API_URL, PUBLIC_SITE_URL, PUBLIC_STRAVA_CLIENT_ID } from '$env/static/public';
import { resolveRuntimeConfig } from './runtime-config';

export const config = resolveRuntimeConfig({
    browser,
    dev,
    origin: browser ? window.location.origin : undefined,
    publicApiUrl: PUBLIC_API_URL,
    publicSiteUrl: PUBLIC_SITE_URL,
    publicStravaClientId: PUBLIC_STRAVA_CLIENT_ID,
});
