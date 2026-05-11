<script lang="ts">
    import { tick } from 'svelte';
    import * as ContextMenu from '$lib/components/ui/context-menu';
    import Shortcut from '$lib/components/Shortcut.svelte';
    import LocationEditDialog from '$lib/components/file-list/LocationEditDialog.svelte';
    import {
        library,
        getLocationName,
        getFolderMoveTargets,
        getLocationIdFromRef,
        isLocationRef,
    } from '$lib/logic/library';
    import {
        librarySelection,
        libraryCopied,
        libraryCut,
        getVisibleLibraryRefs,
    } from '$lib/components/file-list/library-selection';
    import { map } from '$lib/components/map/map';
    import { mapLocationContextMenuRequest } from '$lib/stores/map-location-context-menu.svelte';
    import {
        Maximize,
        Pencil,
        Eye,
        EyeOff,
        Link2,
        FolderOpen,
        House,
        Folder,
        FileStack,
        Copy,
        ClipboardCopy,
        ClipboardPaste,
        Scissors,
        Trash2,
        Check,
    } from '@lucide/svelte';
    import { fileStateCollection } from '$lib/logic/file-state';

    let triggerEl: HTMLElement | undefined = $state();
    let locationId: string | null = $state(null);
    let x = $state(0);
    let y = $state(0);
    let editOpen = $state(false);

    $effect(() => {
        const req = mapLocationContextMenuRequest.locationId;
        if (!req) return;
        locationId = req;
        x = mapLocationContextMenuRequest.x;
        y = mapLocationContextMenuRequest.y;
        mapLocationContextMenuRequest.locationId = null;
        tick().then(() => {
            triggerEl?.dispatchEvent(
                new MouseEvent('contextmenu', {
                    bubbles: true,
                    cancelable: true,
                    clientX: x,
                    clientY: y,
                })
            );
        });
    });

    let location = $derived(locationId ? $library.locations[locationId] : undefined);
    let currentRef = $derived(locationId ? (`location:${locationId}` as const) : undefined);
    let folderTargets = $derived(getFolderMoveTargets($library));
    let availableFiles = $derived(
        Array.from($fileStateCollection.entries())
            .flatMap(([id, state]) =>
                state.file ? [{ id, name: state.file.metadata.name ?? 'Route' }] : []
            )
            .sort((a, b) => a.name.localeCompare(b.name))
    );

    function selectForContextMenu() {
        if (!currentRef) return;
        if (!$librarySelection.selectedRefs.includes(currentRef)) {
            librarySelection.selectOnly(currentRef);
        }
    }

    function deleteContextSelection() {
        if (!currentRef) return;
        const selectedRefs = $librarySelection.selectedRefs;
        if (selectedRefs.includes(currentRef)) {
            library.deleteRefs(selectedRefs);
        } else {
            library.deleteRefs([currentRef]);
        }
        librarySelection.clear();
    }

    function selectAllVisibleLibraryRefs() {
        const allRefs = getVisibleLibraryRefs();
        if (allRefs.length === 0) return;
        librarySelection.selectOnly(allRefs[0]);
        if (allRefs.length > 1) {
            librarySelection.selectRange(allRefs[allRefs.length - 1], allRefs);
        }
    }

    function centerOnLocation() {
        if (!location || !currentRef) return;
        librarySelection.selectOnly(currentRef);
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.fitBounds(
                [
                    [location.waypoint.attributes.lon, location.waypoint.attributes.lat],
                    [location.waypoint.attributes.lon, location.waypoint.attributes.lat],
                ],
                { padding: 80, easing: () => 1, maxZoom: 15 }
            );
        }
    }
</script>

{#if locationId && location}
    <LocationEditDialog
        bind:open={editOpen}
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
        <ContextMenu.Trigger>
            <div
                bind:this={triggerEl}
                style="position:fixed;left:{x}px;top:{y}px;width:0;height:0;pointer-events:none;"
            ></div>
        </ContextMenu.Trigger>
        <ContextMenu.Content>
            <ContextMenu.Item onclick={centerOnLocation}>
                <Maximize size="16" />
                Center
                <Shortcut key="⏎" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item onclick={() => (editOpen = true)}>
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
                    {#each folderTargets as target (target.id)}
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
            <ContextMenu.Item onclick={() => locationId && library.duplicateLocation(locationId)}>
                <Copy size="16" />
                Duplicate
                <Shortcut key="D" ctrl={true} />
            </ContextMenu.Item>
            <ContextMenu.Item
                onclick={() => {
                    if (currentRef) {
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
                    if (currentRef) {
                        libraryCopied.set([currentRef]);
                        libraryCut.set(true);
                    }
                }}
            >
                <Scissors size="16" />
                Cut
                <Shortcut key="X" ctrl={true} />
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
