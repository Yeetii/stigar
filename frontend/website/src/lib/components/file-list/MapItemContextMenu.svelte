<script lang="ts">
    import { tick } from 'svelte';
    import ItemContextMenu from '#lib/components/file-list/ItemContextMenu.svelte';
    import { mapContextMenuRequest } from '#lib/stores/map-context-menu.svelte.js';
    import type { ListItem } from '#lib/components/file-list/file-list.js';

    let triggerEl: HTMLElement | undefined = $state();
    let currentItem: ListItem | null = $state(null);
    let x = $state(0);
    let y = $state(0);

    $effect(() => {
        const item = mapContextMenuRequest.item;
        if (!item) return;
        currentItem = item;
        x = mapContextMenuRequest.x;
        y = mapContextMenuRequest.y;
        // Clear the request so the same item can trigger again later
        mapContextMenuRequest.item = null;
        tick().then(() => {
            triggerEl?.dispatchEvent(
                new MouseEvent('contextmenu', {
                    bubbles: true,
                    cancelable: true,
                    clientX: x,
                    clientY: y,
                })
            );
        });
    });
</script>

{#if currentItem}
    <ItemContextMenu item={currentItem} orientation="vertical">
        <!-- invisible fixed element positioned at the click coordinates -->
        <div
            bind:this={triggerEl}
            style="position:fixed;left:{x}px;top:{y}px;width:0;height:0;pointer-events:none;"
        ></div>
    </ItemContextMenu>
{/if}
