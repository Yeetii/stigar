<script lang="ts">
    import { Button } from '#lib/components/ui/button/index.js';
    import { MountainSnow } from '@lucide/svelte';
    import { i18n } from '#lib/i18n.svelte.js';
    import { selection } from '#lib/logic/selection.js';
    import { fileActions } from '#lib/logic/file-actions.js';

    let props: {
        class?: string;
    } = $props();

    let validSelection = $derived($selection.size > 0);
</script>

<div class="flex flex-col gap-3 w-full max-w-80 {props.class ?? ''}">
    <Button
        variant="outline"
        class="whitespace-normal h-fit"
        disabled={!validSelection}
        onclick={() => fileActions.addElevationToSelection()}
    >
        <MountainSnow size="16" class="shrink-0" />
        {i18n._('toolbar.elevation.button')}
    </Button>
</div>
