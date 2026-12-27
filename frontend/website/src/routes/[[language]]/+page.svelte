<script lang="ts">
    import {
        Bike,
        FolderTree,
        HatGlasses,
        Map,
        MountainSnow,
        Route,
        Scale,
        Trees,
        Trophy,
        Waypoints,
    } from '@lucide/svelte';
    import { i18n } from '#lib/i18n.svelte.js';
    import { getURLForLanguage } from '#lib/utils.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { PRIVACY_PATH } from '#lib/legal.js';
</script>

<div class="w-full px-12 flex flex-col items-center">
    <div class="w-full max-w-5xl flex flex-col items-center">
        <div class="w-full mt-12 flex flex-col xs:items-center gap-12">
            <div class="flex flex-col xs:items-center gap-6 max-w-3xl">
                <h1 class="text-4xl xs:text-5xl sm:text-6xl xs:text-center font-black">
                    {i18n._('metadata.home_title')}
                </h1>
                <div class="text-lg sm:text-xl text-muted-foreground xs:text-center">
                    {i18n._('metadata.description')}
                </div>
                <div class="w-full flex flex-row xs:justify-center gap-3">
                    <Button
                        data-sveltekit-preload-code
                        href={getURLForLanguage(i18n.lang, '/app')}
                        class="min-w-fit"
                    >
                        <Map size="18" />
                        {i18n._('homepage.app')}
                    </Button>
                </div>
            </div>
            <a
                data-sveltekit-preload-code
                href={getURLForLanguage(i18n.lang, '/app')}
                aria-label="Link to the web app."
            >
                <enhanced:img
                    src="/src/lib/assets/img/docs/getting-started/interface.webp"
                    alt="The stigar interface."
                    class="rounded-xl shadow-2xl"
                /></a
            >
        </div>

        <h2>
            {i18n._('homepage.features')}
        </h2>
        <div class="grid w-full gap-6 md:grid-cols-2">
            <div class="md:col-span-2 flex flex-col gap-6 rounded-xl border p-6">
                <div class="flex items-start gap-4">
                    <Route size={24} class="mt-1 shrink-0 text-primary" />
                    <div>
                        <h3>{i18n._('homepage.gpx_editing')}</h3>
                        <p>{i18n._('homepage.gpx_editing_description')}</p>
                    </div>
                </div>
                <div class="grid gap-4 sm:grid-cols-2">
                    <enhanced:img
                        src="/src/lib/assets/img/docs/tools/routing.png"
                        alt="Route planning interface."
                        class="h-48 w-full rounded-lg border object-cover object-top shadow-md"
                    />
                    <enhanced:img
                        src="/src/lib/assets/img/docs/tools/split.png"
                        alt="Splitting a GPX track."
                        class="h-48 w-full rounded-lg border object-cover object-top shadow-md"
                    />
                </div>
            </div>

            <div class="flex flex-col gap-4 rounded-xl border p-6">
                <div class="flex items-start gap-4">
                    <FolderTree size={24} class="mt-1 shrink-0 text-primary" />
                    <div>
                        <h3>{i18n._('homepage.route_library')}</h3>
                        <p>{i18n._('homepage.route_library_description')}</p>
                    </div>
                </div>
                <enhanced:img
                    src="/src/lib/assets/img/docs/getting-started/interface.webp"
                    alt="Route library with folders and multiple routes on the map."
                    class="mt-auto h-48 w-full rounded-lg border object-cover object-top shadow-md"
                />
            </div>

            <div class="flex flex-col gap-4 rounded-xl border p-6">
                <div class="flex items-start gap-4">
                    <MountainSnow size={24} class="mt-1 shrink-0 text-primary" />
                    <div>
                        <h3>{i18n._('homepage.geo_metrics')}</h3>
                        <p>{i18n._('homepage.geo_metrics_description')}</p>
                    </div>
                </div>
                <div class="mt-auto flex flex-wrap gap-2 text-xs text-muted-foreground">
                    <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1">
                        <MountainSnow size={14} />
                        {i18n._('homepage.metric_peaks')}
                    </span>
                    <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1">
                        <Trees size={14} />
                        {i18n._('homepage.metric_parks')}
                    </span>
                    <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1">
                        <Waypoints size={14} />
                        {i18n._('homepage.metric_paths')}
                    </span>
                </div>
            </div>

            <div class="flex flex-col gap-4 rounded-xl border p-6">
                <div class="flex items-start gap-4">
                    <Trophy size={24} class="mt-1 shrink-0 text-primary" />
                    <div>
                        <h3>{i18n._('homepage.race_library')}</h3>
                        <p>{i18n._('homepage.race_library_description')}</p>
                    </div>
                </div>
                <p class="mt-auto text-4xl font-black tracking-tight">30,000+</p>
            </div>

            <div class="flex flex-col gap-4 rounded-xl border p-6">
                <div class="flex items-start gap-4">
                    <Bike size={24} class="mt-1 shrink-0 text-primary" />
                    <div>
                        <h3>{i18n._('homepage.trail_overlay')}</h3>
                        <p>{i18n._('homepage.trail_overlay_description')}</p>
                    </div>
                </div>
                <enhanced:img
                    src="/src/lib/assets/img/home/waymarked.png"
                    alt="Trail overlay highlighting paths for running and gravel cycling."
                    class="mt-auto h-48 w-full rounded-lg border object-cover shadow-md"
                />
            </div>
        </div>

        <h2>
            {i18n._('homepage.philosophy')}
        </h2>
        <div class="w-full grid md:grid-cols-2 gap-12 border-t pt-6">
            <div class="w-full">
                <h3>
                    <Scale size="20" class="inline-block align-baseline" />
                    {i18n._('homepage.foss')}
                </h3>
                <p>
                    {i18n._('homepage.foss_description')}
                </p>
            </div>
            <div>
                <h3>
                    <HatGlasses size="20" class="inline-block align-baseline" />
                    {i18n._('homepage.privacy')}
                </h3>
                <p>
                    Your GPX files are stored in your browser. If you sign in, your routes and
                    settings are also synced to our servers so they are available on other devices,
                    and Strava activities are read to show the peaks, paths, and areas you have
                    visited. See the
                    <a
                        href={getURLForLanguage(i18n.lang, PRIVACY_PATH)}
                        class="underline underline-offset-2 hover:text-foreground"
                    >
                        privacy policy
                    </a>
                    for details.
                </p>
            </div>
        </div>
    </div>
</div>

<style lang="postcss">
    @reference "../../app.css";

    div :global(h2) {
        @apply text-center text-4xl font-extrabold mt-24 mb-6;
    }

    div :global(h3) {
        @apply text-2xl pt-0 font-semibold mb-3;
    }

    div :global(p) {
        @apply text-muted-foreground;
    }
</style>
