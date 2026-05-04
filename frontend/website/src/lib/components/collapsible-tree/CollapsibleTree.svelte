<script lang="ts">
    import { setContext, type Snippet } from 'svelte';
    import { CollapsibleTreeState } from './utils.svelte';

    const {
        defaultState = 'open',
        side = 'right',
        nohover = false,
        slotInsideTrigger = true,
        children,
    }: {
        defaultState?: 'open' | 'closed';
        side?: 'left' | 'right';
        nohover?: boolean;
        slotInsideTrigger?: boolean;
        children: Snippet;
    } = $props();

    const open = $derived(new CollapsibleTreeState(defaultState));

    const treeConfig = {
        get side() {
            return side;
        },
        get nohover() {
            return nohover;
        },
        get slotInsideTrigger() {
            return slotInsideTrigger;
        },
    };

    setContext('collapsible-tree-state', open);
    setContext('collapsible-tree-config', treeConfig);
    setContext('collapsible-tree-parent-id', 'root');
</script>

{@render children()}
