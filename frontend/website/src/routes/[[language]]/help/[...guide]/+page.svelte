<script lang="ts">
    import { page } from '$app/state';
    import { getNextGuide, getPreviousGuide } from '$lib/components/docs/docs';
    import DocsContainer from '$lib/components/docs/DocsContainer.svelte';
    import { Button } from '$lib/components/ui/button';
    import { getURLForLanguage } from '$lib/utils';
    import { ChevronLeft, ChevronRight, PenLine, CornerDownRight } from '@lucide/svelte';
    import { i18n } from '$lib/i18n.svelte';

    let { data }: { data: { guideModule: any; guideTitles: Record<string, string> } } = $props();
    let currentGuide = $derived(page.params.guide ?? '');

    let previousGuide = $derived(getPreviousGuide(currentGuide));
    let nextGuide = $derived(getNextGuide(currentGuide));
</script>

<div class="markdown flex flex-col gap-3">
    <DocsContainer module={data.guideModule.default} />
</div>

<div class="flex flex-row flex-wrap gap-3 pt-6">
    {#if previousGuide}
        <Button
            variant="outline"
            class="mr-auto"
            href={getURLForLanguage(i18n.lang, `/help/${previousGuide}`)}
        >
            <ChevronLeft size="14" class="mt-0.5" />
            {data.guideTitles[previousGuide]}
        </Button>
    {/if}
    {#if nextGuide}
        <Button
            variant="outline"
            class="ml-auto"
            href={getURLForLanguage(i18n.lang, `/help/${nextGuide}`)}
        >
            {data.guideTitles[nextGuide]}
            <ChevronRight size="14" class="mt-0.5" />
        </Button>
    {/if}
</div>

<div class="flex flex-row flex-wrap justify-between items-start mt-10 gap-3">
    <div class="flex flex-col items-start">
        <p class="text-sm text-muted-foreground">{i18n._('docs.answer_not_found')}</p>
        <Button
            variant="link"
            href={getURLForLanguage(i18n.lang, '/app')}
            class="p-0 h-6 text-link"
        >
            <CornerDownRight size="16" />
            Open Adventure Hunters
        </Button>
    </div>
    <Button
        variant="link"
        href={getURLForLanguage(i18n.lang, '/help')}
        class="p-0 h-6 ml-auto text-link"
    >
        <PenLine size="16" />
        Browse all guides
    </Button>
</div>
