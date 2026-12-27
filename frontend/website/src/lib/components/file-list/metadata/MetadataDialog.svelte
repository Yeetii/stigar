<script lang="ts">
    import { Button } from '#lib/components/ui/button/index.js';
    import { Input } from '#lib/components/ui/input/index.js';
    import { Textarea } from '#lib/components/ui/textarea/index.js';
    import { Label } from '#lib/components/ui/label/index.js';
    import * as Popover from '#lib/components/ui/popover/index.js';
    import { Save } from '@lucide/svelte';
    import { ListFileItem, ListTrackItem, type ListItem } from '../file-list';
    import { GPXTreeElement, Track, type AnyGPXTreeElement, Waypoint, GPXFile } from 'gpx';
    import { i18n } from '#lib/i18n.svelte.js';
    import { editMetadata } from '#lib/components/file-list/metadata/utils.svelte.js';
    import { fileActionManager } from '#lib/logic/file-action-manager.js';

    let {
        node,
        item,
        open = $bindable(),
        anchorX = 0,
        anchorY = 0,
    }: {
        node: GPXTreeElement<AnyGPXTreeElement> | Waypoint[] | Waypoint;
        item: ListItem;
        open: boolean;
        anchorX?: number;
        anchorY?: number;
    } = $props();

    const virtualAnchor = $derived({
        getBoundingClientRect: () =>
            DOMRect.fromRect({ x: anchorX, y: anchorY, width: 0, height: 0 }),
    });

    let name: string = $derived(
        node instanceof GPXFile
            ? (node.metadata.name ?? '')
            : node instanceof Track
              ? (node.name ?? '')
              : ''
    );
    let description: string = $derived(
        node instanceof GPXFile
            ? (node.metadata.desc ?? '')
            : node instanceof Track
              ? (node.desc ?? '')
              : ''
    );

    $effect(() => {
        if (!open) {
            editMetadata.current = false;
        }
    });
</script>

<Popover.Root bind:open>
    <Popover.Trigger class="hidden" />
    <Popover.Content
        customAnchor={virtualAnchor}
        side="top"
        sideOffset={8}
        align="start"
        class="flex flex-col gap-3"
    >
        <Label for="name">{i18n._('menu.metadata.name')}</Label>
        <Input bind:value={name} id="name" class="font-semibold h-8" />
        <Label for="description">{i18n._('menu.metadata.description')}</Label>
        <Textarea bind:value={description} id="description" />
        <Button
            variant="outline"
            onclick={() => {
                fileActionManager.applyToFile(item.getFileId(), (file) => {
                    if (item instanceof ListFileItem && node instanceof GPXFile) {
                        file.metadata.name = name;
                        file.metadata.desc = description;
                        if (file.trk.length === 1) {
                            file.trk[0].name = name;
                        }
                    } else if (item instanceof ListTrackItem && node instanceof Track) {
                        file.trk[item.getTrackIndex()].name = name;
                        file.trk[item.getTrackIndex()].desc = description;
                    }
                });
                open = false;
            }}
        >
            <Save size="16" />
            {i18n._('menu.metadata.save')}
        </Button>
    </Popover.Content>
</Popover.Root>
