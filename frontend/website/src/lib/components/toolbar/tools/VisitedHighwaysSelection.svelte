<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { i18n } from '#lib/i18n.svelte.js';
    import { mapCursor, MapCursorState } from '#lib/logic/map-cursor.js';

    onMount(() => {
        mapCursor.notify(MapCursorState.TOOL_WITH_CROSSHAIR, true);
    });

    onDestroy(() => {
        mapCursor.notify(MapCursorState.TOOL_WITH_CROSSHAIR, false);
    });
</script>

<div class="flex max-w-72 flex-col gap-2 text-sm text-muted-foreground">
    <p>
        {i18n._(
            'toolbar.visited_highways_stats.help',
            'Drag a rectangle on the map to inspect visited-highway stats inside the selected area.'
        )}
    </p>
    <p class="text-xs text-muted-foreground/80">
        {i18n._(
            'toolbar.visited_highways_stats.hint',
            'Lengths include only the portions of highways inside the rectangle.'
        )}
    </p>
</div>
