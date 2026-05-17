<script lang="ts">
    import type { Snippet } from 'svelte';

    let {
        active,
        onclick,
        children,
    }: {
        active: boolean;
        onclick: () => void;
        children: Snippet;
    } = $props();
</script>

<button
    type="button"
    class="pointer-events-auto touch-manipulation flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs shadow-sm backdrop-blur transition-colors {active
        ? 'bg-primary border-primary text-primary-foreground dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-100'
        : 'bg-background/95 text-foreground hover:bg-accent dark:bg-zinc-500/90 dark:border-zinc-400/50 dark:text-white dark:hover:bg-zinc-400/90'}"
    {onclick}
>
    {@render children()}
</button>
