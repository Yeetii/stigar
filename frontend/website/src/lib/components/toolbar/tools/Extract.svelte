<script lang="ts">
    import { Button } from '#lib/components/ui/button/index.js';
    import { Ungroup } from '@lucide/svelte';
    import {
        ListFileItem,
        ListTrackItem,
        ListTrackSegmentItem,
        ListWaypointItem,
        ListWaypointsItem,
    } from '#lib/components/file-list/file-list.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import { selection } from '#lib/logic/selection.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import { fileActions } from '#lib/logic/file-actions.js';

    let props: {
        class?: string;
    } = $props();

    let validSelection = $derived(
        $selection.size > 0 &&
            $selection.getSelected().every((item) => {
                if (
                    item instanceof ListWaypointsItem ||
                    item instanceof ListWaypointItem ||
                    item instanceof ListTrackSegmentItem
                ) {
                    return false;
                }
                let file = fileStateCollection.getFile(item.getFileId());
                if (file) {
                    if (item instanceof ListFileItem) {
                        return file.getSegments().length > 1;
                    } else if (item instanceof ListTrackItem) {
                        if (item.getTrackIndex() < file.trk.length) {
                            return file.trk[item.getTrackIndex()].getSegments().length > 1;
                        }
                    }
                }
                return false;
            })
    );
</script>

<div class="flex flex-col gap-3 w-full max-w-80 {props.class ?? ''}">
    <Button variant="outline" disabled={!validSelection} onclick={fileActions.extractSelection}>
        <Ungroup size="16" />
        {i18n._('toolbar.extract.button')}
    </Button>
</div>
