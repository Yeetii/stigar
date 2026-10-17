<script lang="ts" module>
    enum MergeType {
        TRACES = 'traces',
        CONTENTS = 'contents',
    }
</script>

<script lang="ts">
    import { ListFileItem, ListTrackItem } from '#lib/components/file-list/file-list.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { Label } from '#lib/components/ui/label/index.js';
    import { Checkbox } from '#lib/components/ui/checkbox/index.js';
    import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import { Group } from '@lucide/svelte';
    import { selection } from '#lib/logic/selection.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import { fileActions } from '#lib/logic/file-actions.js';
    import { gpxStatistics } from '#lib/logic/statistics.js';

    let props: {
        class?: string;
    } = $props();

    let canMergeTraces = $derived.by(() => {
        if ($selection.size > 1) {
            return true;
        } else if ($selection.size === 1) {
            let selected = $selection.getSelected()[0];
            if (selected instanceof ListFileItem) {
                let file = fileStateCollection.getFile(selected.getFileId());
                if (file) {
                    return file.getSegments().length > 1;
                }
            } else if (selected instanceof ListTrackItem) {
                let trackIndex = selected.getTrackIndex();
                let file = fileStateCollection.getFile(selected.getFileId());
                if (file && trackIndex < file.trk.length) {
                    return file.trk[trackIndex].getSegments().length > 1;
                }
            }
            return false;
        }
    });

    let canMergeContents = $derived(
        $selection.size > 1 &&
            $selection
                .getSelected()
                .some((item) => item instanceof ListFileItem || item instanceof ListTrackItem)
    );

    let removeGaps = $state(false);
    let mergeType = $state(MergeType.TRACES);
</script>

<div class="flex flex-col gap-3 w-full max-w-80 {props.class ?? ''}">
    <RadioGroup.Root bind:value={mergeType}>
        <Label class="flex flex-row items-center gap-1.5 leading-5">
            <RadioGroup.Item value={MergeType.TRACES} />
            {i18n._('toolbar.merge.merge_traces')}
        </Label>
        <Label class="flex flex-row items-center gap-1.5 leading-5">
            <RadioGroup.Item value={MergeType.CONTENTS} />
            {i18n._('toolbar.merge.merge_contents')}
        </Label>
    </RadioGroup.Root>
    {#if mergeType === MergeType.TRACES && $gpxStatistics.global.time.total > 0}
        <div class="flex flex-row items-center gap-1.5">
            <Checkbox id="remove-gaps" bind:checked={removeGaps} />
            <Label for="remove-gaps">{i18n._('toolbar.merge.remove_gaps')}</Label>
        </div>
    {/if}
    <Button
        variant="outline"
        class="whitespace-normal h-fit"
        disabled={(mergeType === MergeType.TRACES && !canMergeTraces) ||
            (mergeType === MergeType.CONTENTS && !canMergeContents)}
        onclick={() => {
            fileActions.mergeSelection(
                mergeType === MergeType.TRACES,
                mergeType === MergeType.TRACES && $gpxStatistics.global.time.total > 0 && removeGaps
            );
        }}
    >
        <Group size="16" class="shrink-0" />
        {i18n._('toolbar.merge.merge_selection')}
    </Button>
</div>
