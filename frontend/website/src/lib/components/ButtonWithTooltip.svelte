<script lang="ts">
    import { Button } from '$lib/components/ui/button/index.js';
    import Tooltip from '$lib/components/Tooltip.svelte';
    import type { Snippet } from 'svelte';

    const {
        variant = 'default',
        label,
        side = 'top',
        disabled = false,
        class: className = '',
        children: buttonContent,
        onclick,
    }: {
        variant?: 'default' | 'secondary' | 'link' | 'destructive' | 'outline' | 'ghost';
        label: string;
        side?: 'top' | 'right' | 'bottom' | 'left';
        disabled?: boolean;
        class?: string;
        children: Snippet;
        onclick?: (event: MouseEvent) => void;
    } = $props();
</script>

<Tooltip {label} {side} touchHold={true}>
    {#snippet children({ props, handleClick })}
        <Button
            {...props}
            {variant}
            class="bg-inherit {className}"
            onclick={(event) => handleClick(event, onclick)}
            {disabled}
        >
            {@render buttonContent()}
        </Button>
    {/snippet}
</Tooltip>
