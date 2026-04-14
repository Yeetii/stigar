<script lang="ts">
    import LayerTree from './LayerTree.svelte';
    import { Separator } from '$lib/components/ui/separator';
    import { ScrollArea } from '$lib/components/ui/scroll-area/index.js';
    import * as Sheet from '$lib/components/ui/sheet';
    import * as Accordion from '$lib/components/ui/accordion';
    import { Checkbox } from '$lib/components/ui/checkbox';
    import { Input } from '$lib/components/ui/input';
    import { Label } from '$lib/components/ui/label';
    import * as Select from '$lib/components/ui/select';
    import { Slider } from '$lib/components/ui/slider';
    import {
        basemapTree,
        defaultBasemap,
        overlays,
        overlayTree,
        overpassTree,
        terrainSources,
    } from '$lib/assets/layers';
    import { getLayers, isSelected, toggle } from '$lib/components/map/layer-control/utils';
    import { i18n } from '$lib/i18n.svelte';
    import { map } from '$lib/components/map/map';
    import CustomLayers from './CustomLayers.svelte';
    import { settings } from '$lib/logic/settings';
    import type { BasemapQuickSwitchKey } from '$lib/logic/settings';
    import { untrack } from 'svelte';
    import { extensionAPI } from '$lib/components/map/layer-control/extension-api';
    import {
        statsHuntersError,
        statsHuntersLoading,
        statsHuntersTileCount,
    } from '$lib/components/map/statshunters/statshunters';
    import {
        exploredTrailsError,
        exploredTrailsLoading,
    } from '$lib/components/map/explored-trails/explored-trails';

    const {
        selectedBasemapTree,
        selectedOverlayTree,
        selectedOverpassTree,
        currentBasemap,
        basemapQuickSwitches,
        currentOverlays,
        currentOverpassQueries,
        customLayers,
        opacities,
        terrainSource,
        showProtectedAreas,
        showStatshuntersTiles,
        statshuntersApiKey,
        showExploredTrails,
        showPathsOverlay,
    } = settings;

    const { isLayerFromExtension, getLayerName } = extensionAPI;

    let { open = $bindable() }: { open: boolean } = $props();

    let accordionValue: string | undefined = $state(undefined);
    let selectedOverlay = $state(undefined);
    let overlayOpacity = $state(1);
    let listeningBasemapKeybindId = $state<string | null>(null);

    function setOpacityFromSelection() {
        if (selectedOverlay) {
            if ($opacities.hasOwnProperty(selectedOverlay)) {
                overlayOpacity = $opacities[selectedOverlay];
            } else {
                overlayOpacity = 1;
            }
        } else {
            overlayOpacity = 1;
        }
    }

    function getBoundQuickSwitch(id: string): BasemapQuickSwitchKey | 'none' {
        for (const key of [
            '1',
            '2',
            '3',
            '4',
            '5',
            '6',
            '7',
            '8',
            '9',
        ] as BasemapQuickSwitchKey[]) {
            if ($basemapQuickSwitches[key] === id) {
                return key;
            }
        }

        return 'none';
    }

    function setBoundQuickSwitch(id: string, value: BasemapQuickSwitchKey | 'none') {
        basemapQuickSwitches.update((bindings) => {
            const next = { ...bindings };

            for (const [key, boundId] of Object.entries(next)) {
                if (boundId === id || key === value) {
                    delete next[key as BasemapQuickSwitchKey];
                }
            }

            if (value !== 'none') {
                next[value] = id;
            }

            return next;
        });
    }

    function startListeningForQuickSwitch(id: string) {
        listeningBasemapKeybindId = id;
    }

    function cancelListeningForQuickSwitch() {
        listeningBasemapKeybindId = null;
    }

    function clearQuickSwitch(id: string) {
        setBoundQuickSwitch(id, 'none');
        listeningBasemapKeybindId = null;
    }

    function handleQuickSwitchKeydown(event: KeyboardEvent) {
        if (!open || !listeningBasemapKeybindId) return;

        if (event.key === 'Escape') {
            cancelListeningForQuickSwitch();
            event.preventDefault();
            return;
        }

        if (event.key === 'Backspace' || event.key === 'Delete') {
            clearQuickSwitch(listeningBasemapKeybindId);
            event.preventDefault();
            return;
        }

        if (!/^[1-9]$/.test(event.key)) return;

        setBoundQuickSwitch(listeningBasemapKeybindId, event.key as BasemapQuickSwitchKey);
        listeningBasemapKeybindId = null;
        event.preventDefault();
    }

    $effect(() => {
        if (open && $selectedBasemapTree && $currentBasemap) {
            if (!isSelected($selectedBasemapTree, $currentBasemap)) {
                if (!isSelected($selectedBasemapTree, defaultBasemap)) {
                    $selectedBasemapTree = toggle($selectedBasemapTree, defaultBasemap);
                }
                $currentBasemap = defaultBasemap;
            }
        }
    });

    $effect(() => {
        if (open && $selectedOverlayTree) {
            untrack(() => {
                if ($currentOverlays) {
                    let overlayLayers = getLayers($currentOverlays);
                    let toRemove = Object.entries(overlayLayers).filter(
                        ([id, checked]) => checked && !isSelected($selectedOverlayTree, id)
                    );
                    if (toRemove.length > 0) {
                        currentOverlays.update((tree) => {
                            toRemove.forEach(([id]) => {
                                toggle(tree, id);
                            });
                            return tree;
                        });
                    }
                }
            });
        }
    });

    $effect(() => {
        if (open && $selectedOverpassTree) {
            untrack(() => {
                if ($currentOverpassQueries) {
                    let overlayLayers = getLayers($currentOverpassQueries);
                    let toRemove = Object.entries(overlayLayers).filter(
                        ([id, checked]) => checked && !isSelected($selectedOverpassTree, id)
                    );
                    if (toRemove.length > 0) {
                        currentOverpassQueries.update((tree) => {
                            toRemove.forEach(([id]) => {
                                toggle(tree, id);
                            });
                            return tree;
                        });
                    }
                }
            });
        }
    });
