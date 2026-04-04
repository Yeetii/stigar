<script lang="ts">
    import { ScrollArea } from '$lib/components/ui/scroll-area/index';
    import * as ContextMenu from '$lib/components/ui/context-menu';
    import Shortcut from '$lib/components/Shortcut.svelte';
    import LibraryTreeNode from '$lib/components/file-list/LibraryTreeNode.svelte';
    import LibraryNameDialog from '$lib/components/file-list/LibraryNameDialog.svelte';
    import { CollapsibleTree } from '$lib/components/collapsible-tree';
    import { createFile } from '$lib/logic/file-actions';
    import { library, getChildren } from '$lib/logic/library';
    import { FolderPlus, Plus } from '@lucide/svelte';
    import { setContext } from 'svelte';
    import {
        clearLibraryDndState,
        libraryDragRef,
        libraryDropTarget,
    } from '$lib/components/file-list/library-dnd';

    let {
        class: className = '',
        style = '',
    }: {
        class?: string;
        style?: string;
    } = $props();

    setContext('orientation', 'vertical');
    setContext('recursive', true);

    let createFolderOpen = $state(false);

    function handleRootDragOver(event: DragEvent) {
        if (!$libraryDragRef) {
            return;
        }
        event.preventDefault();
        libraryDropTarget.set({
            refId: null,
            parentFolderId: null,
            position: 'root',
        });
    }

    function handleRootDrop(event: DragEvent) {
        event.preventDefault();
        if (!$libraryDragRef) {
            return;
        }
        const rootChildren = getChildren($library, null);
        library.moveRefToPosition($libraryDragRef, null, rootChildren.length);
        clearLibraryDndState();
    }
</script>

<ScrollArea class="shrink-0 p-0 pr-3 {className}" orientation="vertical" {style}>
    <LibraryNameDialog
        bind:open={createFolderOpen}
        title="Create folder"
        saveLabel="Create"
        onSave={(name) => library.createFolder(null, name)}
    />
    <CollapsibleTree side="left" defaultState="closed" slotInsideTrigger={false}>
        <ContextMenu.Root>
            <ContextMenu.Trigger class="block min-h-screen">
                <div class="flex flex-col py-1 pl-1 min-h-screen">
                    {#each getChildren($library, null) as refId (refId)}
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
                        {$libraryDragRef
                            ? 'Drop here to move to library root'
                            : 'Create folder or drop items here'}
                    </button>
                </div>
            </ContextMenu.Trigger>
            <ContextMenu.Content>
                <ContextMenu.Item onclick={createFile}>
                    <Plus size="16" />
                    New route
                    <Shortcut key="+" ctrl={true} />
                </ContextMenu.Item>
                <ContextMenu.Item onclick={() => (createFolderOpen = true)}>
                    <FolderPlus size="16" />
                    New folder
                </ContextMenu.Item>
            </ContextMenu.Content>
        </ContextMenu.Root>
    </CollapsibleTree>
</ScrollArea>
