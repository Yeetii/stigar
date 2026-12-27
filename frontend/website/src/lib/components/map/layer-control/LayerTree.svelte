<script lang="ts">
    import LayerTreeNode from './LayerTreeNode.svelte';
    import { type LayerTreeType } from '#lib/assets/layers.js';
    import CollapsibleTree from '#lib/components/collapsible-tree/CollapsibleTree.svelte';
    import type { Snippet } from 'svelte';

    let {
        layerTree,
        name,
        selected = '',
        onselect = () => {},
        multiple = false,
        showSelectionControls = true,
        checked = $bindable({}),
        rowAction,
    }: {
        layerTree: LayerTreeType;
        name: string;
        selected?: string;
        onselect?: (value: string) => void;
        multiple?: boolean;
        showSelectionControls?: boolean;
        checked?: LayerTreeType;
        rowAction?: Snippet<[string]>;
    } = $props();
</script>

<form>
    <fieldset class="min-w-64 mb-1">
        <CollapsibleTree nohover={true}>
            <LayerTreeNode
                {name}
                node={layerTree}
                {selected}
                {onselect}
                {multiple}
                {showSelectionControls}
                {rowAction}
                bind:checked
            />
        </CollapsibleTree>
    </fieldset>
</form>
