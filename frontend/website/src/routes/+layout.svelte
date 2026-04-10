<script lang="ts">
    import '../app.css';
    import { ModeWatcher } from 'mode-watcher';
    import { i18n } from '$lib/i18n.svelte';
    import { page } from '$app/state';
    import Nav from '$lib/components/Nav.svelte';
    import Footer from '$lib/components/Footer.svelte';
    import { onDestroy, onMount, type Snippet } from 'svelte';
    import { convertOldEmbeddingOptions } from '$lib/components/embedding/embedding';
    import { base } from '$app/paths';
    import { languages } from '$lib/languages';
    import { browser } from '$app/environment';
    import { goto } from '$app/navigation';
    import { getURLForLanguage } from '$lib/utils';
    import { config, initializeConfig } from '$lib/config';
    import { activeSession, refreshActiveSession } from '$lib/stores/session-store';
    import { db } from '$lib/db';
    import { cosmosSyncManager } from '$lib/logic/cosmos-sync';

    let { children }: { children: Snippet } = $props();

    const appRoutes = ['/[[language]]/app', '/[[language]]/embed'];

    onMount(async () => {
        await initializeConfig();
        cosmosSyncManager.start(db);
        const code = page.url.searchParams.get('code');
        if (code) {
            try {
                const response = await fetch(`${config.apiUrl}${code}/login`, {
                    method: 'POST',
                    credentials: 'include',
                });

                if (response.ok) {
                    activeSession.set(true);
                    let lang = page.params.language?.replace('/', '') || 'en';
                    if (!languages.hasOwnProperty(lang)) {
                        lang = 'en';
                    }
                    goto(getURLForLanguage(lang, '/app'), {
                        replaceState: true,
                        invalidateAll: true,
                    });
                    return;
                }
            } catch {
                activeSession.set(false);
            }
        }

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
                        goto(`${base}/404`);
                    }
                }
            } else if (i18n.lang !== 'en') {
                i18n.lang = 'en';
            }
        } else if (i18n.lang === '') {
            i18n.lang = 'en';
        }
    });

    $effect(() => {
        if (i18n.isLoading) return;
        let title = `Trailscope — ${i18n._(`metadata.${page.route.id?.replace('/[[language]]', '').split('/')[1] ?? 'home'}_title`)}`;
        document.title = title;
    });

    let showNavAndFooter = $derived(page.route.id === null || !appRoutes.includes(page.route.id));
</script>

<ModeWatcher />

<div class="flex flex-col min-h-screen">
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
