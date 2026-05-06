<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { Button } from '$lib/components/ui/button';
    import { i18n } from '$lib/i18n.svelte';
    import { page } from '$app/state';
    import { map } from '$lib/components/map/map';
    import { PUBLIC_MAPTILER_KEY } from '$env/static/public';
    import DebugOverlay from '$lib/components/map/DebugOverlay.svelte';

    let {
        maptilerKey = PUBLIC_MAPTILER_KEY,
        geolocate = true,
        geocoder = true,
        hash = true,
        globeIntro = true,
        class: className = '',
    }: {
        maptilerKey?: string;
        geolocate?: boolean;
        geocoder?: boolean;
        hash?: boolean;
        /** Slow globe rotation until the user zooms or taps the map */
        globeIntro?: boolean;
        class?: string;
    } = $props();

    let webgl2Supported = $state(true);
    let embeddedApp = $state(false);

    onMount(() => {
        let gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) {
            webgl2Supported = false;
            return;
        }
        if (window.top !== window.self && !page.route.id?.includes('embed')) {
            embeddedApp = true;
            return;
        }

        let language = page.params.language;
        if (language === 'zh') {
            language = 'zh-Hans';
        } else if (language?.includes('-')) {
            language = language.split('-')[0];
        } else if (language === '' || language === undefined) {
            language = 'en';
        }

        map.init(maptilerKey, language, hash, geocoder, geolocate, globeIntro);
    });

    onDestroy(() => {
        map.destroy();
    });
</script>

