<script lang="ts">
    import { Input } from '#lib/components/ui/input/index.js';
    import { Label } from '#lib/components/ui/label/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { ListWaypointItem } from '#lib/components/file-list/file-list.js';
    import { onDestroy, onMount, untrack } from 'svelte';
    import { Check, MapPin, Pencil } from '@lucide/svelte';
    import { selectedWaypoint } from './waypoint';
    import { fileActions } from '#lib/logic/file-actions.js';
    import { map } from '#lib/components/map/map.js';
    import { mapCursor, MapCursorState } from '#lib/logic/map-cursor.js';
    import * as maplibregl from 'maplibre-gl';
    import { getSvgForSymbol } from '#lib/components/map/gpx-layer/gpx-layer.js';
    import LocationEditDialog from '#lib/components/file-list/LocationEditDialog.svelte';
    import { parseCoordinates } from '#lib/coordinates.js';

    let props: {
        class?: string;
    } = $props();

    let coordinateInput = $state('');
    let longitude = $state(0);
    let latitude = $state(0);
    let hasLocation = $derived(latitude !== 0 || longitude !== 0);
    let parseError = $state(false);

    // Dialog state for step 2 (details)
    let editDialogOpen = $state(false);
    let dialogName = $state('');
    let dialogDesc = $state('');
    let dialogSym = $state('');
    let dialogLink = $state('');
    let dialogImage = $state('');

    let marker: maplibregl.Marker | null = null;

    function applyCoordinateInput() {
        if (!coordinateInput.trim()) {
            parseError = false;
            return false;
        }

        const parsed = parseCoordinates(coordinateInput);
        if (parsed) {
            parseError = false;
            latitude = parseFloat(parsed.lat.toFixed(6));
            longitude = parseFloat(parsed.lon.toFixed(6));
            coordinateInput = `${latitude}, ${longitude}`;
            return true;
        } else {
            parseError = true;
            return false;
        }
    }

    function submitCoordinateInput() {
        const didParse = applyCoordinateInput();
        if (didParse && !$selectedWaypoint) {
            openEditDialogWithCurrentValues();
        }
    }

    function openEditDialogWithCurrentValues() {
        if ($selectedWaypoint) {
            const wpt = $selectedWaypoint[0];
            dialogName = wpt.name ?? '';
            dialogDesc = wpt.desc ?? '';
            if (wpt.cmt !== undefined && wpt.cmt !== wpt.desc) {
                dialogDesc += (dialogDesc ? '\n\n' : '') + wpt.cmt;
            }
            dialogSym = wpt.sym ?? '';
            dialogLink = wpt.link?.attributes?.href ?? '';
        } else {
            dialogName = '';
            dialogDesc = '';
            dialogSym = '';
            dialogLink = '';
            dialogImage = '';
        }
        editDialogOpen = true;
    }

    function handleDialogSave(values: {
        name: string;
        desc: string;
        coordinates: string;
        latitude: number;
        longitude: number;
        sym: string;
        link: string;
        image: string;
    }) {
        coordinateInput = values.coordinates;
        latitude = values.latitude;
        longitude = values.longitude;

        fileActions.addOrUpdateWaypoint(
            {
                attributes: { lat: values.latitude, lon: values.longitude },
                name: values.name.length > 0 ? values.name : undefined,
                desc: values.desc.length > 0 ? values.desc : undefined,
                cmt: values.desc.length > 0 ? values.desc : undefined,
                link: values.link.length > 0 ? { attributes: { href: values.link } } : undefined,
                sym: values.sym.length > 0 ? values.sym : undefined,
            },
            selectedWaypoint.wpt && selectedWaypoint.fileId
                ? new ListWaypointItem(selectedWaypoint.fileId, selectedWaypoint.wpt._data.index)
                : undefined
        );
        reset();
    }

    function reset() {
        if ($selectedWaypoint) {
            selectedWaypoint.reset();
        } else {
            latitude = 0;
            longitude = 0;
            coordinateInput = '';
            parseError = false;
        }
    }

    $effect(() => {
        if ($selectedWaypoint) {
            const wpt = $selectedWaypoint[0];
            untrack(() => {
                latitude = parseFloat(wpt.getLongitude().toFixed(6));
                longitude = parseFloat(wpt.getLongitude().toFixed(6));
                // Show current coords in field
                const lat = parseFloat(wpt.getLatitude().toFixed(6));
                const lon = parseFloat(wpt.getLongitude().toFixed(6));
                coordinateInput = `${lat}, ${lon}`;
                latitude = lat;
                longitude = lon;
                parseError = false;
            });
        } else {
            untrack(() => {
                latitude = 0;
                longitude = 0;
                coordinateInput = '';
                parseError = false;
            });
        }
    });

    function onMapClick(e: any) {
        const lat = parseFloat(e.lngLat.lat.toFixed(6));
        const lon = parseFloat(e.lngLat.lng.toFixed(6));
        latitude = lat;
        longitude = lon;
        coordinateInput = `${lat}, ${lon}`;
        parseError = false;
        if (!$selectedWaypoint) {
            // Step 2: open details dialog for new POI
            openEditDialogWithCurrentValues();
        }
    }

    $effect(() => {
        if ($selectedWaypoint) {
            if (marker) {
                marker.remove();
                marker = null;
            }
        } else if (hasLocation) {
            if ($map) {
                if (marker) {
                    marker.setLngLat([longitude, latitude]);
                } else {
                    const element = document.createElement('div');
                    element.classList.add('w-8', 'h-8');
                    element.innerHTML = getSvgForSymbol(undefined);
                    marker = new maplibregl.Marker({ element, anchor: 'bottom' })
                        .setLngLat([longitude, latitude])
                        .addTo($map);
                }
            }
        } else {
            if (marker) {
                marker.remove();
                marker = null;
            }
        }
    });

    onMount(() => {
        if ($map) {
            $map.on('click', onMapClick);
            mapCursor.notify(MapCursorState.TOOL_WITH_CROSSHAIR, true);
        }
    });

    onDestroy(() => {
        if ($map) {
            $map.off('click', onMapClick);
            mapCursor.notify(MapCursorState.TOOL_WITH_CROSSHAIR, false);
        }
        if (marker) {
            marker.remove();
            marker = null;
        }
    });
