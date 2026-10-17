<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import type maplibregl from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import { activeSession } from '#lib/stores/session-store.js';

    const ATTRIBUTION_CLASS = 'strava-api-attribution';
    const STRAVA_URL = 'https://www.strava.com';
    const GARMIN_URL = 'https://www.garmin.com';
    const ORANGE_LOGO_SRC = '/strava/api_logo_pwrdBy_strava_horiz_orange.svg';
    const WHITE_LOGO_SRC = '/strava/api_logo_pwrdBy_strava_horiz_white.svg';

    let mapInstance: maplibregl.Map | null = null;
    let hasSession = false;
    let unsubscribeMap: (() => void) | null = null;
    let unsubscribeSession: (() => void) | null = null;
    let themeObserver: MutationObserver | null = null;
    let containerObserver: MutationObserver | null = null;

    function getLogoSrc() {
        return document.documentElement.classList.contains('dark')
            ? WHITE_LOGO_SRC
            : ORANGE_LOGO_SRC;
    }

    function getAttributionInner(targetMap: maplibregl.Map | null = mapInstance) {
        if (!targetMap) return null;
        return targetMap
            .getContainer()
            .querySelector('.maplibregl-ctrl-attrib-inner') as HTMLElement | null;
    }

    function removeAttribution(targetMap: maplibregl.Map | null = mapInstance) {
        const attribInner = getAttributionInner(targetMap);
        const element = attribInner?.querySelector(`.${ATTRIBUTION_CLASS}`);
        element?.remove();
    }

    function ensureAttribution() {
        if (!hasSession) {
            removeAttribution();
            return;
        }

        const attribInner = getAttributionInner();
        if (!attribInner) {
            return;
        }

        const existingLogo = attribInner.querySelector(
            `.${ATTRIBUTION_CLASS} .strava-api-attribution-logo`
        ) as HTMLImageElement | null;
        if (existingLogo) {
            const newSrc = getLogoSrc();
            if (existingLogo.src !== new URL(newSrc, document.baseURI).href) {
                existingLogo.src = newSrc;
            }
            return;
        }

        const wrapper = document.createElement('span');
        wrapper.className = ATTRIBUTION_CLASS;
        wrapper.appendChild(document.createTextNode(' | '));

        const link = document.createElement('a');
        link.href = STRAVA_URL;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'strava-api-attribution-link';
        link.setAttribute('aria-label', 'Powered by Strava');

        const logo = document.createElement('img');
        logo.src = getLogoSrc();
        logo.alt = 'Powered by Strava';
        logo.className = 'strava-api-attribution-logo';

        link.appendChild(logo);
        wrapper.appendChild(link);
        appendGarminAttribution(wrapper);
        attribInner.appendChild(wrapper);
    }

    function appendGarminAttribution(wrapper: Element) {
        const attribution = document.createElement('span');
        attribution.className = 'garmin-api-attribution';
        attribution.appendChild(document.createTextNode(' | '));

        const link = document.createElement('a');
        link.href = GARMIN_URL;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Data provided by Garmin';

        attribution.appendChild(link);
        wrapper.appendChild(attribution);
    }

    function startContainerObserver(targetMap: maplibregl.Map | null) {
        containerObserver?.disconnect();
        containerObserver = null;
        if (!targetMap) return;

        containerObserver = new MutationObserver(() => {
            ensureAttribution();
        });
        containerObserver.observe(targetMap.getContainer(), {
            childList: true,
            subtree: true,
        });
    }

    function attachMap(nextMap: maplibregl.Map | null) {
        if (mapInstance === nextMap) {
            return;
        }

        if (mapInstance) {
            mapInstance.off('styledata', ensureAttribution);
            removeAttribution(mapInstance);
        }

        mapInstance = nextMap;
        startContainerObserver(mapInstance);

        if (mapInstance) {
            mapInstance.on('styledata', ensureAttribution);
            ensureAttribution();
        }
    }

    onMount(() => {
        unsubscribeMap = map.subscribe((nextMap) => {
            attachMap(nextMap);
        });
        unsubscribeSession = activeSession.subscribe((active) => {
            hasSession = active;
            ensureAttribution();
        });
        themeObserver = new MutationObserver(() => {
            ensureAttribution();
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
        });
    });

    onDestroy(() => {
        unsubscribeMap?.();
        unsubscribeSession?.();
        themeObserver?.disconnect();
        containerObserver?.disconnect();
        if (mapInstance) {
            mapInstance.off('styledata', ensureAttribution);
        }
        removeAttribution();
        mapInstance = null;
    });
</script>