<div class={className}>
    <div id="map" class="h-full {webgl2Supported && !embeddedApp ? '' : 'hidden'}"></div>
    <DebugOverlay />
    <div
        class="flex flex-col items-center justify-center gap-3 h-full {webgl2Supported &&
        !embeddedApp
            ? 'hidden'
            : ''} {embeddedApp ? 'z-30' : ''}"
    >
        {#if !webgl2Supported}
            <p>{i18n._('webgl2_required')}</p>
            <Button href="https://get.webgl.org/webgl2/" target="_blank">
                {i18n._('enable_webgl2')}
            </Button>
        {/if}
    </div>
</div>

<style lang="postcss">
    @reference "../../../app.css";

    div {
        position: relative;
        overflow: hidden;
        background-color: #000;
    }

    div::before {
        content: '';
        position: absolute;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        background-repeat: no-repeat;
        background-image:
            radial-gradient(
                circle at 12% 18%,
                rgba(255, 255, 255, 1) 0.6px,
                rgba(255, 255, 255, 0) 4px
            ),
            radial-gradient(
                circle at 30% 8%,
                rgba(255, 255, 255, 0.9) 0.5px,
                rgba(255, 255, 255, 0) 3px
            ),
            radial-gradient(
                circle at 68% 15%,
                rgba(255, 255, 255, 0.95) 0.7px,
                rgba(255, 255, 255, 0) 4.2px
            ),
            radial-gradient(
                circle at 55% 72%,
                rgba(255, 255, 255, 0.85) 0.6px,
                rgba(255, 255, 255, 0) 3.5px
            ),
            radial-gradient(
                circle at 20% 65%,
                rgba(255, 255, 255, 0.8) 0.5px,
                rgba(255, 255, 255, 0) 3px
            ),
            radial-gradient(
                circle at 80% 30%,
                rgba(255, 255, 255, 0.75) 0.4px,
                rgba(255, 255, 255, 0) 2.5px
            ),
            radial-gradient(
                circle at 75% 85%,
                rgba(255, 255, 255, 0.85) 0.55px,
                rgba(255, 255, 255, 0) 3px
            ),
            radial-gradient(
                circle at 42% 45%,
                rgba(255, 255, 255, 0.98) 1px,
                rgba(255, 255, 255, 0) 10px
            ),
            radial-gradient(
                circle at 62% 25%,
                rgba(255, 255, 255, 0.9) 0.9px,
                rgba(255, 255, 255, 0) 8px
            ),
            radial-gradient(
                circle at 85% 60%,
                rgba(255, 255, 255, 0.85) 0.8px,
                rgba(255, 255, 255, 0) 9px
            );
        opacity: 0.95;
    }

    div::after {
        content: '';
        position: absolute;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        background-repeat: no-repeat;
        background-image:
            radial-gradient(circle at 5% 8%, rgba(255, 255, 255, 0.8) 0.7px, transparent 2.5px),
            radial-gradient(circle at 18% 28%, rgba(255, 255, 255, 0.7) 0.5px, transparent 2px),
            radial-gradient(circle at 35% 60%, rgba(255, 255, 255, 0.6) 0.6px, transparent 2.2px),
            radial-gradient(circle at 52% 18%, rgba(255, 255, 255, 0.7) 0.5px, transparent 2px),
            radial-gradient(circle at 64% 40%, rgba(255, 255, 255, 0.5) 0.4px, transparent 1.8px),
            radial-gradient(circle at 78% 72%, rgba(255, 255, 255, 0.55) 0.5px, transparent 1.9px),
            radial-gradient(circle at 88% 22%, rgba(255, 255, 255, 0.7) 0.65px, transparent 2.4px),
            radial-gradient(circle at 23% 82%, rgba(255, 255, 255, 0.4) 0.35px, transparent 1.2px),
            radial-gradient(circle at 44% 35%, rgba(255, 255, 255, 0.55) 0.45px, transparent 1.6px),
            radial-gradient(circle at 67% 55%, rgba(255, 255, 255, 0.6) 0.5px, transparent 1.8px),
            radial-gradient(
                circle at 14% 55%,
                rgba(255, 255, 255, 0.8) 1px,
                rgba(255, 255, 255, 0) 6px
            ),
            radial-gradient(
                circle at 56% 82%,
                rgba(255, 255, 255, 0.7) 0.9px,
                rgba(255, 255, 255, 0) 7px
            );
        opacity: 0.35;
    }

    div :global(#map) {
        @apply h-full;
        background-color: transparent;
        position: relative;
        z-index: 1;
    }

    div :global(.maplibregl-map) {
        @apply font-sans;
    }

    div :global(.maplibregl-ctrl-top-right > .maplibregl-ctrl) {
        @apply shadow-md;
        @apply bg-background;
        @apply text-foreground;
    }

    div :global(.maplibregl-ctrl-icon) {
        @apply dark:brightness-[4.7];
    }

    div :global(.maplibregl-ctrl-geocoder) {
        @apply flex;
        @apply flex-row;
        @apply w-fit;
        @apply min-w-fit;
        @apply items-center;
        @apply shadow-md;
    }

    div :global(.suggestions) {
        @apply shadow-md;
        @apply bg-background;
        @apply text-foreground;
    }

    div :global(.maplibregl-ctrl-geocoder .suggestions > li > a) {
        @apply text-foreground;
        @apply hover:text-accent-foreground;
        @apply hover:bg-accent;
    }

    div :global(.maplibregl-ctrl-geocoder .suggestions > .active > a) {
        @apply bg-background;
    }

    div :global(.maplibregl-ctrl-geocoder--button) {
        @apply bg-transparent;
        @apply hover:bg-transparent;
    }

    div :global(.maplibregl-ctrl-geocoder--icon) {
        @apply fill-foreground;
        @apply hover:fill-accent-foreground;
    }

    div :global(.maplibregl-ctrl-geocoder--icon-search) {
        @apply relative;
        @apply top-0;
        @apply left-0;
        @apply w-[29px];
    }

    div :global(.maplibregl-ctrl-geocoder--icon-loading) {
        @apply -mt-1;
        @apply mb-0;
    }

    div :global(.maplibregl-ctrl-geocoder--icon-close) {
        @apply my-0;
    }

    div :global(.maplibregl-ctrl-geocoder--input) {
        @apply relative;
        @apply h-8;
        @apply w-64;
        @apply py-0;
        @apply pl-2;
        @apply focus:outline-none;
        @apply transition-[width];
        @apply duration-200;
        @apply text-foreground;
    }

    div :global(.maplibregl-ctrl-geocoder--collapsed .maplibregl-ctrl-geocoder--input) {
        @apply w-0;
        @apply p-0;
    }

    div :global(.maplibregl-ctrl-top-right) {
        @apply z-40;
        @apply flex;
        right: var(--right-panel-width, 0px);
        @apply flex-col;
        @apply items-end;
        @apply h-full;
        @apply overflow-hidden;
    }

    div :global(.maplibregl-ctrl-bottom-right) {
        right: var(--right-panel-width, 0px);
        bottom: var(--bottom-panel-height, 0px);
    }

    div :global(.maplibregl-ctrl-bottom-left),
    div :global(.maplibregl-ctrl-bottom-right) {
        max-width: calc(100vw - 1rem);
        overflow-x: auto;
        overflow-y: hidden;
        white-space: nowrap;
        display: flex;
        flex-direction: row;
        align-items: center;
        gap: 0.25rem;
        -webkit-overflow-scrolling: touch;
    }

    div :global(.maplibregl-ctrl-bottom-left > .maplibregl-ctrl),
    div :global(.maplibregl-ctrl-bottom-right > .maplibregl-ctrl) {
        flex-shrink: 0;
    }

    div :global(.maplibregl-ctrl-bottom-left) {
        bottom: var(--bottom-panel-height, 0px);
    }

    .horizontal :global(.maplibregl-ctrl-bottom-left) {
        @apply bottom-[42px];
    }

    .horizontal :global(.maplibregl-ctrl-bottom-right) {
        @apply bottom-[42px];
    }

    div :global(.maplibregl-ctrl-attrib) {
        @apply dark:bg-transparent;
    }

    div :global(.maplibregl-compact-show.maplibregl-ctrl-attrib) {
        @apply dark:bg-background;
    }

    div :global(.maplibregl-ctrl-attrib-button) {
        @apply dark:bg-foreground;
    }

    div :global(.maplibregl-compact-show .maplibregl-ctrl-attrib-button) {
        @apply dark:bg-foreground;
    }

    div :global(.maplibregl-ctrl-attrib a) {
        @apply text-foreground;
    }

    div :global(.maplibregl-popup) {
        @apply z-50;
    }

    div :global(.maplibregl-popup-content) {
        @apply p-0;
        @apply bg-transparent;
        @apply shadow-none;
        background-color: rgba(15, 23, 42, 0.8);
        backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 0.75rem;
        color: inherit;
    }

    div :global(.maplibregl-popup-anchor-top),
    div :global(.maplibregl-popup-anchor-top-left),
    div :global(.maplibregl-popup-anchor-top-right) {
        flex-direction: column-reverse;
        align-items: center;
    }

    div :global(.maplibregl-popup-anchor-bottom),
    div :global(.maplibregl-popup-anchor-bottom-left),
    div :global(.maplibregl-popup-anchor-bottom-right) {
        align-items: center;
    }

    div :global(.maplibregl-popup-tip) {
        @apply drop-shadow-md;
        border-color: transparent;
        align-self: center !important;
        margin: 0;
        padding: 0;
    }

    div :global(.maplibregl-popup-anchor-top .maplibregl-popup-tip),
    div :global(.maplibregl-popup-anchor-top-left .maplibregl-popup-tip),
    div :global(.maplibregl-popup-anchor-top-right .maplibregl-popup-tip) {
        border-bottom-color: rgba(15, 23, 42, 0.8);
        border-top-color: transparent;
        align-self: center !important;
    }

    div :global(.maplibregl-popup-anchor-bottom .maplibregl-popup-tip),
    div :global(.maplibregl-popup-anchor-bottom-left .maplibregl-popup-tip),
    div :global(.maplibregl-popup-anchor-bottom-right .maplibregl-popup-tip) {
        border-top-color: rgba(15, 23, 42, 0.8);
        border-bottom-color: transparent;
        align-self: center !important;
    }

    div :global(.maplibregl-popup-anchor-left .maplibregl-popup-tip),
    div :global(.maplibregl-popup-anchor-right .maplibregl-popup-tip) {
        align-self: center !important;
    }

    :global(.maplibregl-popup-content > .popup-center-content) {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
    }

    :global(.maplibregl-popup-content > .popup-center-content > *) {
        width: 100%;
    }

    div :global(.maplibregl-popup-anchor-left .maplibregl-popup-tip) {
        @apply border-r-background;
    }

    div :global(.maplibregl-popup-anchor-right .maplibregl-popup-tip) {
        @apply border-l-background;
    }
</style>
