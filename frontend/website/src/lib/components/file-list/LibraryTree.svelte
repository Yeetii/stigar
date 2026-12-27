<script lang="ts">
    import { ScrollArea } from '#lib/components/ui/scroll-area/index.js';
    import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
    import Shortcut from '#lib/components/Shortcut.svelte';
    import LibraryTreeNode from '#lib/components/file-list/LibraryTreeNode.svelte';
    import LibraryNameDialog from '#lib/components/file-list/LibraryNameDialog.svelte';
    import RouteTypeFilterButton from '#lib/components/file-list/RouteTypeFilterButton.svelte';
    import SyncStatusButton from '#lib/components/file-list/SyncStatusButton.svelte';
    import { CollapsibleTree } from '#lib/components/collapsible-tree/index.js';
    import { createFile, loadDroppedFiles } from '#lib/logic/file-actions.js';
    import { library, getChildren, getFolderMoveTargets } from '#lib/logic/library.js';
    import { map } from '#lib/components/map/map.js';
    import { FolderPlus, MapPin, Plus } from '@lucide/svelte';
    import { setContext } from 'svelte';
    import {
        clearLibraryDndState,
        libraryDragRefs,
        libraryDropTarget,
    } from '#lib/components/file-list/library-dnd.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import { selection } from '#lib/logic/selection.js';
    import {
        routeTypeFilter,
        shouldShowFileForRouteTypeFilter,
        shouldShowLibraryRefForRouteTypeFilter,
    } from '#lib/logic/route-type-filter.js';

    let {
        class: className = '',
        style = '',
    }: {
        class?: string;
        style?: string;
    } = $props();

    setContext('orientation', 'vertical');
    setContext('recursive', true);

    const availableFiles = $derived.by(() =>
        Array.from($fileStateCollection.entries())
            .flatMap(([id, state]) =>
                state.file ? [{ id, name: state.file.metadata.name ?? 'Route' }] : []
            )
            .sort((a, b) => a.name.localeCompare(b.name))
    );
    const allFolderTargets = $derived(getFolderMoveTargets($library));
    setContext('libraryTreeShared', {
        get availableFiles() {
            return availableFiles;
        },
        get allFolderTargets() {
            return allFolderTargets;
        },
    });

    let createFolderOpen = $state(false);
    const rootChildren = $derived.by(() =>
        getChildren($library, null).filter((refId) =>
            shouldShowLibraryRefForRouteTypeFilter(
                refId,
                $library,
                $fileStateCollection,
                $routeTypeFilter
            )
        )
    );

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

    function handleRootDragOver(event: DragEvent) {
        if ((event.dataTransfer?.files.length ?? 0) > 0) {
            event.preventDefault();
            return;
        }

        if ($libraryDragRefs.length === 0) {
            return;
        }
        event.preventDefault();
        libraryDropTarget.set({
            refId: null,
            parentFolderId: null,
            position: 'root',
        });
    }

    async function handleRootDrop(event: DragEvent) {
        event.preventDefault();
        if ((event.dataTransfer?.files.length ?? 0) > 0) {
            if (event.dataTransfer) {
                await loadDroppedFiles(event.dataTransfer);
            }
            clearLibraryDndState();
            return;
        }

        if ($libraryDragRefs.length === 0) {
            return;
        }
        const allRootChildren = getChildren($library, null);
        library.moveRefsToPosition($libraryDragRefs, null, allRootChildren.length);
        clearLibraryDndState();
    }

    $effect(() => {
        if ($routeTypeFilter.length === 0) {
            return;
        }

        const filteredFileIds = new Set<string>();

        $selection.forEach((item) => {
            const fileId = item.getFileId();
            if (!fileId || filteredFileIds.has(fileId)) {
                return;
            }

            const file = $fileStateCollection.get(fileId)?.file;
            if (file && !shouldShowFileForRouteTypeFilter(file, $routeTypeFilter)) {
                filteredFileIds.add(fileId);
            }
        });

        if (filteredFileIds.size === 0) {
            return;
        }

        selection.update(($selection) => {
            filteredFileIds.forEach((fileId) => {
                $selection.deleteChild(fileId);
            });
            return $selection;
        });
    });
</script>

<ScrollArea class="shrink-0 p-0 {className}" orientation="vertical" {style}>
    <LibraryNameDialog
        bind:open={createFolderOpen}
        title="Create folder"
        saveLabel="Create"
        onSave={(name) => library.createFolder(null, name)}
    />
    <div class="flex items-center justify-between gap-2 px-1 pt-1">
        <RouteTypeFilterButton />
        <SyncStatusButton />
    </div>
    <CollapsibleTree side="left" defaultState="closed" slotInsideTrigger={false}>
        <ContextMenu.Root>
            <ContextMenu.Trigger class="block select-none">
                <div class="flex flex-col py-1 pl-1">
                    {#each rootChildren as refId (refId)}
                        <LibraryTreeNode {refId} />
                    {/each}
                    <button
                        type="button"
                        class="mx-1 mt-2 rounded-md border border-dashed px-3 py-2 text-left text-sm text-muted-foreground transition {$libraryDropTarget?.position ===
                            'root' && $libraryDropTarget.parentFolderId === null
                            ? 'border-primary bg-primary/8 text-foreground'
                            : 'border-border/70 hover:border-primary/40'}"
                        ondragover={handleRootDragOver}
                        ondrop={handleRootDrop}
                        onclick={() => (createFolderOpen = true)}
                    >
                        {$libraryDragRefs.length > 0
                            ? 'Drop here to move to library root'
                            : 'Create folder or drop items here'}
                    </button>
                </div>
            </ContextMenu.Trigger>
            <ContextMenu.Content>
                <ContextMenu.Item onclick={createFile}>
                    <Plus size="16" />
                    New route
                    <Shortcut key="N" />
                </ContextMenu.Item>
                <ContextMenu.Item onclick={() => (createFolderOpen = true)}>
                    <FolderPlus size="16" />
                    New folder
                </ContextMenu.Item>
                <ContextMenu.Item onclick={() => createLocationAtMapCenter()}>
                    <MapPin size="16" />
                    New point of interest
                </ContextMenu.Item>
            </ContextMenu.Content>
        </ContextMenu.Root>
    </CollapsibleTree>
</ScrollArea>
