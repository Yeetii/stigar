<script lang="ts">
    import { Button } from '$lib/components/ui/button';
    import * as ContextMenu from '$lib/components/ui/context-menu';
    import Shortcut from '$lib/components/Shortcut.svelte';
    import { CollapsibleTreeNode } from '$lib/components/collapsible-tree';
    import FileListNode from '$lib/components/file-list/FileListNode.svelte';
    import LibraryNameDialog from '$lib/components/file-list/LibraryNameDialog.svelte';
    import LocationEditDialog from '$lib/components/file-list/LocationEditDialog.svelte';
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
    } from '$lib/logic/library';
    import { fileStateCollection } from '$lib/logic/file-state';
    import type { GPXFile } from 'gpx';
    import { ListFileItem } from '$lib/components/file-list/file-list';
    import { map } from '$lib/components/map/map';
    import { selection } from '$lib/logic/selection';
    import { boundsManager } from '$lib/logic/bounds';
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
        Trash2,
    } from '@lucide/svelte';
    import LibraryTreeNode from './LibraryTreeNode.svelte';
    import {
        clearLibraryDndState,
        libraryDragRefs,
        libraryDropTarget,
        type LibraryDropPosition,
    } from '$lib/components/file-list/library-dnd';
    import {
        getVisibleLibraryRefs,
        librarySelection,
    } from '$lib/components/file-list/library-selection';
    import {
        routeTypeFilter,
        shouldShowLibraryRefForRouteTypeFilter,
    } from '$lib/logic/route-type-filter';
    import { editLocation } from '$lib/components/file-list/edit-location-signal.svelte';

    let { refId }: { refId: string } = $props();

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
    let folderTargets = $derived(getFolderMoveTargets($library, folderId));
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
    let availableFiles = $derived(
        Array.from($fileStateCollection.entries())
            .flatMap(([id, state]) =>
                state.file ? [{ id, name: state.file.metadata.name ?? 'Route' }] : []
            )
            .sort((left, right) => left.name.localeCompare(right.name))
    );
    let activeDropPosition = $derived(
        $libraryDropTarget?.refId === currentRef ? $libraryDropTarget.position : null
    );
    let isSelected = $derived($librarySelection.selectedRefs.includes(currentRef));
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

    function selectAllVisibleLibraryRefs() {
        const allRefs = getVisibleLibraryRefs();
        if (allRefs.length === 0) {
            return;
        }

        librarySelection.selectOnly(allRefs[0]);
        if (allRefs.length > 1) {
            librarySelection.selectRange(allRefs[allRefs.length - 1], allRefs);
        }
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
        if (!folder || !folderColorInput) {
            return;
        }

        folderColorInput.value = folder.color ?? '#0ea5e9';
        folderColorInput.click();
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
        if ($libraryDragRefs.length === 0 || $libraryDragRefs.includes(currentRef)) {
            return;
        }

        event.preventDefault();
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

    function handleDrop(event: DragEvent) {
        event.preventDefault();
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
    <input
        bind:this={folderColorInput}
        type="color"
        class="pointer-events-none absolute h-0 w-0 opacity-0"
        tabindex="-1"
        aria-hidden="true"
        value={folder.color ?? '#0ea5e9'}
        onchange={(event) =>
            library.setFolderColor(folder.id, (event.currentTarget as HTMLInputElement).value)}
    />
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
                <ContextMenu.Trigger class="grow truncate">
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
                            <span class="shrink-0" style:color={folder.color}>
                                <FolderOpen size="16" class="text-muted-foreground" />
                            </span>
                        {:else}
                            <span class="shrink-0" style:color={folder.color}>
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
                                : 'opacity-0 group-hover:opacity-100'}"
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
                        onclick={() => library.setFolderColor(folder.id, undefined)}
                        disabled={!folder.color}
                    >
                        <PaintBucket size="16" />
                        Clear folder color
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
                            : 'opacity-0 group-hover:opacity-100'}"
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
            <ContextMenu.Item onclick={selectAllVisibleLibraryRefs}>
                <FileStack size="16" />
                Select all
                <Shortcut key="A" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item
                onclick={() => {
                    librarySelection.selectOnly(currentRef);
                    const mapInstance = $map;
                    if (mapInstance) {
                        const coordinates =
                            path.geometry.type === 'LineString'
                                ? path.geometry.coordinates
                                : path.geometry.coordinates.flat();
                        if (coordinates.length > 0) {
                            import('maplibre-gl').then(({ default: maplibregl }) => {
                                const bounds = new maplibregl.LngLatBounds();
                                coordinates.forEach((coordinate) =>
                                    bounds.extend(coordinate as [number, number])
                                );
                                if (!bounds.isEmpty()) {
                                    mapInstance.fitBounds(bounds, {
                                        padding: 80,
                                        easing: () => 1,
                                        maxZoom: 15,
                                    });
                                }
                            });
                        }
                    }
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
                    {#each getFolderMoveTargets($library) as target (target.id)}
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
        initialSym={location.waypoint.sym ?? ''}
        initialLink={location.waypoint.link?.attributes?.href ?? ''}
        initialImage={location.image ?? ''}
        onSave={(values) =>
            library.updateLocationDetails(location.id, {
                name: values.name,
                desc: values.desc,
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
                            : 'opacity-0 group-hover:opacity-100'}"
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
            <ContextMenu.Item onclick={selectAllVisibleLibraryRefs}>
                <FileStack size="16" />
                Select all
                <Shortcut key="A" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item
                onclick={() => {
                    librarySelection.selectOnly(currentRef);
                    const mapInstance = $map;
                    if (mapInstance) {
                        mapInstance.fitBounds(
                            [
                                [
                                    location.waypoint.attributes.lon,
                                    location.waypoint.attributes.lat,
                                ],
                                [
                                    location.waypoint.attributes.lon,
                                    location.waypoint.attributes.lat,
                                ],
                            ],
                            {
                                padding: 80,
                                easing: () => 1,
                                maxZoom: 15,
                            }
                        );
                    }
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
                    {#if availableFiles.length === 0}
                        <ContextMenu.Item disabled={true}>No routes yet</ContextMenu.Item>
                    {:else}
                        {#each availableFiles as fileEntry (fileEntry.id)}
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
                    {#each getFolderMoveTargets($library) as target (target.id)}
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
            <ContextMenu.Item onclick={deleteContextSelection}>
                <Trash2 size="16" />
                Delete point of interest
                <Shortcut key="⌫" ctrl={true} />
            </ContextMenu.Item>
        </ContextMenu.Content>
    </ContextMenu.Root>
{/if}