</script>

<Sheet.Root bind:open>
    <Sheet.Trigger class="hidden" />
    <Sheet.Content>
        <Sheet.Header class="h-full">
            <Sheet.Title>{i18n._('layers.settings')}</Sheet.Title>
            <ScrollArea class="w-[105%] min-h-full pr-4">
                <Sheet.Description>
                    {i18n._('layers.settings_help')}
                </Sheet.Description>
                <Accordion.Root class="flex flex-col" bind:value={accordionValue} type="single">
                    <Accordion.Item value="layer-selection" class="flex flex-col">
                        <Accordion.Trigger>{i18n._('layers.selection')}</Accordion.Trigger>
                        <Accordion.Content class="grow flex flex-col border rounded">
                            <div class="py-2 pl-3 pr-2">
                                <LayerTree
                                    layerTree={basemapTree}
                                    name="basemapSettings"
                                    multiple={true}
                                    rowAction={basemapQuickSwitchAction}
                                    bind:checked={$selectedBasemapTree}
                                />
                            </div>
                            <Separator />
                            <div class="py-2 pl-3 pr-2">
                                <LayerTree
                                    layerTree={overlayTree}
                                    name="overlaySettings"
                                    multiple={true}
                                    bind:checked={$selectedOverlayTree}
                                />
                            </div>
                            <Separator />
                            <div class="py-2 pl-3 pr-2">
                                <LayerTree
                                    layerTree={overpassTree}
                                    name="overpassSettings"
                                    multiple={true}
                                    bind:checked={$selectedOverpassTree}
                                />
                            </div>
                        </Accordion.Content>
                    </Accordion.Item>
                    <Accordion.Item value="overlay-opacity">
                        <Accordion.Trigger>{i18n._('layers.opacity')}</Accordion.Trigger>
                        <Accordion.Content class="flex flex-col gap-3 overflow-visible">
                            <div class="flex flex-row gap-6 items-center">
                                <Label>
                                    {i18n._('layers.custom_layers.overlay')}
                                </Label>
                                <Select.Root
                                    bind:value={selectedOverlay}
                                    type="single"
                                    onValueChange={setOpacityFromSelection}
                                >
                                    <Select.Trigger class="mr-1 w-full" size="sm">
                                        {#if selectedOverlay}
                                            {#if isSelected($selectedOverlayTree, selectedOverlay)}
                                                {#if $isLayerFromExtension(selectedOverlay)}
                                                    {$getLayerName(selectedOverlay)}
                                                {:else if $customLayers.hasOwnProperty(selectedOverlay)}
                                                    {$customLayers[selectedOverlay].name}
                                                {:else}
                                                    {i18n._(`layers.label.${selectedOverlay}`)}
                                                {/if}
                                            {/if}
                                        {/if}
                                    </Select.Trigger>
                                    <Select.Content class="h-fit max-h-[40dvh] overflow-y-auto">
                                        {#each Object.keys(overlays) as id}
                                            {#if isSelected($selectedOverlayTree, id)}
                                                <Select.Item value={id}>
                                                    {#if $isLayerFromExtension(id)}
                                                        {$getLayerName(id)}
                                                    {:else}
                                                        {i18n._(`layers.label.${id}`)}
                                                    {/if}
                                                </Select.Item>
                                            {/if}
                                        {/each}
                                        {#each Object.entries($customLayers) as [id, layer]}
                                            {#if layer.layerType === 'overlay'}
                                                <Select.Item value={id}>{layer.name}</Select.Item>
                                            {/if}
                                        {/each}
                                    </Select.Content>
                                </Select.Root>
                            </div>
                            <Label class="flex flex-row gap-6 items-center">
                                {i18n._('menu.style.opacity')}
                                <div class="p-2 pr-3 grow">
                                    <Slider
                                        bind:value={overlayOpacity}
                                        type="single"
                                        min={0.1}
                                        max={1}
                                        step={0.1}
                                        disabled={selectedOverlay === undefined}
                                        onValueChange={(value) => {
                                            if (selectedOverlay) {
                                                if (
                                                    $map &&
                                                    $currentOverlays &&
                                                    isSelected($currentOverlays, selectedOverlay)
                                                ) {
                                                    try {
                                                        if ($map.getLayer(selectedOverlay)) {
                                                            $map.removeLayer(selectedOverlay);
                                                        }
                                                    } catch (_error) {
                                                        // No reliable way to check if the map is ready to remove sources and layers
                                                    }
                                                }
                                                $opacities[selectedOverlay] = value;
                                            }
                                        }}
                                    />
                                </div>
                            </Label>
                        </Accordion.Content>
                    </Accordion.Item>
                    <Accordion.Item value="custom-layers">
                        <Accordion.Trigger>{i18n._('layers.custom_layers.title')}</Accordion.Trigger
                        >
                        <Accordion.Content>
                            <ScrollArea>
                                <CustomLayers />
                            </ScrollArea>
                        </Accordion.Content>
                    </Accordion.Item>
                    <Accordion.Item value="terrain-source">
                        <Accordion.Trigger>{i18n._('layers.terrain')}</Accordion.Trigger>
                        <Accordion.Content class="flex flex-col gap-3 overflow-visible">
                            <Select.Root bind:value={$terrainSource} type="single">
                                <Select.Trigger class="mr-1 w-full" size="sm">
                                    {i18n._(`layers.label.${$terrainSource}`)}
                                </Select.Trigger>
                                <Select.Content class="h-fit max-h-[40dvh] overflow-y-auto">
                                    {#each Object.keys(terrainSources) as id}
                                        <Select.Item value={id}>
                                            {i18n._(`layers.label.${id}`)}
                                        </Select.Item>
                                    {/each}
                                </Select.Content>
                            </Select.Root>
                        </Accordion.Content>
                    </Accordion.Item>
                    <Accordion.Item value="protected-areas">
                        <Accordion.Trigger>
                            {i18n._('layers.protected_areas.title', 'Protected areas')}
                        </Accordion.Trigger>
                        <Accordion.Content class="flex flex-col gap-4 overflow-visible">
                            <label class="flex items-start gap-3 rounded-md border px-3 py-2">
                                <Checkbox bind:checked={$showProtectedAreas} />
                                <span class="flex min-w-0 flex-1 flex-col">
                                    <span class="font-medium">
                                        {i18n._(
                                            'layers.protected_areas.show',
                                            'Show national parks and nature reserves'
                                        )}
                                    </span>
                                    <span class="text-sm text-muted-foreground">
                                        {i18n._(
                                            'layers.protected_areas.help',
                                            'Fetches protected-area polygons for the current map view and draws them as overlays.'
                                        )}
                                    </span>
                                </span>
                            </label>
                        </Accordion.Content>
                    </Accordion.Item>
                    <Accordion.Item value="statshunters">
                        <Accordion.Trigger>
                            {i18n._('layers.statshunters.title', 'StatsHunters')}
                        </Accordion.Trigger>
                        <Accordion.Content class="flex flex-col gap-4 overflow-visible">
                            <label class="flex items-start gap-3 rounded-md border px-3 py-2">
                                <Checkbox bind:checked={$showStatshuntersTiles} />
                                <span class="flex min-w-0 flex-1 flex-col">
                                    <span class="font-medium">
                                        {i18n._(
                                            'layers.statshunters.show',
                                            'Show collected tiles on the map'
                                        )}
                                    </span>
                                    <span class="text-sm text-muted-foreground">
                                        {i18n._(
                                            'layers.statshunters.help',
                                            'Fetches your collected z14 tiles from StatsHunters using a personal API key stored in this browser.'
                                        )}
                                    </span>
                                </span>
                            </label>
                            <div class="flex flex-col gap-2">
                                <Label for="statshunters-api-key">
                                    {i18n._('layers.statshunters.api_key', 'StatsHunters API key')}
                                </Label>
                                <Input
                                    id="statshunters-api-key"
                                    type="password"
                                    class="h-9"
                                    bind:value={$statshuntersApiKey}
                                    placeholder={i18n._(
                                        'layers.statshunters.placeholder',
                                        'Enter your StatsHunters API key'
                                    )}
                                    autocomplete="off"
                                    autocapitalize="off"
                                    spellcheck={false}
                                />
                                {#if $statsHuntersLoading}
                                    <p class="text-sm text-muted-foreground">
                                        {i18n._(
                                            'layers.statshunters.loading',
                                            'Loading collected tiles...'
                                        )}
                                    </p>
                                {:else if $statsHuntersError}
                                    <p class="text-sm text-destructive">{$statsHuntersError}</p>
                                {:else if $showStatshuntersTiles && $statsHuntersTileCount > 0}
                                    <p class="text-sm text-muted-foreground">
                                        {i18n._(
                                            'layers.statshunters.loaded',
                                            `${$statsHuntersTileCount} collected tiles loaded.`
                                        )}
                                    </p>
                                {/if}
                            </div>
                        </Accordion.Content>
                    </Accordion.Item>
                    <Accordion.Item value="explored-trails">
                        <Accordion.Trigger>
                            {i18n._('layers.explored_trails.title', 'Trails')}
                        </Accordion.Trigger>
                        <Accordion.Content class="flex flex-col gap-4 overflow-visible">
                            <label class="flex items-start gap-3 rounded-md border px-3 py-2">
                                <Checkbox bind:checked={$showPathsOverlay} />
                                <span class="flex min-w-0 flex-1 flex-col">
                                    <span class="font-medium">
                                        {i18n._(
                                            'layers.paths_overlay.show',
                                            'Show trail network on the map'
                                        )}
                                    </span>
                                    <span class="text-sm text-muted-foreground">
                                        {i18n._(
                                            'layers.paths_overlay.help',
                                            'Displays OSM hiking and cycling paths. Only visible when zoomed in (zoom ≥ 9).'
                                        )}
                                    </span>
                                </span>
                            </label>
                            <label class="flex items-start gap-3 rounded-md border px-3 py-2">
                                <Checkbox bind:checked={$showExploredTrails} />
                                <span class="flex min-w-0 flex-1 flex-col">
                                    <span class="font-medium">
                                        {i18n._(
                                            'layers.explored_trails.show',
                                            'Show explored trails on the map'
                                        )}
                                    </span>
                                    <span class="text-sm text-muted-foreground">
                                        {i18n._(
                                            'layers.explored_trails.help',
                                            'Highlights the OSM highway segments you have traversed based on your recorded activities. Requires an account.'
                                        )}
                                    </span>
                                </span>
                            </label>
                            {#if $exploredTrailsLoading}
                                <p class="text-sm text-muted-foreground">
                                    {i18n._(
                                        'layers.explored_trails.loading',
                                        'Loading explored trails...'
                                    )}
                                </p>
                            {:else if $exploredTrailsError}
                                <p class="text-sm text-destructive">{$exploredTrailsError}</p>
                            {/if}
                        </Accordion.Content>
                    </Accordion.Item>
                </Accordion.Root>
            </ScrollArea>
        </Sheet.Header>
    </Sheet.Content>
</Sheet.Root>

{#snippet basemapQuickSwitchAction(id: string)}
    <button
        type="button"
        class="inline-flex h-6 min-w-10 items-center justify-center rounded border border-border/80 bg-background px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-label={i18n._('layers.quick_switch.button_aria', 'Bind quick-switch key')}
        title={listeningBasemapKeybindId === id
            ? i18n._('layers.quick_switch.listening', 'Press a number key')
            : getBoundQuickSwitch(id) === 'none'
              ? i18n._('layers.quick_switch.unbound', 'Set keybind')
              : i18n._('layers.quick_switch.bound', 'Change keybind')}
        onclick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            startListeningForQuickSwitch(id);
        }}
    >
        {#if listeningBasemapKeybindId === id}
            ...
        {:else if getBoundQuickSwitch(id) !== 'none'}
            {getBoundQuickSwitch(id)}
        {:else}
            key
        {/if}
    </button>
{/snippet}

<svelte:window on:keydown={handleQuickSwitchKeydown} />