</script>

<LocationEditDialog
    bind:open={editDialogOpen}
    title={$selectedWaypoint ? 'Edit point of interest' : 'Create point of interest'}
    initialName={dialogName}
    initialDesc={dialogDesc}
    initialCoordinates={coordinateInput}
    initialSym={dialogSym}
    initialLink={dialogLink}
    initialImage={dialogImage}
    onSave={handleDialogSave}
/>

<div class="flex flex-col gap-3 w-full max-w-96 {props.class ?? ''}">
    <div class="flex flex-col gap-1.5">
        <Label for="coordinates">Create waypoint</Label>
        <div class="flex flex-row gap-2">
            <Input
                id="coordinates"
                bind:value={coordinateInput}
                placeholder="59.331, 18.065"
                class="h-8 font-mono text-xs {parseError ? 'border-destructive' : ''}"
                onkeydown={(e) => {
                    if (e.key === 'Enter') {
                        submitCoordinateInput();
                    }
                }}
                onblur={applyCoordinateInput}
            />
            <Button
                variant="outline"
                size="icon-sm"
                class="shrink-0"
                aria-label="Submit coordinates"
                onclick={submitCoordinateInput}
            >
                <Check size="16" class="shrink-0" />
            </Button>
        </div>
        {#if parseError}
            <p class="text-xs text-destructive">Could not parse coordinates</p>
        {/if}
        {#if !$selectedWaypoint}
            <p class="text-xs text-muted-foreground">
                <MapPin size="12" class="inline-block mb-0.5" />
                Click on the map or enter coordinates
            </p>
        {/if}
    </div>

    {#if $selectedWaypoint}
        <Button variant="outline" class="w-full" onclick={openEditDialogWithCurrentValues}>
            <Pencil size="16" class="shrink-0" />
            Edit details
        </Button>
    {/if}
</div>
