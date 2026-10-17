<script lang="ts">
    import * as Collapsible from '#lib/components/ui/collapsible/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { ChevronDown, ChevronLeft, ChevronRight } from '@lucide/svelte';
    import { getContext, setContext, untrack, type Snippet } from 'svelte';
    import type { ClassValue } from 'svelte/elements';
    import type { CollapsibleTreeState } from './utils.svelte';

    let {
        id,
        class: className,
        trigger,
        content,
    }: {
        id: string | number;
        class?: ClassValue;
        trigger: Snippet;
        content: Snippet;
    } = $props();

    let state = getContext<CollapsibleTreeState>('collapsible-tree-state');
    const treeConfig = getContext<{
        side: 'left' | 'right';
        nohover: boolean;
        slotInsideTrigger: boolean;
    }>('collapsible-tree-config');
    let parentId = getContext<string>('collapsible-tree-parent-id');

    const fullId = `${parentId}.${untrack(() => id)}`;
    setContext('collapsible-tree-parent-id', fullId);

    let open = state.get(fullId);

    function handleDisclosureClick(event: MouseEvent) {
        Object.defineProperty(event, '__collapsibleDisclosureHandled', {
            value: true,
            configurable: true,
        });
        event.stopPropagation();
    }

    export function openNode() {
        open.current = true;
    }
</script>

<Collapsible.Root bind:open={open.current} class={className}>
    {#if treeConfig.slotInsideTrigger}
        <Collapsible.Trigger class="w-full" onclick={handleDisclosureClick}>
            <Button
                variant="ghost"
                size="icon"
                class="w-full flex flex-row gap-1 {treeConfig.side === 'right'
                    ? 'justify-between'
                    : 'justify-start pl-1'} h-fit {treeConfig.nohover
                    ? 'hover:bg-background'
                    : ''} pointer-events-none"
            >
                {#if treeConfig.side === 'left'}
                    <span data-collapsible-disclosure="true" class="contents">
                        {#if open.current}
                            <ChevronDown size="16" class="shrink-0" />
                        {:else}
                            <ChevronRight size="16" class="shrink-0" />
                        {/if}
                    </span>
                {/if}
                {@render trigger()}
                {#if treeConfig.side === 'right'}
                    <span data-collapsible-disclosure="true" class="contents">
                        {#if open.current}
                            <ChevronDown size="16" class="shrink-0" />
                        {:else}
                            <ChevronLeft size="16" class="shrink-0" />
                        {/if}
                    </span>
                {/if}
            </Button>
        </Collapsible.Trigger>
    {:else}
        <Button
            variant="ghost"
            size="icon"
            class="w-full flex flex-row gap-1 {treeConfig.side === 'right'
                ? 'justify-between'
                : 'justify-start pl-1'} h-fit {treeConfig.nohover ? 'hover:bg-background' : ''}"
        >
            {#if treeConfig.side === 'left'}
                <Collapsible.Trigger onclick={handleDisclosureClick}>
                    <span data-collapsible-disclosure="true" class="contents">
                        {#if open.current}
                            <ChevronDown size="16" class="shrink-0" />
                        {:else}
                            <ChevronRight size="16" class="shrink-0" />
                        {/if}
                    </span>
                </Collapsible.Trigger>
            {/if}
            {@render trigger()}
            {#if treeConfig.side === 'right'}
                <Collapsible.Trigger onclick={handleDisclosureClick}>
                    <span data-collapsible-disclosure="true" class="contents">
                        {#if open.current}
                            <ChevronDown size="16" class="shrink-0" />
                        {:else}
                            <ChevronLeft size="16" class="shrink-0" />
                        {/if}
                    </span>
                </Collapsible.Trigger>
            {/if}
        </Button>
    {/if}
    <Collapsible.Content>
        {@render content()}
    </Collapsible.Content>
</Collapsible.Root>
