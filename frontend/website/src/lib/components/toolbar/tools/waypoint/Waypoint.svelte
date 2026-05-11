<script lang="ts">
    import { Input } from '$lib/components/ui/input';
    import { Label } from '$lib/components/ui/label/index.js';
    import { Button } from '$lib/components/ui/button';
    import { ListWaypointItem } from '$lib/components/file-list/file-list';
    import { onDestroy, onMount, untrack } from 'svelte';
    import { Check, MapPin, Pencil } from '@lucide/svelte';
    import { selectedWaypoint } from './waypoint';
    import { fileActions } from '$lib/logic/file-actions';
    import { map } from '$lib/components/map/map';
    import { mapCursor, MapCursorState } from '$lib/logic/map-cursor';
    import maplibregl from 'maplibre-gl';
    import { getSvgForSymbol } from '$lib/components/map/gpx-layer/gpx-layer';
    import LocationEditDialog from '$lib/components/file-list/LocationEditDialog.svelte';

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

    /** Parse a pasted coordinate string into {lat, lon} or null. */
    function parseCoordinates(input: string): { lat: number; lon: number } | null {
        const s = input.trim();
        if (!s) return null;

        function dms(deg: number, min: number, sec: number, dir: string): number {
            const v = deg + min / 60 + sec / 3600;
            return dir === 'S' || dir === 'W' ? -v : v;
        }

        function validLatLon(lat: number, lon: number) {
            return (
                Number.isFinite(lat) &&
                Number.isFinite(lon) &&
                lat >= -90 &&
                lat <= 90 &&
                lon >= -180 &&
                lon <= 180
            );
        }

        // DMS: 59°7'22.56"N, 18°3'56.16"E  (also handles no decimal in seconds)
        const dmsRe =
            /(\d+)[°d]\s*(\d+)[''′]\s*(\d+(?:[.,]\d+)?)["""″]\s*([NSns])[,;\s]+(\d+)[°d]\s*(\d+)[''′]\s*(\d+(?:[.,]\d+)?)["""″]\s*([EWew])/i;
        const dmsMatch = s.match(dmsRe);
        if (dmsMatch) {
            const lat = dms(
                +dmsMatch[1],
                +dmsMatch[2],
                +dmsMatch[3].replace(',', '.'),
                dmsMatch[4].toUpperCase()
            );
            const lon = dms(
                +dmsMatch[5],
                +dmsMatch[6],
                +dmsMatch[7].replace(',', '.'),
                dmsMatch[8].toUpperCase()
            );
            if (validLatLon(lat, lon)) return { lat, lon };
        }

        // DM (degrees + decimal minutes): 59°7.376'N 18°3.936'E
        const dmRe =
            /(\d+)[°d]\s*(\d+(?:[.,]\d+)?)[''′]\s*([NSns])[,;\s]+(\d+)[°d]\s*(\d+(?:[.,]\d+)?)[''′]\s*([EWew])/i;
        const dmMatch = s.match(dmRe);
        if (dmMatch) {
            const lat = dms(
                +dmMatch[1],
                +dmMatch[2].replace(',', '.'),
                0,
                dmMatch[3].toUpperCase()
            );
            const lon = dms(
                +dmMatch[4],
                +dmMatch[5].replace(',', '.'),
                0,
                dmMatch[6].toUpperCase()
            );
            if (validLatLon(lat, lon)) return { lat, lon };
        }

        // Decimal degrees with optional direction: "59.1234 N, 18.5678 E" or "N59.1234, E18.5678"
        const decDirRe =
            /([NSns]?)\s*([-+]?\d+(?:[.,]\d+)?)\s*°?\s*([NSns]?)\s*[,;\s]+\s*([EWew]?)\s*([-+]?\d+(?:[.,]\d+)?)\s*°?\s*([EWew]?)/i;
        const decDirMatch = s.match(decDirRe);
        if (decDirMatch) {
            const latDir = (decDirMatch[1] || decDirMatch[3] || '').toUpperCase();
            const lonDir = (decDirMatch[4] || decDirMatch[6] || '').toUpperCase();
            let lat = +decDirMatch[2].replace(',', '.');
            let lon = +decDirMatch[5].replace(',', '.');
            if (latDir === 'S') lat = -Math.abs(lat);
            if (lonDir === 'W') lon = -Math.abs(lon);
            if (validLatLon(lat, lon)) return { lat, lon };
        }

        // Plain two numbers: "59.1234, 18.5678" or "59.1234 18.5678"
        const parts = s.replace(/[,;]/, ' ').trim().split(/\s+/);
        if (parts.length >= 2) {
            const lat = parseFloat(parts[0].replace(',', '.'));
            const lon = parseFloat(parts[1].replace(',', '.'));
            if (validLatLon(lat, lon)) return { lat, lon };
        }

        return null;
    }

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
