<script lang="ts">
    import { page } from '$app/state';
    import { onMount } from 'svelte';
    import Embedding from '#lib/components/embedding/Embedding.svelte';
    import {
        getMergedEmbeddingOptions,
        type EmbeddingOptions,
    } from '#lib/components/embedding/embedding.js';

    let embeddingOptions: EmbeddingOptions | undefined = undefined;

    onMount(() => {
        let options = page.url.searchParams.get('options');
        if (options === null) {
            return;
        }
        try {
            options = JSON.parse(options);
        } catch {
            return;
        }
        if (options === null) {
            return;
        }
        embeddingOptions = getMergedEmbeddingOptions(options);
        if (embeddingOptions.key === '' && embeddingOptions.basemap.startsWith('maptiler')) {
            embeddingOptions.basemap = 'openStreetMap';
        }
    });
</script>

{#if embeddingOptions}
    <Embedding options={embeddingOptions} hash={page.url.hash} />
{/if}
