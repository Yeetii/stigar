<script lang="ts">
    import { Button } from '#lib/components/ui/button/index.js';
    import { Input } from '#lib/components/ui/input/index.js';
    import { Textarea } from '#lib/components/ui/textarea/index.js';
    import { Label } from '#lib/components/ui/label/index.js';
    import { Slider } from '#lib/components/ui/slider/index.js';
    import * as Popover from '#lib/components/ui/popover/index.js';
    import { Save } from '@lucide/svelte';
    import {
        ListFileItem,
        ListTrackItem,
        type ListItem,
    } from '#lib/components/file-list/file-list.js';
    import { GPXFile, GPXTreeElement, Track, type AnyGPXTreeElement, Waypoint } from 'gpx';
    import { i18n } from '#lib/i18n.svelte.js';
    import { editMetadata } from '#lib/components/file-list/metadata/utils.svelte.js';
    import { editStyle } from '#lib/components/file-list/style/utils.svelte.js';
    import { fileActionManager } from '#lib/logic/file-action-manager.js';
    import type { LineStyleExtension } from 'gpx';
    import { settings } from '#lib/logic/settings.js';
    import { selection } from '#lib/logic/selection.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import { gpxLayers } from '#lib/components/map/gpx-layer/gpx-layers.js';
    import { fileActions } from '#lib/logic/file-actions.js';
    import { nativePickerGuard } from '#lib/components/ui/native-picker-guard.svelte.js';
    import { untrack } from 'svelte';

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

    const { defaultOpacity, defaultWidth } = settings;

    let name = $state('');
    let description = $state('');
    let color = $state('');
    let opacity = $state(0);
    let width = $state(0);
    let colorChanged = $state(false);
    let opacityChanged = $state(false);
    let widthChanged = $state(false);

    let detailsDirty = $derived.by(() => {
        if (item instanceof ListFileItem && node instanceof GPXFile) {
            return (
                name !== (node.metadata.name ?? '') || description !== (node.metadata.desc ?? '')
            );
        }

        if (item instanceof ListTrackItem && node instanceof Track) {
            return name !== (node.name ?? '') || description !== (node.desc ?? '');
        }

        return false;
    });

    function setMetadataInputs() {
        if (item instanceof ListFileItem && node instanceof GPXFile) {
            name = node.metadata.name ?? '';
            description = node.metadata.desc ?? '';
            return;
        }

        if (item instanceof ListTrackItem && node instanceof Track) {
            name = node.name ?? '';
            description = node.desc ?? '';
        }
    }

    function setStyleInputs() {
        opacity = $defaultOpacity;
        width = $defaultWidth;

        $selection.forEach((selectedItem) => {
            if (selectedItem instanceof ListFileItem) {
                const file = fileStateCollection.getFile(selectedItem.getFileId());
                const layer = gpxLayers.getLayer(selectedItem.getFileId());
                if (file && layer) {
                    const style = file.getStyle();
                    color = layer.layerColor;
                    if (style.opacity.length > 0) {
                        opacity = style.opacity[0];
                    }
                    if (style.width.length > 0) {
                        width = style.width[0];
                    }
                }
            } else if (selectedItem instanceof ListTrackItem) {
                const file = fileStateCollection.getFile(selectedItem.getFileId());
                const layer = gpxLayers.getLayer(selectedItem.getFileId());
                if (file && layer) {
                    color = layer.layerColor;
                    const track = file.trk[selectedItem.getTrackIndex()];
                    const style = track.getStyle();
                    if (style) {
                        if (style['gpx_style:color']) {
                            color = style['gpx_style:color'];
                        }
                        if (style['gpx_style:opacity']) {
                            opacity = style['gpx_style:opacity'];
                        }
                        if (style['gpx_style:width']) {
                            width = style['gpx_style:width'];
                        }
                    }
                }
            }
        });

        colorChanged = false;
        opacityChanged = false;
        widthChanged = false;
    }

    function resetInputs() {
        setMetadataInputs();
        setStyleInputs();
    }

    $effect(() => {
        if ($selection && open) {
            untrack(() => resetInputs());
        }
    });

    $effect(() => {
        if (!open) {
            editMetadata.current = false;
            editStyle.current = false;
        }
    });

    function applyDetails() {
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
    }

    function applyStyle() {
        const style: LineStyleExtension = {};
        if (colorChanged) {
            style['gpx_style:color'] = color;
        }
        if (opacityChanged) {
            style['gpx_style:opacity'] = opacity;
        }
        if (widthChanged) {
            style['gpx_style:width'] = width;
        }
        fileActions.setStyleToSelection(style);

        if (item instanceof ListFileItem && $selection.size === fileStateCollection.size) {
            if (style['gpx_style:opacity']) {
                $defaultOpacity = style['gpx_style:opacity'];
            }
            if (style['gpx_style:width']) {
                $defaultWidth = style['gpx_style:width'];
            }
        }
    }

    function saveProperties() {
        if (detailsDirty) {
            applyDetails();
        }

        if (colorChanged || opacityChanged || widthChanged) {
            applyStyle();
        }

        open = false;
    }
</script>

<Popover.Root bind:open>
    <Popover.Trigger class="hidden" />
    <Popover.Content
        customAnchor={virtualAnchor}
        side="top"
        sideOffset={8}
        align="start"
        class="flex flex-col gap-4"
        onInteractOutside={(event) => {
            if (nativePickerGuard.active) {
                event.preventDefault();
            }
        }}
    >
        <div class="flex flex-col gap-3">
            <div class="text-sm font-semibold">
                {i18n._('menu.properties', 'Properties')}
            </div>
            <div class="flex flex-col gap-2">
                <Label for="properties-name">{i18n._('menu.metadata.name')}</Label>
                <Input bind:value={name} id="properties-name" class="font-semibold h-8" />
            </div>
            <div class="flex flex-col gap-2">
                <Label for="properties-description">{i18n._('menu.metadata.description')}</Label>
                <Textarea bind:value={description} id="properties-description" />
            </div>
        </div>
        <div class="h-px bg-border"></div>
        <div class="flex flex-col gap-3">
            <div class="text-sm font-semibold">
                {i18n._('menu.style.button')}
            </div>
            <Label class="flex flex-row gap-2 items-center justify-between">
                {i18n._('menu.style.color')}
                <Input
                    bind:value={color}
                    type="color"
                    class="p-0 h-6 w-40"
                    onfocus={() => nativePickerGuard.begin()}
                    onblur={() => nativePickerGuard.end()}
                    onchange={() => (colorChanged = true)}
                />
            </Label>
            <Label class="flex flex-row gap-2 items-center justify-between">
                {i18n._('menu.style.opacity')}
                <div class="w-40 p-2">
                    <Slider
                        bind:value={opacity}
                        min={0.3}
                        max={1}
                        step={0.1}
                        onValueChange={() => (opacityChanged = true)}
                        type="single"
                    />
                </div>
            </Label>
            <Label class="flex flex-row gap-2 items-center justify-between">
                {i18n._('menu.style.width')}
                <div class="w-40 p-2">
                    <Slider
                        bind:value={width}
                        id="properties-width"
                        min={1}
                        max={10}
                        step={1}
                        onValueChange={() => (widthChanged = true)}
                        type="single"
                    />
                </div>
            </Label>
        </div>
        <Button
            variant="outline"
            disabled={!detailsDirty && !colorChanged && !opacityChanged && !widthChanged}
            onclick={saveProperties}
        >
            <Save size="16" />
            {i18n._('menu.metadata.save')}
        </Button>
    </Popover.Content>
</Popover.Root>
