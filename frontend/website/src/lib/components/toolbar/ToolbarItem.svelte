<script lang="ts">
    import ButtonWithTooltip from '#lib/components/ButtonWithTooltip.svelte';
    import { currentTool, Tool } from '#lib/components/toolbar/tools.js';
    import type { Snippet } from 'svelte';

    let {
        itemTool,
        label,
        children: iconContent,
    }: {
        itemTool: Tool;
        label: string;
        children: Snippet;
    } = $props();

    function toggleTool() {
        if ($currentTool === itemTool) {
            $currentTool = null;
        } else {
            $currentTool = itemTool;
        }
    }
</script>

<ButtonWithTooltip
    {label}
    side="right"
    variant="ghost"
    class="size-[24px] {$currentTool === itemTool ? 'bg-accent' : ''}"
    onclick={toggleTool}
>
    {@render iconContent()}
</ButtonWithTooltip>
