<script lang="ts">
    import { Button } from '#lib/components/ui/button/index.js';
    import LanguageSelect from '#lib/components/LanguageSelect.svelte';
    import ModeSwitch from '#lib/components/ModeSwitch.svelte';
    import Logo from '#lib/components/Logo.svelte';
    import { FileText, House, Map, ShieldCheck } from '@lucide/svelte';
    import { i18n } from '#lib/i18n.svelte.js';
    import { getURLForLanguage } from '#lib/utils.js';
    import { asset } from '$app/paths';
    import { mode } from 'mode-watcher';
    import { PRIVACY_PATH, TERMS_PATH } from '#lib/legal.js';
</script>

<footer class="w-full px-12 py-10 border-t flex flex-col items-center">
    <div class="w-full max-w-5xl flex flex-row flex-wrap justify-between gap-x-10 gap-y-6">
        <div class="grow flex flex-col items-start">
            <Logo class="h-8" />
            <span class="mt-1 text-sm text-muted-foreground">MIT © 2026 stigar</span>
            <div class="mt-3 flex flex-row gap-1.5">
                <LanguageSelect />
                <ModeSwitch />
            </div>
        </div>
        <div class="grow max-w-2xl flex flex-row flex-wrap justify-between gap-x-10 gap-y-6">
            <div class="flex flex-col items-start gap-1">
                <span class="font-semibold">{i18n._('homepage.website')}</span>
                <Button
                    variant="link"
                    class="h-6 px-0 has-[>svg]:px-0 text-muted-foreground"
                    href={getURLForLanguage(i18n.lang, '/')}
                >
                    <House size="16" />
                    {i18n._('homepage.home')}
                </Button>
                <Button
                    data-sveltekit-preload-code
                    variant="link"
                    class="h-6 px-0 has-[>svg]:px-0 text-muted-foreground"
                    href={getURLForLanguage(i18n.lang, '/app')}
                >
                    <Map size="16" />
                    {i18n._('homepage.app')}
                </Button>
                <Button
                    variant="link"
                    class="h-6 px-0 has-[>svg]:px-0 text-muted-foreground"
                    href={getURLForLanguage(i18n.lang, PRIVACY_PATH)}
                >
                    <ShieldCheck size="16" />
                    Privacy
                </Button>
                <Button
                    variant="link"
                    class="h-6 px-0 has-[>svg]:px-0 text-muted-foreground"
                    href={getURLForLanguage(i18n.lang, TERMS_PATH)}
                >
                    <FileText size="16" />
                    Terms
                </Button>
            </div>
            <div class="flex flex-col items-start gap-1">
                <span class="font-semibold">Source</span>
                <Button
                    variant="link"
                    class="h-6 px-0 has-[>svg]:px-0 text-muted-foreground"
                    href="https://github.com/Yeetii/stigar/tree/main/frontend"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <Logo company="github" class="h-4 w-4 fill-muted-foreground" />
                    Frontend
                </Button>
                <Button
                    variant="link"
                    class="h-6 px-0 has-[>svg]:px-0 text-muted-foreground"
                    href="https://github.com/Yeetii/stigar/tree/main/backend"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <Logo company="github" class="h-4 w-4 fill-muted-foreground" />
                    Backend
                </Button>
                <Button
                    variant="link"
                    class="h-6 px-0 has-[>svg]:px-0 text-muted-foreground"
                    href="https://gpx.studio"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <img
                        src={asset(`gpx-studio-logo${mode.current === 'dark' ? '-dark' : ''}.svg`)}
                        alt="gpx.studio logo"
                        class="h-4 w-auto"
                    />
                    (MIT)
                </Button>
            </div>
        </div>
    </div>
</footer>
