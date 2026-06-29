<script lang="ts">
    import * as Menubar from '$lib/components/ui/menubar/index.js';
    import Logo from '$lib/components/Logo.svelte';
    import Shortcut from '$lib/components/Shortcut.svelte';
    import {
        Plus,
        Copy,
        Download,
        Undo2,
        Redo2,
        Trash2,
        Map,
        Layers2,
        Box,
        Milestone,
        Coins,
        Ruler,
        Zap,
        Thermometer,
        Sun,
        Moon,
        Layers,
        ListTree,
        Languages,
        Settings,
        Info,
        File,
        View,
        FilePen,
        PersonStanding,
        Eye,
        EyeOff,
        ClipboardCopy,
        Scissors,
        ClipboardPaste,
        PaintBucket,
        FolderOpen,
        FileStack,
        FileX,
        ChartArea,
        Maximize,
        Search,
        Database as DatabaseIcon,
        Waves,
    } from '@lucide/svelte';
    import { map } from '$lib/components/map/map';
    import { focusLibraryRefs } from '$lib/components/map/library-focus';
    import { editMetadata } from '$lib/components/file-list/metadata/utils.svelte';
    import { editLocation } from '$lib/components/file-list/edit-location-signal.svelte';
    import { editStyle } from '$lib/components/file-list/style/utils.svelte';
    import { exportState, ExportState } from '$lib/components/export/utils.svelte';
    import { anySelectedLayer } from '$lib/components/map/layer-control/utils';
    import { defaultOverlays } from '$lib/assets/layers';
    import LayerControlSettings from '$lib/components/map/layer-control/LayerControlSettings.svelte';
    import CacheManagementModal from '$lib/components/CacheManagementModal.svelte';
    import { ListFileItem, ListTrackItem } from '$lib/components/file-list/file-list';
    import Export from '$lib/components/export/Export.svelte';
    import { mode, setMode } from 'mode-watcher';
    import { i18n } from '$lib/i18n.svelte';
    import { sortedLanguageEntries } from '$lib/languages';
    import { getURLForLanguage } from '$lib/utils';
    import { settings } from '$lib/logic/settings';
    import { supportedCurrencies } from '$lib/logic/currency';
    import {
        createFile,
        openPOITool,
        fileActions,
        loadDroppedFiles,
        pasteSelection,
        syncFileToGarmin,
        triggerFolderInput,
        triggerFileInput,
    } from '$lib/logic/file-actions';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { fileActionManager } from '$lib/logic/file-action-manager';
    import { copied, selection } from '$lib/logic/selection';
    import { userProfile } from '$lib/stores/session-store';
    import { allHidden } from '$lib/logic/hidden';
    import { boundsManager } from '$lib/logic/bounds';
    import { onMount, tick } from 'svelte';
    import { allowedPastes } from '$lib/components/file-list/sortable-file-list';
    import {
        librarySelection,
        selectAllVisibleLibraryRefs,
    } from '$lib/components/file-list/library-selection';
    import { library, type LibraryRef, isLocationRef } from '$lib/logic/library';

    const {
        currency,
        distanceUnits,
        velocityUnits,
        temperatureUnits,
        elevationProfile,
        treeFileView,
        currentBasemap,
        previousBasemap,
        currentOverlays,
        previousOverlays,
        distanceMarkers,
        directionMarkers,
        showRouteWaterCrossings,
        streetViewSource,
        routing,
    } = settings;

    const canUndo = fileActionManager.canUndo;
    const canRedo = fileActionManager.canRedo;

    function isTypingTarget(target: EventTarget | null): boolean {
        if (!(target instanceof HTMLElement)) return false;

        if (target.isContentEditable) return true;

        return (
            target.closest(
                'input, textarea, select, [contenteditable="true"], [role="combobox"], [role="radio"], [role="menu"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'
            ) instanceof HTMLElement
        );
    }

    function hasDroppedFiles(event: DragEvent) {
        const transfer = event.dataTransfer;
        if (!transfer) {
            return false;
        }

        if (transfer.files.length > 0) {
            return true;
        }

        return Array.from(transfer.types).includes('Files');
    }

    onMount(() => {
        const blockBrowserFileDrop = (event: DragEvent) => {
            if (!hasDroppedFiles(event)) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
        };

        const handleWindowDrop = (event: DragEvent) => {
            if (!hasDroppedFiles(event)) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            if (event.dataTransfer) {
                void loadDroppedFiles(event.dataTransfer);
            }
        };

        window.addEventListener('dragenter', blockBrowserFileDrop, true);
        window.addEventListener('dragover', blockBrowserFileDrop, true);
        window.addEventListener('drop', handleWindowDrop, true);
        document.addEventListener('dragenter', blockBrowserFileDrop, true);
        document.addEventListener('dragover', blockBrowserFileDrop, true);
        document.addEventListener('drop', handleWindowDrop, true);

        return () => {
            window.removeEventListener('dragenter', blockBrowserFileDrop, true);
            window.removeEventListener('dragover', blockBrowserFileDrop, true);
            window.removeEventListener('drop', handleWindowDrop, true);
            document.removeEventListener('dragenter', blockBrowserFileDrop, true);
            document.removeEventListener('dragover', blockBrowserFileDrop, true);
            document.removeEventListener('drop', handleWindowDrop, true);
        };
    });

    function switchBasemaps() {
        [$currentBasemap, $previousBasemap] = [$previousBasemap, $currentBasemap];
    }

    function toggleOverlays() {
        if ($currentOverlays && anySelectedLayer($currentOverlays)) {
            [$currentOverlays, $previousOverlays] = [defaultOverlays, $currentOverlays];
        } else {
            [$currentOverlays, $previousOverlays] = [$previousOverlays, defaultOverlays];
        }
    }

    function deleteSelectedLibraryRefs(selectedRefs: LibraryRef[]) {
        library.deleteRefs(selectedRefs);
        librarySelection.clear();
    }

    let layerSettingsOpen = $state(false);
    let cacheManagementOpen = $state(false);
    let languageList: HTMLDivElement | null = $state(null);
    let showLanguageFadeTop = $state(false);
    let showLanguageFadeBottom = $state(false);

    function updateLanguageListFades() {
        if (!languageList) {
            showLanguageFadeTop = false;
            showLanguageFadeBottom = false;
            return;
        }

        showLanguageFadeTop = languageList.scrollTop > 0;
        showLanguageFadeBottom =
            languageList.scrollTop + languageList.clientHeight < languageList.scrollHeight - 1;
    }
