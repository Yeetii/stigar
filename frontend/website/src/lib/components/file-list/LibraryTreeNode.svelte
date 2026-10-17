<script lang="ts">
    import { Button } from '#lib/components/ui/button/index.js';
    import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
    import Shortcut from '#lib/components/Shortcut.svelte';
    import { CollapsibleTreeNode } from '#lib/components/collapsible-tree/index.js';
    import FileListNode from '#lib/components/file-list/FileListNode.svelte';
    import LibraryNameDialog from '#lib/components/file-list/LibraryNameDialog.svelte';
    import LocationEditDialog from '#lib/components/file-list/LocationEditDialog.svelte';
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Input } from '#lib/components/ui/input/index.js';
    import { Label } from '#lib/components/ui/label/index.js';
    import {
        getChildren,
        getFileIdFromRef,
        getFolderIdFromRef,
        getLocationFolderColor,
        getFolderMoveTargets,
        getLocationIdFromRef,
        getLocationName,
        getParentFolderId,
        getPathIdFromRef,
        isFileRef,
        isFolderHidden,
        isFolderRef,
        isLocationRef,
        isPathRef,
        type LibraryRef,
        library,
    } from '#lib/logic/library.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import type { GPXFile } from 'gpx';
    import { ListFileItem } from '#lib/components/file-list/file-list.js';
    import { map } from '#lib/components/map/map.js';
    import { focusLibraryRef } from '#lib/components/map/library-focus.js';
    import { selection } from '#lib/logic/selection.js';
    import { boundsManager } from '#lib/logic/bounds.js';
    import {
        Folder,
        FolderOpen,
        FolderPlus,
        Heart,
        CircleOff,
        Eye,
        EyeOff,
        House,
        Check,
        Link2,
        MapPin,
        FileStack,
        Maximize,
        PaintBucket,
        Pencil,
        Shuffle,
        Trash2,
        Copy,
        ClipboardCopy,
        ClipboardPaste,
        Scissors,
    } from '@lucide/svelte';
    import LibraryTreeNode from './LibraryTreeNode.svelte';
    import {
        clearLibraryDndState,
        libraryDragRefs,
        libraryDropTarget,
        type LibraryDropPosition,
    } from '#lib/components/file-list/library-dnd.js';
    import {
        getVisibleLibraryRefs,
        librarySelection,
        libraryCopied,
        libraryCut,
        selectAllVisibleLibraryRefs,
    } from '#lib/components/file-list/library-selection.js';
    import {
        routeTypeFilter,
        shouldShowLibraryRefForRouteTypeFilter,
    } from '#lib/logic/route-type-filter.js';
    import { editLocation } from '#lib/components/file-list/edit-location-signal.svelte.js';
    import { getContext } from 'svelte';
    import { loadDroppedFiles } from '#lib/logic/file-actions.js';
    import { nativePickerGuard } from '#lib/components/ui/native-picker-guard.svelte.js';

    let { refId }: { refId: string } = $props();

    const libraryShared = getContext<{
        availableFiles: { id: string; name: string }[];
        allFolderTargets: { id: string; name: string }[];
    }>('libraryTreeShared');

    let folderId = $derived(isFolderRef(refId) ? getFolderIdFromRef(refId) : undefined);
    let pathId = $derived(isPathRef(refId) ? getPathIdFromRef(refId) : undefined);
    let locationId = $derived(isLocationRef(refId) ? getLocationIdFromRef(refId) : undefined);
    let fileId = $derived(isFileRef(refId) ? getFileIdFromRef(refId) : undefined);
    let folder = $derived(folderId ? $library.folders[folderId] : undefined);
    let path = $derived(pathId ? $library.savedPaths[pathId] : undefined);
    let location = $derived(locationId ? $library.locations[locationId] : undefined);
    let locationColor = $derived(
        locationId ? getLocationFolderColor($library, locationId) : undefined
    );
    let folderTargets = $derived.by(() =>
        folderId ? getFolderMoveTargets($library, folderId) : []
    );
    let hiddenFolder = $derived(folderId ? isFolderHidden($library, folderId) : false);
    let currentRef = $derived(refId as LibraryRef);
    let renameFolderOpen = $state(false);
    let createChildFolderOpen = $state(false);
    let renamePathOpen = $state(false);
    let renameLocationOpen = $state(false);

    $effect(() => {
        if (editLocation.current && isSelected && location) {
            renameLocationOpen = true;
            editLocation.current = false;
        }
    });
    let folderColorInput: HTMLInputElement | null = $state(null);
    let folderColorDialogOpen = $state(false);
    let folderColorDraft = $state('#0ea5e9');
    let activeDropPosition = $derived(
        $libraryDropTarget?.refId === currentRef ? $libraryDropTarget.position : null
    );
    let isSelected = $derived($librarySelection.selectedRefsSet.has(currentRef));
    let visibleChildren = $derived.by(() =>
        folder
            ? getChildren($library, folder.id).filter((childRef) =>
                  shouldShowLibraryRefForRouteTypeFilter(
                      childRef,
                      $library,
                      $fileStateCollection,
                      $routeTypeFilter
                  )
              )
            : []
    );

    // Reactively subscribe to the inner GPXFileState store so hidden-status updates are reflected
    let reactiveFile: GPXFile | undefined = $state();
    $effect(() => {
        const state = fileId ? $fileStateCollection.get(fileId) : undefined;
        if (!state) {
            reactiveFile = undefined;
            return;
        }
        return state.subscribe((v) => {
            reactiveFile = v?.file;
        });
    });

    function createLocationAtMapCenter(parentFolderId: string | null = null) {
        const center = $map?.getCenter();
        library.createLocation(
            {
                attributes: {
                    lat: center?.lat ?? 0,
                    lon: center?.lng ?? 0,
                },
                name: 'Point of interest',
            },
            parentFolderId
        );
    }

    function selectForContextMenu() {
        if ($librarySelection.selectedRefs.includes(currentRef)) {
            return;
        }

        librarySelection.selectOnly(currentRef);
        if (fileId) {
            selection.selectItem(new ListFileItem(fileId));
        } else {
            selection.clear();
        }
    }

    function deleteContextSelection() {
        if ($librarySelection.selectedRefs.includes(currentRef)) {
            library.deleteRefs($librarySelection.selectedRefs);
            librarySelection.clear();
            selection.clear();
            return;
        }

        library.deleteRefs([currentRef]);
        librarySelection.clear();
        selection.clear();
    }

    function handleContextMenu(event: MouseEvent) {
        if (event.ctrlKey || event.metaKey) {
            return;
        }

        selectForContextMenu();
    }

    function handleSelect(event: MouseEvent) {
        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-collapsible-disclosure="true"]')) {
            return;
        }

        if (target?.closest('[data-visibility-toggle="true"]')) {
            return;
        }

        if (fileId) {
            const clickedItemId = target?.closest<HTMLElement>('[data-list-item-full-id]')?.dataset
                .listItemFullId;
            if (clickedItemId !== fileId) {
                return;
            }
        }

        Object.defineProperty(event, '__libraryTreeHandled', {
            value: true,
            configurable: true,
        });

        const orderedRefs = getVisibleLibraryRefs();
        const selectedRefs = $librarySelection.selectedRefs;
        const isSingleSelected = selectedRefs.length === 1 && selectedRefs[0] === currentRef;

        if (event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            librarySelection.selectRange(currentRef, orderedRefs);
            if (!fileId) {
                selection.clear();
            }
        } else if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            event.stopPropagation();
            librarySelection.toggle(currentRef);
            if (fileId) {
                selection.addSelectItem(new ListFileItem(fileId));
            } else {
                selection.clear();
            }
        } else if (isSingleSelected) {
            if (event.detail >= 2) {
                return; // double-click: keep selected so ondblclick can center
            }
            event.preventDefault();
            event.stopPropagation();
            librarySelection.clear();
            if (fileId) {
                selection.clear();
            }
        } else {
            librarySelection.selectOnly(currentRef);
            if (fileId) {
                selection.selectItem(new ListFileItem(fileId));
            } else {
                selection.clear();
            }
        }
    }

    function handleDragStart(event: DragEvent) {
        const orderedRefs = getVisibleLibraryRefs();
        const draggedRefs = librarySelection.has(currentRef)
            ? librarySelection.getOrderedSelection(orderedRefs)
            : [currentRef];

        if (!librarySelection.has(currentRef)) {
            librarySelection.selectOnly(currentRef);
        }

        libraryDragRefs.set(draggedRefs);
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', draggedRefs.join(','));
        }
    }

    function handleDragEnd() {
        clearLibraryDndState();
    }

    function openFolderColorPicker() {
        if (!folder) {
            return;
        }

        folderColorDraft = folder.color ?? '#0ea5e9';
        folderColorDialogOpen = true;
    }

    function randomizeFolderColor() {
        const hue = Math.floor(Math.random() * 360);
        const saturation = 70;
        const lightness = 50;
        const chroma = ((100 - Math.abs(2 * lightness - 100)) * saturation) / 10000;
        const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
        const match = lightness / 100 - chroma / 2;

        let red = 0;
        let green = 0;
        let blue = 0;

        if (hue < 60) {
            red = chroma;
            green = x;
        } else if (hue < 120) {
            red = x;
            green = chroma;
        } else if (hue < 180) {
            green = chroma;
            blue = x;
        } else if (hue < 240) {
            green = x;
            blue = chroma;
        } else if (hue < 300) {
            red = x;
            blue = chroma;
        } else {
            red = chroma;
            blue = x;
        }

        const toHex = (value: number) =>
            Math.round((value + match) * 255)
                .toString(16)
                .padStart(2, '0');

        folderColorDraft = `#${toHex(red)}${toHex(green)}${toHex(blue)}`;
    }

    function setDropPosition(position: LibraryDropPosition) {
        const parentFolderId =
            position === 'inside' && folder
                ? folder.id
                : (getParentFolderId($library, currentRef) ?? null);
        libraryDropTarget.set({
            refId: currentRef,
            parentFolderId,
            position,
        });
    }

    function handleDragOver(event: DragEvent) {
        if ((event.dataTransfer?.files.length ?? 0) > 0) {
            event.preventDefault();
            event.stopPropagation();

            if (folder) {
                setDropPosition('inside');
            }
            return;
        }

        if ($libraryDragRefs.length === 0 || $libraryDragRefs.includes(currentRef)) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        const target = event.currentTarget;
        if (!(target instanceof HTMLElement)) {
            return;
        }

        const rect = target.getBoundingClientRect();
        const relativeY = event.clientY - rect.top;
        const draggedLocationIds = $libraryDragRefs
            .filter((refId) => isLocationRef(refId))
            .map((refId) => getLocationIdFromRef(refId));
        const canLinkDraggedLocations =
            fileId !== undefined &&
            draggedLocationIds.length > 0 &&
            draggedLocationIds.length === $libraryDragRefs.length;
        const position =
            canLinkDraggedLocations &&
            relativeY > rect.height * 0.22 &&
            relativeY < rect.height * 0.78
                ? 'inside'
                : folder && relativeY > rect.height * 0.28 && relativeY < rect.height * 0.72
                  ? 'inside'
                  : relativeY < rect.height / 2
                    ? 'before'
                    : 'after';
        setDropPosition(position);
    }

    async function handleDrop(event: DragEvent) {
        event.preventDefault();
        event.stopPropagation();
        if ((event.dataTransfer?.files.length ?? 0) > 0) {
            if (event.dataTransfer) {
                await loadDroppedFiles(event.dataTransfer);
            }
            clearLibraryDndState();
            return;
        }

        const draggedRefs = $libraryDragRefs;
        if (draggedRefs.length === 0 || draggedRefs.includes(currentRef)) {
            clearLibraryDndState();
            return;
        }

        const position = activeDropPosition;
        const draggedLocationIds = draggedRefs
            .filter((refId) => isLocationRef(refId))
            .map((refId) => getLocationIdFromRef(refId));

        if (
            fileId &&
            position === 'inside' &&
            draggedLocationIds.length > 0 &&
            draggedLocationIds.length === draggedRefs.length
        ) {
            library.linkLocationsToFile(draggedLocationIds, fileId);
        } else if (position === 'inside' && folder) {
            library.moveRefsToPosition(
                draggedRefs,
                folder.id,
                getChildren($library, folder.id).length
            );
        } else if (position === 'before' || position === 'after') {
            const parentFolderId = getParentFolderId($library, currentRef) ?? null;
            const siblings = getChildren($library, parentFolderId);
            const targetIndex = siblings.indexOf(currentRef);
            if (targetIndex !== -1) {
                library.moveRefsToPosition(
                    draggedRefs,
                    parentFolderId,
                    targetIndex + (position === 'after' ? 1 : 0)
                );
            }
        }

        clearLibraryDndState();
    }
