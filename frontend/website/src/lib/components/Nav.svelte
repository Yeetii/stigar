<script lang="ts">
    import Logo from '$lib/components/Logo.svelte';
    import { Button } from '$lib/components/ui/button';
    import { BookOpenText, House, Map } from '@lucide/svelte';
    import { i18n } from '$lib/i18n.svelte';
    import { getURLForLanguage } from '$lib/utils';
</script>

<nav
    class="sticky top-0 z-50 flex w-full flex-col items-center border-b bg-background px-5 py-2 sm:px-8"
>
    <div class="flex w-full max-w-5xl flex-row items-center gap-3 sm:gap-6">
        <a
            href={getURLForLanguage(i18n.lang, '/')}
            class="shrink-0 translate-y-px justify-self-start"
        >
            <Logo class="h-8 md:hidden" iconOnly={true} />
            <Logo class="hidden h-7 md:block lg:h-8" />
        </a>
        <Button
            variant="link"
            class="ml-auto px-0 text-sm has-[>svg]:px-0 sm:text-base"
            href={getURLForLanguage(i18n.lang, '/')}
        >
            <House size="18" />
            {i18n._('homepage.home')}
        </Button>
        <Button
            data-sveltekit-reload
            variant="link"
            class="px-0 text-sm has-[>svg]:px-0 sm:text-base"
            href={getURLForLanguage(i18n.lang, '/app')}
        >
            <Map size="18" />
            {i18n._('homepage.app')}
        </Button>
    </div>
</nav>
