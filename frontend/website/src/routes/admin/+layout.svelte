<script lang="ts">
    import { onMount, type Snippet } from 'svelte';

    let { children }: { children: Snippet } = $props();

    onMount(() => {
        // Ensure admin page is not indexed or crawled
        // This is a dynamic admin area
        document.documentElement.setAttribute('data-admin-page', 'true');
    });
</script>

<svelte:head>
    <meta name="robots" content="noindex, nofollow" />
</svelte:head>

{@render children()}