</script>

{#if fileId}
    {#if reactiveFile && shouldShowLibraryRefForRouteTypeFilter(currentRef, $library, $fileStateCollection, $routeTypeFilter)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            data-library-ref={currentRef}
            class="relative rounded-md {activeDropPosition === 'before'
                ? 'ring-2 ring-inset ring-primary'
                : ''} {activeDropPosition === 'inside'
                ? 'bg-primary/10 ring-1 ring-primary'
                : ''} {activeDropPosition === 'after'
                ? 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
                : ''} {isSelected ? 'bg-[var(--selection)]' : ''}"
            draggable="true"
            onclickcapture={handleSelect}
            ondblclick={() => fileId && boundsManager.centerMapOnSelection()}
            ondragstart={handleDragStart}
            ondragend={handleDragEnd}
            ondragover={handleDragOver}
            ondrop={handleDrop}
        >
            <FileListNode node={reactiveFile} item={new ListFileItem(fileId)} />
        </div>
    {/if}
{:else if folder}
    <Dialog.Root bind:open={folderColorDialogOpen}>
        <Dialog.Trigger class="hidden" />
        <Dialog.Content
            class="sm:max-w-xs"
            onInteractOutside={(event) => {
                if (nativePickerGuard.active) {
                    event.preventDefault();
                }
            }}
        >
            <Dialog.Header>
                <Dialog.Title
                    >{folder.color ? 'Change folder color' : 'Set folder color'}</Dialog.Title
                >
            </Dialog.Header>
            <div class="py-2">
                <Label class="flex flex-row items-center justify-between gap-2">
                    Color
                    <div class="flex items-center gap-2">
                        <Input
                            bind:this={folderColorInput}
                            bind:value={folderColorDraft}
                            type="color"
                            class="h-6 w-40 p-0"
                            onfocus={() => nativePickerGuard.begin()}
                            onblur={() => nativePickerGuard.end()}
                        />
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            class="h-6 w-6"
                            aria-label="Randomize folder color"
                            onclick={randomizeFolderColor}
                        >
                            <Shuffle size="12" />
                        </Button>
                    </div>
                </Label>
            </div>
            <Dialog.Footer class="flex-col sm:flex-row gap-2">
                {#if folder.color}
                    <Button
                        variant="outline"
                        onclick={() => {
                            library.setFolderColor(folder.id, undefined);
                            folderColorDialogOpen = false;
                        }}
                    >
                        Clear color
                    </Button>
                {/if}
                <Button variant="outline" onclick={() => (folderColorDialogOpen = false)}
                    >Cancel</Button
                >
                <Button
                    onclick={() => {
                        library.setFolderColor(folder.id, folderColorDraft);
                        folderColorDialogOpen = false;
                    }}
                >
                    Save
                </Button>
            </Dialog.Footer>
        </Dialog.Content>
    </Dialog.Root>
    <LibraryNameDialog
        bind:open={renameFolderOpen}
        title="Rename folder"
        value={folder.name}
        onSave={(name) => library.renameFolder(folder.id, name)}
    />
    <LibraryNameDialog
        bind:open={createChildFolderOpen}
        title="Create folder"
        saveLabel="Create"
        onSave={(name) => library.createFolder(folder.id, name)}
    />
    <CollapsibleTreeNode id={refId}>
        {#snippet trigger()}
            <ContextMenu.Root onOpenChange={(open) => open && selectForContextMenu()}>
                <ContextMenu.Trigger class="grow truncate select-none">
                    <!-- svelte-ignore a11y_click_events_have_key_events -->
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <div
                        data-library-ref={currentRef}
                        class="group flex items-center gap-2 rounded-md px-2 py-1 hover:bg-(--selection) {isSelected
                            ? 'bg-[var(--selection)]'
                            : ''} {activeDropPosition === 'inside'
                            ? 'bg-primary/10 ring-1 ring-primary'
                            : ''} {activeDropPosition === 'before'
                            ? 'shadow-[inset_0_2px_0_0_var(--color-primary)]'
                            : ''} {activeDropPosition === 'after'
                            ? 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
                            : ''}"
                        onclick={handleSelect}
                        oncontextmenu={handleContextMenu}
                        draggable="true"
                        ondragstart={handleDragStart}
                        ondragend={handleDragEnd}
                        ondragover={handleDragOver}
                        ondrop={handleDrop}
                    >
                        {#if hiddenFolder}
                            <!-- svelte-ignore a11y_click_events_have_key_events -->
                            <!-- svelte-ignore a11y_no_static_element_interactions -->
                            <span
                                class="shrink-0 {folder.color ? '' : 'text-muted-foreground'}"
                                style:color={folder.color}
                                onclick={(e) => {
                                    e.stopPropagation();
                                    openFolderColorPicker();
                                }}
                            >
                                <FolderOpen size="16" />
                            </span>
                        {:else}
                            <!-- svelte-ignore a11y_click_events_have_key_events -->
                            <!-- svelte-ignore a11y_no_static_element_interactions -->
                            <span
                                class="shrink-0"
                                style:color={folder.color}
                                onclick={(e) => {
                                    e.stopPropagation();
                                    openFolderColorPicker();
                                }}
                            >
                                <Folder size="16" />
                            </span>
                        {/if}
                        <span
                            class="grow truncate text-left {hiddenFolder
                                ? 'text-muted-foreground'
                                : ''}"
                        >
                            {folder.name}
                        </span>
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                        <span
                            data-visibility-toggle="true"
                            class="shrink-0 mr-1 text-muted-foreground hover:text-foreground {hiddenFolder
                                ? ''
                                : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100'}"
                            onclick={(e) => {
                                e.stopPropagation();
                                library.setFolderHidden(folder.id, !hiddenFolder);
                            }}
                        >
                            {#if hiddenFolder}
                                <EyeOff size="12" class="inline" />
                            {:else}
                                <Eye size="12" class="inline" />
                            {/if}
                        </span>
                    </div>
                </ContextMenu.Trigger>
                <ContextMenu.Content>
                    <ContextMenu.Item onclick={() => (createChildFolderOpen = true)}>
                        <FolderPlus size="16" />
                        New folder
                    </ContextMenu.Item>
                    <ContextMenu.Item onclick={() => createLocationAtMapCenter(folder.id)}>
                        <MapPin size="16" />
                        New point of interest
                    </ContextMenu.Item>
                    <ContextMenu.Item onclick={() => (renameFolderOpen = true)}>
                        <Pencil size="16" />
                        Rename folder
                    </ContextMenu.Item>
                    <ContextMenu.Item onclick={openFolderColorPicker}>
                        <PaintBucket size="16" />
                        {folder.color ? 'Change folder color' : 'Set folder color'}
                    </ContextMenu.Item>
                    <ContextMenu.Item
                        onclick={() => library.setFolderHidden(folder.id, !hiddenFolder)}
                    >
                        {#if hiddenFolder}
                            <Eye size="16" />
                            Unhide folder
                        {:else}
                            <EyeOff size="16" />
                            Hide folder
                        {/if}
                    </ContextMenu.Item>
                    <ContextMenu.Sub>
                        <ContextMenu.SubTrigger>
                            <FolderOpen size="16" />
                            Move to folder
                        </ContextMenu.SubTrigger>
                        <ContextMenu.SubContent>
                            <ContextMenu.Item onclick={() => library.moveFolder(folder.id, null)}>
                                <House size="16" />
                                Library root
                            </ContextMenu.Item>
                            {#each folderTargets as target (target.id)}
                                <ContextMenu.Item
                                    onclick={() => library.moveFolder(folder.id, target.id)}
                                >
                                    <Folder size="16" />
                                    {target.name}
                                </ContextMenu.Item>
                            {/each}
                        </ContextMenu.SubContent>
                    </ContextMenu.Sub>
                    <ContextMenu.Separator />
                    <ContextMenu.Item onclick={deleteContextSelection}>
                        <Trash2 size="16" />
                        Delete folder
                        <Shortcut key="⌫" ctrl={true} />
                    </ContextMenu.Item>
                </ContextMenu.Content>
            </ContextMenu.Root>
        {/snippet}
        {#snippet content()}
            <div class="ml-4">
                {#each visibleChildren as childRef (childRef)}
                    <LibraryTreeNode refId={childRef} />
                {/each}
            </div>
        {/snippet}
    </CollapsibleTreeNode>
{:else if path}
    <LibraryNameDialog
        bind:open={renamePathOpen}
        title="Rename path"
        value={path.name}
        onSave={(name) => library.renameSavedPath(path.id, name)}
    />
    <ContextMenu.Root onOpenChange={(open) => open && selectForContextMenu()}>
        <ContextMenu.Trigger class="grow truncate">
            <Button
                variant="ghost"
                data-library-ref={currentRef}
                class="group relative w-full h-fit justify-start pl-2 pr-0 py-1 overflow-hidden focus-visible:ring-0 focus-visible:ring-offset-0 {isSelected
                    ? 'bg-[var(--selection)]'
                    : ''} {activeDropPosition === 'before'
                    ? 'shadow-[inset_0_2px_0_0_var(--color-primary)]'
                    : ''} {activeDropPosition === 'after'
                    ? 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
                    : ''}"
                onclick={handleSelect}
                oncontextmenu={handleContextMenu}
                draggable="true"
                ondragstart={handleDragStart}
                ondragend={handleDragEnd}
                ondragover={handleDragOver}
                ondrop={handleDrop}
            >
                <span
                    class="w-full flex items-center gap-2 text-left truncate {path.hidden
                        ? 'text-muted-foreground'
                        : ''}"
                >
                    {#if path.mode === 'favorite'}
                        <Heart size="16" class="shrink-0 text-emerald-600" />
                    {:else}
                        <CircleOff size="16" class="shrink-0 text-rose-600" />
                    {/if}
                    <span class="grow truncate">{path.name}</span>
                    <!-- svelte-ignore a11y_click_events_have_key_events -->
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <span
                        data-visibility-toggle="true"
                        class="shrink-0 mr-2 text-muted-foreground hover:text-foreground {path.hidden
                            ? ''
                            : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100'}"
                        onclick={(e) => {
                            e.stopPropagation();
                            library.setSavedPathHidden(path.id, !path.hidden);
                        }}
                    >
                        {#if path.hidden}
                            <EyeOff size="12" class="inline" />
                        {:else}
                            <Eye size="12" class="inline" />
                        {/if}
                    </span>
                </span>
            </Button>
        </ContextMenu.Trigger>
        <ContextMenu.Content>
            <ContextMenu.Item
                onclick={() => {
                    librarySelection.selectOnly(currentRef);
                    focusLibraryRef(currentRef);
                }}
            >
                <Maximize size="16" />
                Center
                <Shortcut key="⏎" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item onclick={() => (renamePathOpen = true)}>
                <Pencil size="16" />
                Rename path
            </ContextMenu.Item>
            <ContextMenu.Item onclick={() => library.setSavedPathHidden(path.id, !path.hidden)}>
                {#if path.hidden}
                    <Eye size="16" />
                    Unhide path
                {:else}
                    <EyeOff size="16" />
                    Hide path
                {/if}
                <Shortcut key="H" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Sub>
                <ContextMenu.SubTrigger>
                    <FolderOpen size="16" />
                    Move to folder
                </ContextMenu.SubTrigger>
                <ContextMenu.SubContent>
                    <ContextMenu.Item onclick={() => library.moveSavedPathToFolder(path.id, null)}>
                        <House size="16" />
                        Library root
                    </ContextMenu.Item>
                    {#each libraryShared.allFolderTargets as target (target.id)}
                        <ContextMenu.Item
                            onclick={() => library.moveSavedPathToFolder(path.id, target.id)}
                        >
                            <Folder size="16" />
                            {target.name}
                        </ContextMenu.Item>
                    {/each}
                </ContextMenu.SubContent>
            </ContextMenu.Sub>
            <ContextMenu.Separator />
            <ContextMenu.Item onclick={selectAllVisibleLibraryRefs}>
                <FileStack size="16" />
                Select all
                <Shortcut key="A" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Separator />
            <ContextMenu.Item onclick={deleteContextSelection}>
                <Trash2 size="16" />
                Delete path
                <Shortcut key="⌫" ctrl={true} />
            </ContextMenu.Item>
        </ContextMenu.Content>
    </ContextMenu.Root>
{:else if location}
    <LocationEditDialog
        bind:open={renameLocationOpen}
        title="Edit point of interest"
        initialName={getLocationName(location)}
        initialDesc={location.waypoint.desc ?? ''}
        initialCoordinates={`${location.waypoint.attributes.lat.toFixed(6)}, ${location.waypoint.attributes.lon.toFixed(6)}`}
        initialSym={location.waypoint.sym ?? ''}
        initialLink={location.waypoint.link?.attributes?.href ?? ''}
        initialImage={location.image ?? ''}
        onSave={(values) =>
            library.updateLocationDetails(location.id, {
                name: values.name,
                desc: values.desc,
                coordinates: { lat: values.latitude, lon: values.longitude },
                sym: values.sym,
                link: values.link,
                image: values.image,
            })}
        onDelete={() => library.deleteLocation(location.id)}
    />
    <ContextMenu.Root onOpenChange={(open) => open && selectForContextMenu()}>
        <ContextMenu.Trigger class="grow truncate">
            <Button
                variant="ghost"
                data-library-ref={currentRef}
                class="group relative w-full h-fit justify-start pl-2 pr-0 py-1 overflow-hidden focus-visible:ring-0 focus-visible:ring-offset-0 {isSelected
                    ? 'bg-[var(--selection)]'
                    : ''} {activeDropPosition === 'before'
                    ? 'shadow-[inset_0_2px_0_0_var(--color-primary)]'
                    : ''} {activeDropPosition === 'after'
                    ? 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
                    : ''}"
                onclick={handleSelect}
                ondblclick={() => {
                    const mapInstance = $map;
                    if (mapInstance && location) {
                        mapInstance.easeTo({
                            center: [
                                location.waypoint.attributes.lon,
                                location.waypoint.attributes.lat,
                            ],
                            zoom: Math.max(mapInstance.getZoom(), 14),
                            duration: 700,
                        });
                    }
                }}
                oncontextmenu={handleContextMenu}
                draggable="true"
                ondragstart={handleDragStart}
                ondragend={handleDragEnd}
                ondragover={handleDragOver}
                ondrop={handleDrop}
            >
                <span
                    class="w-full flex items-center gap-2 text-left truncate {location.hidden
                        ? 'text-muted-foreground'
                        : ''}"
                >
                    {#if locationColor}
                        <span class="shrink-0" style:color={locationColor}>
                            <MapPin size="16" />
                        </span>
                    {:else}
                        <MapPin size="16" class="shrink-0 text-sky-600" />
                    {/if}
                    <span class="grow truncate">{getLocationName(location)}</span>
                    {#if location.linkedFileIds.length > 0}
                        <span class="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Link2 size="12" class="shrink-0" />
                            {location.linkedFileIds.length}
                        </span>
                    {/if}
                    <!-- svelte-ignore a11y_click_events_have_key_events -->
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <span
                        data-visibility-toggle="true"
                        class="shrink-0 mr-2 text-muted-foreground hover:text-foreground {location.hidden
                            ? ''
                            : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100'}"
                        onclick={(e) => {
                            e.stopPropagation();
                            library.setLocationHidden(location.id, !location.hidden);
                        }}
                    >
                        {#if location.hidden}
                            <EyeOff size="12" class="inline" />
                        {:else}
                            <Eye size="12" class="inline" />
                        {/if}
                    </span>
                </span>
            </Button>
        </ContextMenu.Trigger>
        <ContextMenu.Content>
            <ContextMenu.Item
                onclick={() => {
                    librarySelection.selectOnly(currentRef);
                    focusLibraryRef(currentRef);
                }}
            >
                <Maximize size="16" />
                Center
                <Shortcut key="⏎" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item onclick={() => (renameLocationOpen = true)}>
                <Pencil size="16" />
                Edit point of interest
            </ContextMenu.Item>
            <ContextMenu.Item
                onclick={() => library.setLocationHidden(location.id, !location.hidden)}
            >
                {#if location.hidden}
                    <Eye size="16" />
                    Unhide point of interest
                {:else}
                    <EyeOff size="16" />
                    Hide point of interest
                {/if}
                <Shortcut key="H" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Sub>
                <ContextMenu.SubTrigger>
                    <Link2 size="16" />
                    Link to route
                </ContextMenu.SubTrigger>
                <ContextMenu.SubContent>
                    {#if libraryShared.availableFiles.length === 0}
                        <ContextMenu.Item disabled={true}>No routes yet</ContextMenu.Item>
                    {:else}
                        {#each libraryShared.availableFiles as fileEntry (fileEntry.id)}
                            <ContextMenu.Item
                                onclick={() =>
                                    library.toggleLocationFileLink(location.id, fileEntry.id)}
                            >
                                {#if location.linkedFileIds.includes(fileEntry.id)}
                                    <Check size="16" />
                                {:else}
                                    <Link2 size="16" />
                                {/if}
                                {fileEntry.name}
                            </ContextMenu.Item>
                        {/each}
                    {/if}
                </ContextMenu.SubContent>
            </ContextMenu.Sub>
            <ContextMenu.Sub>
                <ContextMenu.SubTrigger>
                    <FolderOpen size="16" />
                    Move to folder
                </ContextMenu.SubTrigger>
                <ContextMenu.SubContent>
                    <ContextMenu.Item
                        onclick={() => library.moveLocationToFolder(location.id, null)}
                    >
                        <House size="16" />
                        Library root
                    </ContextMenu.Item>
                    {#each libraryShared.allFolderTargets as target (target.id)}
                        <ContextMenu.Item
                            onclick={() => library.moveLocationToFolder(location.id, target.id)}
                        >
                            <Folder size="16" />
                            {target.name}
                        </ContextMenu.Item>
                    {/each}
                </ContextMenu.SubContent>
            </ContextMenu.Sub>
            <ContextMenu.Separator />
            <ContextMenu.Item onclick={selectAllVisibleLibraryRefs}>
                <FileStack size="16" />
                Select all
                <Shortcut key="A" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item onclick={() => location && library.duplicateLocation(location.id)}>
                <Copy size="16" />
                Duplicate
                <Shortcut key="D" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item
                onclick={() => {
                    if (location) {
                        libraryCopied.set([currentRef]);
                        libraryCut.set(false);
                    }
                }}
            >
                <ClipboardCopy size="16" />
                Copy
                <Shortcut key="C" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item
                onclick={() => {
                    if (location) {
                        libraryCopied.set([currentRef]);
                        libraryCut.set(true);
                    }
                }}
            >
                <Scissors size="16" />
                Cut
                <Shortcut key="X" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item
                disabled={$libraryCopied === undefined || $libraryCopied.length === 0}
                onclick={() => {
                    const copied = $libraryCopied;
                    if (copied && copied.length > 0) {
                        library.pasteLibraryLocations(copied, currentRef, $libraryCut);
                        if ($libraryCut) libraryCopied.set(undefined);
                        libraryCut.set(false);
                    }
                }}
            >
                <ClipboardPaste size="16" />
                Paste
                <Shortcut key="V" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Separator />
            <ContextMenu.Item onclick={deleteContextSelection}>
                <Trash2 size="16" />
                Delete point of interest
                <Shortcut key="⌫" ctrl={true} />
            </ContextMenu.Item>
        </ContextMenu.Content>
    </ContextMenu.Root>
{/if}
