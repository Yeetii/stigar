<script lang="ts">
    import '../app.css';
    import { ModeWatcher } from 'mode-watcher';
    import { i18n } from '#lib/i18n.svelte.js';
    import { page } from '$app/state';
    import Nav from '#lib/components/Nav.svelte';
    import Footer from '#lib/components/Footer.svelte';
    import { onDestroy, onMount, type Snippet } from 'svelte';
    import { convertOldEmbeddingOptions } from '#lib/components/embedding/embedding.js';
    import { resolve } from '$app/paths';
    import { languages } from '#lib/languages.js';
    import { browser } from '$app/environment';
    import { goto } from '$app/navigation';
    import { getURLForLanguage } from '#lib/utils.js';
    import { initializeConfig } from '#lib/config.js';
    import { refreshActiveSession } from '#lib/stores/session-store.js';
    import { db } from '#lib/db.js';
    import { cosmosSyncManager } from '#lib/logic/cosmos-sync.js';
    import { registerOfflineBasemapServiceWorker } from '#lib/logic/offline-basemaps.js';

    let { children }: { children: Snippet } = $props();

    const appRoutes = ['/[[language]]/app', '/[[language]]/embed'];

    onMount(async () => {
        registerOfflineBasemapServiceWorker();
        await initializeConfig();
        cosmosSyncManager.start(db);

        await refreshActiveSession();

        if (page.url.searchParams.has('embed')) {
            // convert old embedding options to new format and redirect to new embed page
            let folders = page.url.pathname.split('/');

            let locale =
                folders.indexOf('l') >= 0 ? (folders[folders.indexOf('l') + 1] ?? 'en') : 'en';

            window.location.href = `${getURLForLanguage(locale, '/embed')}?options=${encodeURIComponent(JSON.stringify(convertOldEmbeddingOptions(page.url.searchParams)))}`;
        }
    });

    onDestroy(() => {
        cosmosSyncManager.stop();
    });

    $effect(() => {
        if (page.route.id?.includes('[[language]]')) {
            if (page.params.language) {
                let lang = page.params.language.replace('/', '');
                if (i18n.lang !== lang) {
                    if (languages.hasOwnProperty(lang)) {
                        i18n.lang = lang;
                    } else if (browser) {
                        goto(resolve(`404`));
                    }
                }
            } else if (i18n.lang !== 'en') {
                i18n.lang = 'en';
            }
        } else if (i18n.lang === '') {
            i18n.lang = 'en';
        }
    });

    const staticRouteTitles: Record<string, string> = {
        privacy: 'privacy policy',
        terms: 'terms of service',
        admin: 'admin',
        404: 'page not found',
    };

    $effect(() => {
        if (i18n.isLoading) return;
        const segment = page.route.id?.replace('/[[language]]', '').split('/')[1] ?? 'home';
        const translated = i18n._(`metadata.${segment}_title`);
        const label = translated.startsWith('metadata.')
            ? (staticRouteTitles[segment] ?? 'stigar')
            : translated;
        document.title = `stigar — ${label}`;
    });

    let showNavAndFooter = $derived(page.route.id === null || !appRoutes.includes(page.route.id));
</script>

<ModeWatcher />

<div class="flex flex-col min-h-dvh">
    {#if !i18n.isLoadingInitial}
        {#if showNavAndFooter}
            <Nav />
        {/if}
        <main class="grow flex flex-col">
            {@render children()}
        </main>
        {#if showNavAndFooter}
            <Footer />
        {/if}
    {/if}
</div>
