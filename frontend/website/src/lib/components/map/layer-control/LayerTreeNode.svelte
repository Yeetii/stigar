<script lang="ts">
    import Self from '#lib/components/map/layer-control/LayerTreeNode.svelte';
    import { Label } from '#lib/components/ui/label/index.js';
    import { Checkbox } from '#lib/components/ui/checkbox/index.js';
    import CollapsibleTreeNode from '#lib/components/collapsible-tree/CollapsibleTreeNode.svelte';
    import { type LayerTreeType } from '#lib/assets/layers.js';
    import { anySelectedLayer } from './utils';
    import { i18n } from '#lib/i18n.svelte.js';
    import { settings } from '#lib/logic/settings.js';
    import { extensionAPI } from '#lib/components/map/layer-control/extension-api.js';
    import type { Snippet } from 'svelte';

    let {
        name,
        node,
        selected = '',
        onselect = () => {},
        multiple = false,
        showSelectionControls = true,
        checked = $bindable(),
        rowAction,
    }: {
        name: string;
        node: LayerTreeType;
        selected?: string;
        onselect?: (value: string) => void;
        multiple: boolean;
        showSelectionControls?: boolean;
        checked?: Record<string, any>;
        rowAction?: Snippet<[string]>;
    } = $props();

    const { customLayers } = settings;
    const { isLayerFromExtension, getLayerName } = extensionAPI;

    function getChildNode(id: string) {
        return node[id] as LayerTreeType;
    }

    function ensureCheckedObject() {
        if (checked === undefined) {
            checked = {};
        }

        return checked;
    }

    function getCheckedBranch(id: string) {
        const checkedObject = ensureCheckedObject();
        const branch = checkedObject[id];
        if (branch && typeof branch === 'object') {
            return branch as Record<string, any>;
        }

        const nextBranch: Record<string, any> = {};
        checkedObject[id] = nextBranch;
        return nextBranch;
    }
</script>

<div class="flex flex-col gap-[3px]">
    {#each Object.keys(node) as id}
        {#if typeof node[id] == 'boolean'}
            {#if node[id]}
                <div class="flex flex-row items-center gap-2 first:mt-0.5 min-h-6">
                    {#if showSelectionControls && multiple}
                        <Checkbox
                            id="{name}-{id}"
                            {name}
                            value={id}
                            checked={Boolean(checked?.[id])}
                            onCheckedChange={(value) =>
                                (ensureCheckedObject()[id] = Boolean(value))}
                            class="scale-90"
                            aria-label={i18n._(`layers.label.${id}`)}
                        />
                    {:else if showSelectionControls}
                        <input
                            id="{name}-{id}"
                            type="radio"
                            {name}
                            value={id}
                            checked={selected === id}
                            oninput={(e) => {
                                if ((e.target as HTMLInputElement)?.checked) {
                                    onselect(id);
                                }
                            }}
                        />
                    {/if}
                    <Label for="{name}-{id}" class="flex flex-row items-center gap-1">
                        {#if $customLayers.hasOwnProperty(id)}
                            {$customLayers[id].name}
                        {:else if $isLayerFromExtension(id)}
                            {$getLayerName(id)}
                        {:else}
                            {i18n._(`layers.label.${id}`)}
                        {/if}
                    </Label>
                    {#if rowAction}
                        <div class="ml-auto shrink-0">
                            {@render rowAction(id)}
                        </div>
                    {/if}
                </div>
            {/if}
        {:else if anySelectedLayer(getChildNode(id))}
            <CollapsibleTreeNode {id}>
                {#snippet trigger()}
                    <span>{i18n._(`layers.label.${id}`, id)}</span>
                {/snippet}
                {#snippet content()}
                    <div class="ml-2">
                        <Self
                            node={getChildNode(id)}
                            {name}
                            {selected}
                            {onselect}
                            {multiple}
                            {showSelectionControls}
                            {rowAction}
                            checked={getCheckedBranch(id)}
                        />
                    </div>
                {/snippet}
            </CollapsibleTreeNode>
        {/if}
    {/each}
</div>

<style lang="postcss">
    @reference "../../../../app.css";

    div :global(input[type='radio']) {
        @apply appearance-none;
        @apply w-4 h-4;
        @apply border-[1.5px] border-primary;
        @apply rounded-full;
        @apply ring-offset-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2;
        @apply cursor-pointer;
        @apply checked:bg-primary;
        @apply checked:bg-clip-content;
        @apply checked:p-0.5;
    }
</style>
