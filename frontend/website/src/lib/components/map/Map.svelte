<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { Button } from '#lib/components/ui/button/index.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import { page } from '$app/state';
    import { map } from '#lib/components/map/map.js';
    import DebugOverlay from '#lib/components/map/DebugOverlay.svelte';
    import { adminKey } from '#lib/stores/admin-key-store.js';

    let {
        geolocate = true,
        geocoder = true,
        hash = true,
        globeIntro = true,
        class: className = '',
    }: {
        geolocate?: boolean;
        geocoder?: boolean;
        hash?: boolean;
        /** Slow globe rotation until the user zooms or taps the map */
        globeIntro?: boolean;
        class?: string;
    } = $props();

    let webgl2Supported = $state(true);
    let embeddedApp = $state(false);
    const showDebugOverlay = $derived(import.meta.env.DEV || !!$adminKey);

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

        map.init(language, hash, geocoder, geolocate, globeIntro);
    });

    onDestroy(() => {
        map.destroy();
    });
</script>

<div class={className}>
    <div id="map" class="h-full {webgl2Supported && !embeddedApp ? '' : 'hidden'}"></div>
    {#if showDebugOverlay}
        <DebugOverlay />
    {/if}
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

    div :global(.maplibregl-ctrl-search) {
        @apply flex;
        @apply items-center;
        @apply justify-center;
        @apply w-[29px];
        @apply h-[29px];
        @apply bg-transparent;
        @apply hover:bg-accent/10;
        @apply cursor-pointer;
        @apply border-none;
        @apply outline-none;
    }

    div :global(.maplibregl-ctrl-search svg) {
        @apply stroke-foreground;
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
        bottom: calc(var(--bottom-panel-height, 0px) + var(--map-controls-lift, 0px));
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

    div :global(.maplibregl-ctrl-bottom-left > .maplibregl-ctrl-scale) {
        order: 0;
    }

    div :global(.maplibregl-ctrl-bottom-left > .stigar-visited-scale) {
        order: 1;
    }

    div :global(.maplibregl-ctrl-bottom-left) {
        bottom: calc(var(--bottom-panel-height, 0px) + var(--map-controls-lift, 0px));
    }

    .horizontal :global(.maplibregl-ctrl-bottom-left) {
        bottom: calc(var(--mobile-controls-bottom, 42px) + var(--map-controls-lift, 0px));
    }

    .horizontal :global(.maplibregl-ctrl-bottom-right) {
        bottom: calc(var(--mobile-controls-bottom, 42px) + var(--map-controls-lift, 0px));
    }

    div :global(.stigar-visited-scale) {
        @apply bg-background;
        @apply text-foreground;
        @apply border border-border/70;
        @apply shadow-sm;
        min-width: 100px;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 3px 7px;
    }

    div :global(.stigar-visited-scale__bar) {
        height: 6px;
        border-radius: 2px;
        border: 1px solid rgba(15, 23, 42, 0.35);
    }

    div :global(.stigar-visited-scale__labels) {
        display: flex;
        justify-content: space-between;
        margin-top: 2px;
        font-size: 10px;
        line-height: 1;
    }

    div :global(.maplibregl-ctrl-attrib) {
        @apply dark:bg-transparent;
        max-width: min(720px, calc(100vw - var(--right-panel-width, 0px) - 1rem));
        border-radius: 0.75rem;
        overflow: hidden;
        box-sizing: border-box;
    }

    div :global(.maplibregl-ctrl-attrib-inner) {
        display: block;
        overflow-x: auto;
        padding-inline: 0.5rem;
        white-space: nowrap;
        scrollbar-width: none;
        -webkit-overflow-scrolling: touch;
    }

    div :global(.maplibregl-ctrl-attrib-inner::-webkit-scrollbar) {
        display: none;
    }

    div :global(.maplibregl-compact-show.maplibregl-ctrl-attrib) {
        @apply dark:bg-background;
        border-radius: 0.75rem;
        box-sizing: border-box;
        overflow: hidden;
        clip-path: inset(0 round 0.75rem);
    }

    div :global(.maplibregl-compact.maplibregl-ctrl-attrib:not(.maplibregl-compact-show)) {
        width: auto;
        max-width: none;
        border-radius: 50%;
        overflow: visible;
        background: transparent;
    }

    div :global(.maplibregl-ctrl-attrib-button) {
        @apply dark:bg-foreground;
    }

    div :global(.maplibregl-ctrl-bottom-left .maplibregl-ctrl-attrib-button),
    div :global(.maplibregl-ctrl-bottom-right .maplibregl-ctrl-attrib-button) {
        top: auto;
        bottom: 0;
    }

    div :global(.maplibregl-compact-show .maplibregl-ctrl-attrib-button) {
        @apply dark:bg-foreground;
    }

    div :global(.maplibregl-ctrl-attrib a) {
        @apply text-foreground;
    }

    @media (max-width: 639px) {
        div :global(.maplibregl-ctrl-bottom-left) {
            max-width: calc(35vw - 0.5rem);
        }

        div :global(.maplibregl-ctrl-bottom-right) {
            max-width: calc(65vw - var(--right-panel-width, 0px) - 0.5rem);
        }

        div :global(.maplibregl-ctrl-bottom-left) {
            left: 0.5rem;
        }

        div :global(.maplibregl-ctrl-bottom-right) {
            right: calc(var(--right-panel-width, 0px) + 0.5rem);
            justify-content: flex-end;
        }

        div :global(.maplibregl-compact-show.maplibregl-ctrl-attrib) {
            width: calc(65vw - var(--right-panel-width, 0px) - 0.5rem);
            min-width: 0;
            max-width: 100%;
        }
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
        color: rgb(248, 250, 252);
    }

    @media (pointer: coarse) {
        div :global(.maplibregl-popup-content) {
            backdrop-filter: none;
        }
    }

    div :global(.maplibregl-popup-close-button) {
        color: rgba(248, 250, 252, 0.92);
        font-size: 1.1rem;
        line-height: 1;
        padding: 0.45rem 0.55rem;
        border-top-right-radius: 0.75rem;
    }

    div :global(.maplibregl-popup-close-button:hover) {
        background-color: rgba(255, 255, 255, 0.08);
    }

    div :global(.map-popup-plain) {
        min-width: 220px;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        padding: 0.9rem 1rem;
        color: rgb(248, 250, 252);
    }

    div :global(.map-popup-plain__title) {
        font-size: 0.95rem;
        font-weight: 700;
        line-height: 1.2;
        color: rgb(255, 255, 255);
    }

    div :global(.map-popup-plain__rows) {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
    }

    div :global(.map-popup-plain__row) {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        align-items: baseline;
    }

    div :global(.map-popup-plain__label) {
        color: rgba(226, 232, 240, 0.84);
    }

    div :global(.map-popup-plain__value) {
        color: rgb(255, 255, 255);
        font-weight: 700;
        text-align: right;
    }

    div :global(.map-popup-plain__value--mono) {
        font-family:
            ui-monospace,
            SFMono-Regular,
            Menlo,
            Monaco,
            Consolas,
            Liberation Mono,
            Courier New,
            monospace;
        font-size: 0.8rem;
    }

    div :global(.map-popup-bar-list) {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    div :global(.map-popup-bar) {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    div :global(.map-popup-bar__header) {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        align-items: baseline;
    }

    div :global(.map-popup-bar__label) {
        color: rgb(255, 255, 255);
        font-weight: 600;
    }

    div :global(.map-popup-bar__percent) {
        color: rgba(226, 232, 240, 0.92);
        font-size: 0.8rem;
        font-weight: 700;
    }

    div :global(.map-popup-bar__track) {
        position: relative;
        height: 0.65rem;
        overflow: hidden;
        border-radius: 9999px;
        background: rgba(148, 163, 184, 0.22);
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.05);
    }

    div :global(.map-popup-bar__fill) {
        height: 100%;
        min-width: 0;
        border-radius: inherit;
        background: linear-gradient(90deg, rgba(34, 197, 94, 0.82), rgba(74, 222, 128, 0.95));
    }

    div :global(.map-popup-bar__values) {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        align-items: baseline;
        font-size: 0.8rem;
    }

    div :global(.map-popup-bar__visited) {
        color: rgb(255, 255, 255);
        font-weight: 700;
    }

    div :global(.map-popup-bar__total) {
        color: rgba(226, 232, 240, 0.78);
        text-align: right;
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
