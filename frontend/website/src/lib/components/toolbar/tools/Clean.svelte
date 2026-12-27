<script lang="ts" module>
    enum CleanType {
        INSIDE = 'inside',
        OUTSIDE = 'outside',
    }
</script>

<script lang="ts">
    import { Label } from '#lib/components/ui/label/index.js';
    import { Checkbox } from '#lib/components/ui/checkbox/index.js';
    import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import { onDestroy } from 'svelte';
    import { Trash2 } from '@lucide/svelte';
    import { selection } from '#lib/logic/selection.js';
    import { fileActions } from '#lib/logic/file-actions.js';
    import { cleanSelectionBounds } from './clean-selection-state';

    let props: {
        class?: string;
    } = $props();

    let cleanType = $state(CleanType.INSIDE);
    let deleteTrackpoints = $state(true);
    let deleteWaypoints = $state(true);

    let validSelection = $derived($selection.size > 0);

    onDestroy(() => {
        cleanSelectionBounds.set(null);
    });
</script>

<div class="flex flex-col gap-3 w-full max-w-80 items-center {props.class ?? ''}">
    <fieldset class="flex flex-col gap-3">
        <div class="flex flex-row items-center gap-[6.4px] h-3">
            <Checkbox id="delete-trkpt" bind:checked={deleteTrackpoints} class="scale-90" />
            <Label for="delete-trkpt">
                {i18n._('toolbar.clean.delete_trackpoints')}
            </Label>
        </div>
        <div class="flex flex-row items-center gap-[6.4px] h-3">
            <Checkbox id="delete-wpt" bind:checked={deleteWaypoints} class="scale-90" />
            <Label for="delete-wpt">
                {i18n._('toolbar.clean.delete_waypoints')}
            </Label>
        </div>
        <RadioGroup.Root bind:value={cleanType}>
            <Label class="flex flex-row items-center gap-2">
                <RadioGroup.Item value={CleanType.INSIDE} />
                {i18n._('toolbar.clean.delete_inside')}
            </Label>
            <Label class="flex flex-row items-center gap-2">
                <RadioGroup.Item value={CleanType.OUTSIDE} />
                {i18n._('toolbar.clean.delete_outside')}
            </Label>
        </RadioGroup.Root>
    </fieldset>
    <Button
        variant="outline"
        class="w-full"
        disabled={!validSelection || !$cleanSelectionBounds}
        onclick={() => {
            if (!$cleanSelectionBounds) {
                return;
            }

            fileActions.cleanSelection(
                [
                    {
                        lat: $cleanSelectionBounds.south,
                        lon: $cleanSelectionBounds.west,
                    },
                    {
                        lat: $cleanSelectionBounds.north,
                        lon: $cleanSelectionBounds.east,
                    },
                ],
                cleanType === CleanType.INSIDE,
                deleteTrackpoints,
                deleteWaypoints
            );
            cleanSelectionBounds.set(null);
        }}
    >
        <Trash2 size="16" />
        {i18n._('toolbar.clean.button')}
    </Button>
</div>