</script>

<div class="absolute md:top-2 left-0 right-0 z-20 flex flex-row justify-center pointer-events-none">
    <div
        class="w-fit flex flex-row items-center justify-center p-1 bg-background rounded-b-md md:rounded-md pointer-events-auto shadow-md"
    >
        <a href={getURLForLanguage(i18n.lang, '/')} target="_blank" class="shrink-0">
            <Logo class="mx-1.5 mt-0.5 h-5" iconOnly={true} />
        </a>
        <Menubar.Root class="border-none shadow-none h-fit p-0">
            <Menubar.Menu>
                <Menubar.Trigger aria-label={i18n._('gpx.file')}>
                    <File size="18" class="md:hidden" />
                    <span class="hidden md:block">{i18n._('gpx.file')}</span>
                </Menubar.Trigger>
                <Menubar.Content class="border-none">
                    <Menubar.Item onclick={createFile}>
                        <Plus size="16" />
                        {i18n._('menu.new')}
                        <Shortcut key="N" />
                    </Menubar.Item>
                    <Menubar.Separator />
                    <Menubar.Item onclick={triggerFileInput}>
                        <FolderOpen size="16" />
                        {i18n._('menu.open')}
                        <Shortcut key="O" ctrl={true} />
                    </Menubar.Item>
                    <Menubar.Item onclick={triggerFolderInput}>
                        <FolderOpen size="16" />
                        {i18n._('menu.open_folder')}
                    </Menubar.Item>
                    <Menubar.Separator />
                    <Menubar.Item
                        onclick={fileActions.duplicateSelection}
                        disabled={$selection.size == 0}
                    >
                        <Copy size="16" />
                        {i18n._('menu.duplicate')}
                        <Shortcut key="D" ctrl={true} />
                    </Menubar.Item>
                    <Menubar.Separator />
                    <Menubar.Item
                        onclick={() => tick().then(fileActions.deleteSelectedFiles)}
                        disabled={$selection.size == 0}
                    >
                        <FileX size="16" />
                        {i18n._('menu.delete')}
                        <Shortcut key="⌫" ctrl={true} />
                    </Menubar.Item>
                    <Menubar.Item
                        onclick={fileActions.deleteAllFiles}
                        disabled={fileStateCollection.size == 0}
                    >
                        <FileX size="16" />
                        {i18n._('menu.delete_all')}
                        <Shortcut key="⌫" ctrl={true} shift={true} />
                    </Menubar.Item>
                    <Menubar.Separator />
                    <Menubar.Item
                        onclick={() => (exportState.current = ExportState.SELECTION)}
                        disabled={$selection.size == 0}
                    >
                        <Download size="16" />
                        {i18n._('menu.export')}
                        <Shortcut key="S" ctrl={true} />
                    </Menubar.Item>
                    <Menubar.Item
                        onclick={() => (exportState.current = ExportState.ALL)}
                        disabled={fileStateCollection.size == 0}
                    >
                        <Download size="16" />
                        {i18n._('menu.export_all')}
                        <Shortcut key="S" ctrl={true} shift={true} />
                    </Menubar.Item>
                </Menubar.Content>
            </Menubar.Menu>
            <Menubar.Menu>
                <Menubar.Trigger aria-label={i18n._('menu.edit')}>
                    <FilePen size="18" class="md:hidden" />
                    <span class="hidden md:block">{i18n._('menu.edit')}</span>
                </Menubar.Trigger>
                <Menubar.Content class="border-none">
                    <Menubar.Item onclick={() => fileActionManager.undo()} disabled={!$canUndo}>
                        <Undo2 size="16" />
                        {i18n._('menu.undo')}
                        <Shortcut key="Z" ctrl={true} />
                    </Menubar.Item>
                    <Menubar.Item onclick={() => fileActionManager.redo()} disabled={!$canRedo}>
                        <Redo2 size="16" />
                        {i18n._('menu.redo')}
                        <Shortcut key="Z" ctrl={true} shift={true} />
                    </Menubar.Item>
                    <Menubar.Separator />
                    <Menubar.Item
                        disabled={$selection.size !== 1 ||
                            !$selection
                                .getSelected()
                                .every(
                                    (item) =>
                                        item instanceof ListFileItem ||
                                        item instanceof ListTrackItem
                                )}
                        onclick={() => (editMetadata.current = true)}
                    >
                        <Info size="16" />
                        {i18n._('menu.metadata.button')}
                        <Shortcut key="E" ctrl={true} />
                    </Menubar.Item>
                    <Menubar.Item
                        disabled={$selection.size === 0 ||
                            !$selection
                                .getSelected()
                                .every(
                                    (item) =>
                                        item instanceof ListFileItem ||
                                        item instanceof ListTrackItem
                                )}
                        onclick={() => (editStyle.current = true)}
                    >
                        <PaintBucket size="16" />
                        {i18n._('menu.style.button')}
                    </Menubar.Item>
                    <Menubar.Item
                        onclick={() => {
                            if ($allHidden) {
                                fileActions.setHiddenToSelection(false);
                            } else {
                                fileActions.setHiddenToSelection(true);
                            }
                        }}
                        disabled={$selection.size == 0}
                    >
                        {#if $allHidden}
                            <Eye size="16" />
                            {i18n._('menu.unhide')}
                        {:else}
                            <EyeOff size="16" />
                            {i18n._('menu.hide')}
                        {/if}
                        <Shortcut key="H" ctrl={true} />
                    </Menubar.Item>
                    {#if $treeFileView}
                        {#if $selection.getSelected().some((item) => item instanceof ListFileItem)}
                            <Menubar.Separator />
                            <Menubar.Item
                                onclick={() =>
                                    fileActions.addNewTrack(
                                        $selection.getSelected()[0].getFileId()
                                    )}
                                disabled={$selection.size !== 1}
                            >
                                <Plus size="16" />
                                {i18n._('menu.new_track')}
                            </Menubar.Item>
                        {:else if $selection
                            .getSelected()
                            .some((item) => item instanceof ListTrackItem)}
                            <Menubar.Separator />
                            <Menubar.Item
                                onclick={() => {
                                    let item = $selection.getSelected()[0];
                                    fileActions.addNewSegment(
                                        item.getFileId(),
                                        item.getTrackIndex()
                                    );
                                }}
                                disabled={$selection.size !== 1}
                            >
                                <Plus size="16" />
                                {i18n._('menu.new_segment')}
                            </Menubar.Item>
                        {/if}
                    {/if}
                    <Menubar.Separator />
                    <Menubar.Item
                        onclick={() => selection.selectAll()}
                        disabled={fileStateCollection.size == 0}
                    >
                        <FileStack size="16" />
                        {i18n._('menu.select_all')}
                        <Shortcut key="A" ctrl={true} />
                    </Menubar.Item>
                    <Menubar.Item
                        onclick={() => {
                            if ($selection.size > 0) {
                                boundsManager.centerMapOnSelection();
                            }
                        }}
                        disabled={$selection.size == 0}
                    >
                        <Maximize size="16" />
                        {i18n._('menu.center')}
                        <Shortcut key="⏎" ctrl={true} />
                    </Menubar.Item>
                    {#if $treeFileView}
                        <Menubar.Separator />
                        <Menubar.Item
                            onclick={() => selection.copySelection()}
                            disabled={$selection.size === 0}
                        >
                            <ClipboardCopy size="16" />
                            {i18n._('menu.copy')}
                            <Shortcut key="C" ctrl={true} />
                        </Menubar.Item>
                        <Menubar.Item
                            onclick={() => selection.cutSelection()}
                            disabled={$selection.size === 0}
                        >
                            <Scissors size="16" />
                            {i18n._('menu.cut')}
                            <Shortcut key="X" ctrl={true} />
                        </Menubar.Item>
                        <Menubar.Item
                            disabled={$copied === undefined ||
                                $copied.length === 0 ||
                                ($selection.size > 0 &&
                                    !allowedPastes[$copied[0].level].includes(
                                        $selection.getSelected().pop()!.level
                                    ))}
                            onclick={pasteSelection}
                        >
                            <ClipboardPaste size="16" />
                            {i18n._('menu.paste')}
                            <Shortcut key="V" ctrl={true} />
                        </Menubar.Item>
                    {/if}
                    <Menubar.Separator />
                    <Menubar.Item
                        onclick={() => tick().then(fileActions.deleteSelection)}
                        disabled={$selection.size == 0}
                    >
                        <Trash2 size="16" />
                        {i18n._('menu.delete')}
                        <Shortcut key="⌫" ctrl={true} />
                    </Menubar.Item>
                </Menubar.Content>
            </Menubar.Menu>
            <Menubar.Menu>
                <Menubar.Trigger aria-label={i18n._('menu.view')}>
                    <View size="18" class="md:hidden" />
                    <span class="hidden md:block">{i18n._('menu.view')}</span>
                </Menubar.Trigger>
                <Menubar.Content class="border-none">
                    <Menubar.CheckboxItem bind:checked={$elevationProfile}>
                        <ChartArea size="16" />
                        {i18n._('menu.elevation_profile')}
                        <Shortcut key="P" ctrl={true} />
                    </Menubar.CheckboxItem>
                    <Menubar.CheckboxItem bind:checked={$treeFileView}>
                        <ListTree size="16" />
                        {i18n._('menu.tree_file_view')}
                        <Shortcut key="L" ctrl={true} />
                    </Menubar.CheckboxItem>
                    <Menubar.Separator />
                    <Menubar.Item
                        inset
                        onclick={() => window.dispatchEvent(new CustomEvent('open-feature-search'))}
                    >
                        <Search size="16" />{i18n._('menu.search_features')}<Shortcut key="F" />
                    </Menubar.Item>
                    <Menubar.Item inset onclick={switchBasemaps}>
                        <Map size="16" />{i18n._('menu.switch_basemap')}<Shortcut key="F1" />
                    </Menubar.Item>
                    <Menubar.Item inset onclick={toggleOverlays}>
                        <Layers2 size="16" />{i18n._('menu.toggle_overlays')}<Shortcut key="F2" />
                    </Menubar.Item>
                    <Menubar.Separator />
                    <Menubar.CheckboxItem bind:checked={$distanceMarkers}>
                        <Coins size="16" />{i18n._('menu.distance_markers')}<Shortcut key="F3" />
                    </Menubar.CheckboxItem>
                    <Menubar.CheckboxItem bind:checked={$directionMarkers}>
                        <Milestone size="16" />{i18n._('menu.direction_markers')}<Shortcut
                            key="F4"
                        />
                    </Menubar.CheckboxItem>
                    <Menubar.CheckboxItem bind:checked={$showRouteWaterCrossings}>
                        <Waves size="16" />{i18n._(
                            'menu.route_water_crossings',
                            'Route water crossings'
                        )}
                    </Menubar.CheckboxItem>
                    <Menubar.Separator />
                    <Menubar.Item inset onclick={() => map.toggle3D()}>
                        <Box size="16" />
                        {i18n._('menu.toggle_3d')}
                        <Shortcut key={i18n._('menu.right_click_drag')} />
                    </Menubar.Item>
                </Menubar.Content>
            </Menubar.Menu>
            <Menubar.Menu>
                <Menubar.Trigger aria-label={i18n._('menu.settings')}>
                    <Settings size="18" class="md:hidden" />
                    <span class="hidden md:block">
                        {i18n._('menu.settings')}
                    </span>
                </Menubar.Trigger>
                <Menubar.Content class="border-none">
                    <Menubar.Sub>
                        <Menubar.SubTrigger>
                            <Ruler size="16" class="mr-2" />{i18n._('menu.distance_units')}
                        </Menubar.SubTrigger>
                        <Menubar.SubContent>
                            <Menubar.RadioGroup bind:value={$distanceUnits}>
                                <Menubar.RadioItem value="metric"
                                    >{i18n._('menu.metric')}</Menubar.RadioItem
                                >
                                <Menubar.RadioItem value="imperial"
                                    >{i18n._('menu.imperial')}</Menubar.RadioItem
                                >
                                <Menubar.RadioItem value="nautical"
                                    >{i18n._('menu.nautical')}</Menubar.RadioItem
                                >
                            </Menubar.RadioGroup>
                        </Menubar.SubContent>
                    </Menubar.Sub>
                    <Menubar.Sub>
                        <Menubar.SubTrigger>
                            <Zap size="16" class="mr-2" />{i18n._('menu.velocity_units')}
                        </Menubar.SubTrigger>
                        <Menubar.SubContent>
                            <Menubar.RadioGroup bind:value={$velocityUnits}>
                                <Menubar.RadioItem value="speed"
                                    >{i18n._('quantities.speed')}</Menubar.RadioItem
                                >
                                <Menubar.RadioItem value="pace"
                                    >{i18n._('quantities.pace')}</Menubar.RadioItem
                                >
                            </Menubar.RadioGroup>
                        </Menubar.SubContent>
                    </Menubar.Sub>
                    <Menubar.Sub>
                        <Menubar.SubTrigger>
                            <Thermometer size="16" class="mr-2" />{i18n._('menu.temperature_units')}
                        </Menubar.SubTrigger>
                        <Menubar.SubContent>
                            <Menubar.RadioGroup bind:value={$temperatureUnits}>
                                <Menubar.RadioItem value="celsius"
                                    >{i18n._('menu.celsius')}</Menubar.RadioItem
                                >
                                <Menubar.RadioItem value="fahrenheit"
                                    >{i18n._('menu.fahrenheit')}</Menubar.RadioItem
                                >
                            </Menubar.RadioGroup>
                        </Menubar.SubContent>
                    </Menubar.Sub>
                    <Menubar.Sub>
                        <Menubar.SubTrigger>
                            <Coins size="16" class="mr-2" />{i18n._('menu.currency')}
                        </Menubar.SubTrigger>
                        <Menubar.SubContent>
                            <Menubar.RadioGroup bind:value={$currency}>
                                {#each supportedCurrencies as cur}
                                    <Menubar.RadioItem value={cur}>{cur}</Menubar.RadioItem>
                                {/each}
                            </Menubar.RadioGroup>
                        </Menubar.SubContent>
                    </Menubar.Sub>
                    <Menubar.Separator />
                    <Menubar.Sub>
                        <Menubar.SubTrigger>
                            <Languages size="16" class="mr-2" />
                            {i18n._('menu.language')}
                        </Menubar.SubTrigger>
                        <Menubar.SubContent class="relative">
                            <div
                                bind:this={languageList}
                                class="max-h-60 overflow-y-auto"
                                onscroll={updateLanguageListFades}
                                onmouseenter={updateLanguageListFades}
                            >
                                <Menubar.RadioGroup value={i18n.lang}>
                                    {#each sortedLanguageEntries as [lang, label]}
                                        <a href={getURLForLanguage(lang, '/app')}>
                                            <Menubar.RadioItem value={lang}
                                                >{label}</Menubar.RadioItem
                                            >
                                        </a>
                                    {/each}
                                </Menubar.RadioGroup>
                            </div>
                            {#if showLanguageFadeTop}
                                <div
                                    class="pointer-events-none absolute inset-x-1 top-1 h-4 bg-gradient-to-b from-popover to-transparent"
                                    aria-hidden="true"
                                ></div>
                            {/if}
                            {#if showLanguageFadeBottom}
                                <div
                                    class="pointer-events-none absolute inset-x-1 bottom-1 h-4 bg-gradient-to-t from-popover to-transparent"
                                    aria-hidden="true"
                                ></div>
                            {/if}
                        </Menubar.SubContent>
                    </Menubar.Sub>
                    <Menubar.Sub>
                        <Menubar.SubTrigger>
                            {#if mode.current === 'light' || !mode.current}
                                <Sun size="16" class="mr-2" />
                            {:else}
                                <Moon size="16" class="mr-2" />
                            {/if}
                            {i18n._('menu.mode')}
                        </Menubar.SubTrigger>
                        <Menubar.SubContent>
                            <Menubar.RadioGroup
                                value={mode.current ?? 'light'}
                                onValueChange={(value) => {
                                    setMode(value as 'light' | 'dark');
                                }}
                            >
                                <Menubar.RadioItem value="light"
                                    >{i18n._('menu.light')}</Menubar.RadioItem
                                >
                                <Menubar.RadioItem value="dark"
                                    >{i18n._('menu.dark')}</Menubar.RadioItem
                                >
                            </Menubar.RadioGroup>
                        </Menubar.SubContent>
                    </Menubar.Sub>
                    <Menubar.Separator />
                    <Menubar.Sub>
                        <Menubar.SubTrigger>
                            <PersonStanding size="16" class="mr-2" />
                            {i18n._('menu.street_view_source')}
                        </Menubar.SubTrigger>
                        <Menubar.SubContent>
                            <Menubar.RadioGroup bind:value={$streetViewSource}>
                                <Menubar.RadioItem value="mapillary"
                                    >{i18n._('menu.mapillary')}</Menubar.RadioItem
                                >
                                <Menubar.RadioItem value="google"
                                    >{i18n._('menu.google')}</Menubar.RadioItem
                                >
                            </Menubar.RadioGroup>
                        </Menubar.SubContent>
                    </Menubar.Sub>
                    <Menubar.Item onclick={() => (layerSettingsOpen = true)}>
                        <Layers size="16" />
                        {i18n._('menu.layers')}
                    </Menubar.Item>
                    <Menubar.Item onclick={() => (cacheManagementOpen = true)}>
                        <DatabaseIcon size="16" />
                        {i18n._('menu.cache_management', 'Cache management...')}
                    </Menubar.Item>
                </Menubar.Content>
            </Menubar.Menu>
        </Menubar.Root>
    </div>
</div>

<Export />
<LayerControlSettings bind:open={layerSettingsOpen} />
<CacheManagementModal bind:open={cacheManagementOpen} />

<svelte:window
    on:keydown={(e) => {
        const targetInput = isTypingTarget(e.target);

        if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey) {
            if (!targetInput) {
                createFile();
                e.preventDefault();
            }
        } else if ((e.key === 'p' || e.key === 'P') && !e.metaKey && !e.ctrlKey && !e.altKey) {
            if (!targetInput) {
                openPOITool();
                e.preventDefault();
            }
        } else if (e.key === 'o' && (e.metaKey || e.ctrlKey)) {
            triggerFileInput();
            e.preventDefault();
        } else if (e.key === 'd' && (e.metaKey || e.ctrlKey)) {
            fileActions.duplicateSelection();
            e.preventDefault();
        } else if (e.key === 'c' && (e.metaKey || e.ctrlKey)) {
            if (!targetInput) {
                const hasTextSelection = Boolean(window.getSelection()?.toString());
                if (hasTextSelection) {
                    return;
                }
                if (selection.copySelection()) {
                    e.preventDefault();
                }
            }
        } else if (e.key === 'x' && (e.metaKey || e.ctrlKey)) {
            if (!targetInput) {
                selection.cutSelection();
                e.preventDefault();
            }
        } else if (e.key === 'v' && (e.metaKey || e.ctrlKey)) {
            if (!targetInput) {
                pasteSelection();
                e.preventDefault();
            }
        } else if ((e.key === 's' || e.key == 'S') && (e.metaKey || e.ctrlKey)) {
            if (e.shiftKey) {
                if (fileStateCollection.size > 0) {
                    exportState.current = ExportState.ALL;
                }
            } else if ($selection.size > 0) {
                exportState.current = ExportState.SELECTION;
            }
            e.preventDefault();
        } else if ((e.key === 'z' || e.key == 'Z') && (e.metaKey || e.ctrlKey)) {
            if (!targetInput) {
                if (e.shiftKey) {
                    fileActionManager.redo();
                } else {
                    fileActionManager.undo();
                }
                e.preventDefault();
            }
        } else if ((e.key === 'Backspace' || e.key === 'Delete') && (e.metaKey || e.ctrlKey)) {
            if (!targetInput) {
                if (e.shiftKey) {
                    fileActions.deleteAllFiles();
                } else {
                    const libSelected = $librarySelection.selectedRefs;
                    if (libSelected.length > 0) {
                        deleteSelectedLibraryRefs([...libSelected]);
                    } else {
                        fileActions.deleteSelection();
                    }
                }
                e.preventDefault();
            }
        } else if (e.key === 'a' && (e.metaKey || e.ctrlKey)) {
            if (!targetInput) {
                if ($librarySelection.selectedRefs.length > 0) {
                    selectAllVisibleLibraryRefs();
                } else {
                    selection.selectAll();
                }
                e.preventDefault();
            }
        } else if (e.key === 'e' && (e.metaKey || e.ctrlKey)) {
            const singleLocationRef =
                $librarySelection.selectedRefs.length === 1 &&
                isLocationRef($librarySelection.selectedRefs[0]);
            if (singleLocationRef) {
                editLocation.current = true;
            } else if (
                $selection.size === 1 &&
                $selection
                    .getSelected()
                    .every((item) => item instanceof ListFileItem || item instanceof ListTrackItem)
            ) {
                editMetadata.current = true;
            }
            e.preventDefault();
        } else if (e.key === 'i' && (e.metaKey || e.ctrlKey)) {
            if (
                $selection.size === 1 &&
                $selection
                    .getSelected()
                    .every((item) => item instanceof ListFileItem || item instanceof ListTrackItem)
            ) {
                editMetadata.current = true;
            }
            e.preventDefault();
        } else if (e.key === 'p' && (e.metaKey || e.ctrlKey)) {
            $elevationProfile = !$elevationProfile;
            e.preventDefault();
        } else if (e.key === 'l' && (e.metaKey || e.ctrlKey)) {
            $treeFileView = !$treeFileView;
            e.preventDefault();
        } else if (e.key === 'h' && (e.metaKey || e.ctrlKey)) {
            if ($allHidden) {
                fileActions.setHiddenToSelection(false);
            } else {
                fileActions.setHiddenToSelection(true);
            }
            e.preventDefault();
        } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            const libSelected = $librarySelection.selectedRefs;
            if (libSelected.length > 0) {
                focusLibraryRefs(libSelected);
            } else if ($selection.size > 0) {
                boundsManager.centerMapOnSelection();
            }
        } else if (e.key === 'F1') {
            switchBasemaps();
            e.preventDefault();
        } else if (e.key === 'F2') {
            toggleOverlays();
            e.preventDefault();
        } else if (e.key === 'F3') {
            $distanceMarkers = !$distanceMarkers;
            e.preventDefault();
        } else if (e.key === 'F4') {
            $directionMarkers = !$directionMarkers;
            e.preventDefault();
        } else if (e.key === 'F5') {
            $routing = !$routing;
            e.preventDefault();
        } else if (e.key === 'g' && (e.metaKey || e.ctrlKey)) {
            const GARMIN_ALLOWED_USER_ID = '11908635';
            if ($userProfile?.userId === GARMIN_ALLOWED_USER_ID && $selection.size === 1) {
                const selected = $selection.getSelected();
                const fileItem = selected.find((i) => i instanceof ListFileItem);
                if (fileItem instanceof ListFileItem) {
                    void syncFileToGarmin(fileItem.getFileId());
                }
            }
            e.preventDefault();
        } else if (
            e.key === 'ArrowRight' ||
            e.key === 'ArrowDown' ||
            e.key === 'ArrowLeft' ||
            e.key === 'ArrowUp'
        ) {
            if (!targetInput) {
                selection.updateFromKey(
                    e.key === 'ArrowRight' || e.key === 'ArrowDown',
                    e.shiftKey
                );
                e.preventDefault();
            }
        }
    }}
/>

<style lang="postcss">
    @reference "../../app.css";

    div :global(button) {
        @apply hover:bg-accent;
        @apply px-3;
        @apply py-0.5;
    }
</style>
