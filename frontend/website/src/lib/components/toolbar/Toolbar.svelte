<script lang="ts">
    import ToolbarItem from '#lib/components/toolbar/ToolbarItem.svelte';
    import ToolbarItemMenu from '#lib/components/toolbar/ToolbarItemMenu.svelte';
    import { Tool, currentTool } from '#lib/components/toolbar/tools.js';
    import {
        Group,
        CalendarClock,
        Pencil,
        SquareDashedMousePointer,
        MapPin,
        Funnel,
        Scissors,
        MountainSnow,
    } from '@lucide/svelte';
    import { i18n } from '#lib/i18n.svelte.js';
    import { selection } from '#lib/logic/selection.js';
    import { settings } from '#lib/logic/settings.js';

    let props: {
        class?: string;
    } = $props();

    const { showExploredTrails } = settings;

    $effect(() => {
        if (!$showExploredTrails && $currentTool === Tool.VISITED_HIGHWAYS_STATS) {
            $currentTool = null;
        }
    });
</script>

<div class="flex flex-row w-full items-start pr-12">
    <div
        class="h-fit flex flex-col p-1 gap-1.5 bg-background rounded-r-md pointer-events-auto shadow-md {props.class ??
            ''}"
    >
        <ToolbarItem itemTool={Tool.ROUTING} label={i18n._('toolbar.routing.tooltip')}>
            <Pencil size="18" class="size-4.5" />
        </ToolbarItem>
        <ToolbarItem itemTool={Tool.WAYPOINT} label={i18n._('toolbar.waypoint.tooltip')}>
            <MapPin size="18" class="size-4.5" />
        </ToolbarItem>
        {#if $showExploredTrails}
            <ToolbarItem
                itemTool={Tool.VISITED_HIGHWAYS_STATS}
                label={i18n._(
                    'toolbar.visited_highways_stats.tooltip',
                    'Visited highways area stats'
                )}
            >
                <SquareDashedMousePointer size="18" class="size-4.5" />
            </ToolbarItem>
        {/if}
        {#if $selection.size > 0}
            <ToolbarItem itemTool={Tool.SCISSORS} label={i18n._('toolbar.scissors.tooltip')}>
                <Scissors size="18" class="size-4.5" />
            </ToolbarItem>
            <ToolbarItem itemTool={Tool.TIME} label={i18n._('toolbar.time.tooltip')}>
                <CalendarClock size="18" class="size-4.5" />
            </ToolbarItem>
            {#if $selection.size > 1}
                <ToolbarItem itemTool={Tool.MERGE} label={i18n._('toolbar.merge.tooltip')}>
                    <Group size="18" class="size-4.5" />
                </ToolbarItem>
            {/if}
            <ToolbarItem itemTool={Tool.ELEVATION} label={i18n._('toolbar.elevation.button')}>
                <MountainSnow size="18" class="size-4.5" />
            </ToolbarItem>
            <ToolbarItem itemTool={Tool.REDUCE} label={i18n._('toolbar.reduce.tooltip')}>
                <Funnel size="18" class="size-4.5" />
            </ToolbarItem>
            <ToolbarItem itemTool={Tool.CLEAN} label={i18n._('toolbar.clean.tooltip')}>
                <SquareDashedMousePointer size="18" class="size-4.5" />
            </ToolbarItem>
        {/if}
    </div>
    <ToolbarItemMenu class={props.class ?? ''} />
</div>
