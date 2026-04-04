<script lang="ts">
    import { Button } from '$lib/components/ui/button';
    import * as ContextMenu from '$lib/components/ui/context-menu';
    import { CollapsibleTreeNode } from '$lib/components/collapsible-tree';
    import FileListNode from '$lib/components/file-list/FileListNode.svelte';
    import LibraryNameDialog from '$lib/components/file-list/LibraryNameDialog.svelte';
    import {
        getChildren,
        getFileIdFromRef,
        getFolderIdFromRef,
        getFolderMoveTargets,
        getParentFolderId,
        getPathIdFromRef,
        isFileRef,
        isFolderHidden,
        isFolderRef,
        isPathRef,
        type LibraryRef,
        library,
    } from '$lib/logic/library';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { ListFileItem } from '$lib/components/file-list/file-list';
    import {
        Folder,
        FolderOpen,
        FolderPlus,
        Heart,
        CircleOff,
        Eye,
        EyeOff,
        House,
        Pencil,
        Trash2,
    } from '@lucide/svelte';
    import LibraryTreeNode from './LibraryTreeNode.svelte';
    import {
        clearLibraryDndState,
        libraryDragRef,
        libraryDropTarget,
        type LibraryDropPosition,
    } from '$lib/components/file-list/library-dnd';

    let { refId }: { refId: string } = $props();

    let folderId = $derived(isFolderRef(refId) ? getFolderIdFromRef(refId) : undefined);
    let pathId = $derived(isPathRef(refId) ? getPathIdFromRef(refId) : undefined);
    let fileId = $derived(isFileRef(refId) ? getFileIdFromRef(refId) : undefined);
    let folder = $derived(folderId ? $library.folders[folderId] : undefined);
    let path = $derived(pathId ? $library.savedPaths[pathId] : undefined);
    let folderTargets = $derived(getFolderMoveTargets($library, folderId));
    let hiddenFolder = $derived(folderId ? isFolderHidden($library, folderId) : false);
    let currentRef = $derived(refId as LibraryRef);
    let renameFolderOpen = $state(false);
    let createChildFolderOpen = $state(false);
    let renamePathOpen = $state(false);
    let activeDropPosition = $derived(
        $libraryDropTarget?.refId === currentRef ? $libraryDropTarget.position : null
    );

    function handleDragStart(event: DragEvent) {
        libraryDragRef.set(currentRef);
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', currentRef);
        }
    }

    function handleDragEnd() {
        clearLibraryDndState();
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
        if (!$libraryDragRef || $libraryDragRef === currentRef) {
            return;
        }

        event.preventDefault();
        const target = event.currentTarget;
        if (!(target instanceof HTMLElement)) {
            return;
        }

        const rect = target.getBoundingClientRect();
        const relativeY = event.clientY - rect.top;
        const position =
            folder && relativeY > rect.height * 0.28 && relativeY < rect.height * 0.72
                ? 'inside'
                : relativeY < rect.height / 2
                  ? 'before'
                  : 'after';
        setDropPosition(position);
    }

    function handleDrop(event: DragEvent) {
        event.preventDefault();
        const draggedRef = $libraryDragRef;
        if (!draggedRef || draggedRef === currentRef) {
            clearLibraryDndState();
            return;
        }

        const position = activeDropPosition;
        if (position === 'inside' && folder) {
            library.moveRefToPosition(
                draggedRef,
                folder.id,
                getChildren($library, folder.id).length
            );
        } else if (position === 'before' || position === 'after') {
            const parentFolderId = getParentFolderId($library, currentRef) ?? null;
            const siblings = getChildren($library, parentFolderId);
            const targetIndex = siblings.indexOf(currentRef);
            if (targetIndex !== -1) {
                library.moveRefToPosition(
                    draggedRef,
                    parentFolderId,
                    targetIndex + (position === 'after' ? 1 : 0)
                );
            }
        }

        clearLibraryDndState();
    }
</script>

{#if fileId}
    {@const fileState = $fileStateCollection.get(fileId)}
    {#if fileState?.file}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            class="relative rounded-md {activeDropPosition === 'before'
                ? 'ring-2 ring-inset ring-primary'
                : ''} {activeDropPosition === 'after'
                ? 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
                : ''}"
            draggable="true"
            ondragstart={handleDragStart}
            ondragend={handleDragEnd}
            ondragover={handleDragOver}
            ondrop={handleDrop}
        >
            <FileListNode node={fileState.file} item={new ListFileItem(fileId)} />
        </div>
    {/if}
{:else if folder}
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
            <ContextMenu.Root>
                <ContextMenu.Trigger class="grow truncate">
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <div
                        class="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-(--selection) {activeDropPosition ===
                        'inside'
                            ? 'bg-primary/10 ring-1 ring-primary'
                            : ''} {activeDropPosition === 'before'
                            ? 'shadow-[inset_0_2px_0_0_var(--color-primary)]'
                            : ''} {activeDropPosition === 'after'
                            ? 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
                            : ''}"
                        draggable="true"
                        ondragstart={handleDragStart}
                        ondragend={handleDragEnd}
                        ondragover={handleDragOver}
                        ondrop={handleDrop}
                    >
                        {#if hiddenFolder}
                            <FolderOpen size="16" class="shrink-0 text-muted-foreground" />
                        {:else}
                            <Folder size="16" class="shrink-0" />
                        {/if}
                        <span
                            class="grow truncate text-left {hiddenFolder
                                ? 'text-muted-foreground'
                                : ''}"
                        >
                            {folder.name}
                        </span>
                        {#if hiddenFolder}
                            <EyeOff size="12" class="shrink-0 mr-1" />
                        {/if}
                    </div>
                </ContextMenu.Trigger>
                <ContextMenu.Content>
                    <ContextMenu.Item onclick={() => (createChildFolderOpen = true)}>
                        <FolderPlus size="16" />
                        New folder
                    </ContextMenu.Item>
                    <ContextMenu.Item onclick={() => (renameFolderOpen = true)}>
                        <Pencil size="16" />
                        Rename folder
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
                    <ContextMenu.Item onclick={() => library.deleteFolder(folder.id)}>
                        <Trash2 size="16" />
                        Delete folder
                    </ContextMenu.Item>
                </ContextMenu.Content>
            </ContextMenu.Root>
        {/snippet}
        {#snippet content()}
            <div class="ml-4">
                {#each getChildren($library, folder.id) as childRef (childRef)}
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
    <ContextMenu.Root>
        <ContextMenu.Trigger class="grow truncate">
            <Button
                variant="ghost"
                class="relative w-full h-fit justify-start px-2 py-1 overflow-hidden focus-visible:ring-0 focus-visible:ring-offset-0 {activeDropPosition ===
                'before'
                    ? 'shadow-[inset_0_2px_0_0_var(--color-primary)]'
                    : ''} {activeDropPosition === 'after'
                    ? 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
                    : ''}"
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
                    {#if path.hidden}
                        <EyeOff size="12" class="shrink-0 mr-1" />
                    {/if}
                </span>
            </Button>
        </ContextMenu.Trigger>
        <ContextMenu.Content>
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
            <ContextMenu.Item onclick={() => library.deleteSavedPath(path.id)}>
                <Trash2 size="16" />
                Delete path
            </ContextMenu.Item>
        </ContextMenu.Content>
    </ContextMenu.Root>
{/if}
