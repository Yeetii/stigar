<script lang="ts">
    import type { TrackPoint } from 'gpx';
    import { Button } from '#lib/components/ui/button/index.js';
    import CopyCoordinates from '#lib/components/map/gpx-layer/CopyCoordinates.svelte';
    import * as Card from '#lib/components/ui/card/index.js';
    import WithUnits from '#lib/components/WithUnits.svelte';
    import {
        Compass,
        Earth,
        MapPin,
        Mountain,
        Timer,
        Construction,
        BrickWall,
        Bike,
        RouteOff,
        LoaderCircle,
        RefreshCw,
    } from '@lucide/svelte';
    import { toast } from 'svelte-sonner';
    import { i18n } from '#lib/i18n.svelte.js';
    import type { PopupItem } from '#lib/components/map/map-popup.js';
    import { map } from '#lib/components/map/map.js';
    import { settings } from '#lib/logic/settings.js';
    import { runHighwayRefreshAction } from '#lib/components/map/highways-overlay/highway-refresh-action.js';
    import { fetchNearestTrail } from '#lib/components/map/trail-marking/trail-marking.js';
    import { trailMarkingPopup } from '#lib/components/map/gpx-layer/gpx-layer-popup.js';
    import { library, locationRef } from '#lib/logic/library.js';
    import { librarySelection } from '#lib/components/file-list/library-selection.js';
    import { hasTruthySnowmobileValue } from '#lib/snowmobile.js';
    import LocationEditDialog from '#lib/components/file-list/LocationEditDialog.svelte';

    let { trackpoint }: { trackpoint: PopupItem<TrackPoint> } = $props();
    let extensions = $derived(trackpoint.item.getExtensions());
    const { showHighwaysOverlay } = settings;

    let markingTrail = $state(false);
    let noTrailFound = $state(false);
    let createPoiOpen = $state(false);
    let refreshingHighways = $state(false);

    function formatRetryAfter(seconds: number): string {
        if (seconds < 60) {
            return `${seconds}s`;
        }
        return `${Math.ceil(seconds / 60)} min`;
    }

    async function refreshHighwaysHere() {
        const map_ = $map;
        if (!map_ || refreshingHighways) return;
        refreshingHighways = true;
        const toastId = toast.loading(i18n._('menu.refreshing_highways', 'Refreshing highways...'));
        try {
            const result = await runHighwayRefreshAction(map_);
            toast.dismiss(toastId);
            if (result.kind === 'refreshed') {
                const message =
                    result.refreshed === 1
                        ? i18n._('menu.highways_refreshed_one', 'Refreshed 1 highway tile')
                        : i18n
                              ._('menu.highways_refreshed', 'Refreshed {count} highway tiles')
                              .replace('{count}', String(result.refreshed));
                if (result.failed > 0) {
                    toast.warning(`${message} (${result.failed} failed)`);
                } else {
                    toast.success(message);
                }
            } else if (result.kind === 'rate-limited') {
                toast.warning(
                    i18n
                        ._(
                            'menu.highways_refresh_rate_limited',
                            'Highway refresh is rate limited. Try again in {time}.'
                        )
                        .replace('{time}', formatRetryAfter(result.retryAfterSeconds))
                );
            } else if (result.kind === 'unauthorized') {
                toast.error(
                    i18n._('menu.highways_refresh_sign_in', 'Sign in to refresh highway tiles.')
                );
            } else {
                toast.error(
                    i18n
                        ._('menu.highways_refresh_failed', 'Highway refresh failed: {message}')
                        .replace('{message}', result.message)
                );
            }
        } finally {
            refreshingHighways = false;
        }
    }

    async function markNearbyTrail() {
        markingTrail = true;
        noTrailFound = false;
        try {
            const trailItem = await fetchNearestTrail(
                trackpoint.item.getLatitude(),
                trackpoint.item.getLongitude()
            );
            if (trailItem) {
                trackpoint.hide?.();
                trailMarkingPopup?.setItem({ item: trailItem });
            } else {
                noTrailFound = true;
            }
        } catch {
            noTrailFound = true;
        } finally {
            markingTrail = false;
        }
    }
</script>

<Card.Root class="border-none shadow-md text-base p-2">
    <Card.Content class="flex flex-col p-0 text-xs gap-1">
        <div class="flex flex-row items-center gap-1">
            <Compass size="14" />
            {trackpoint.item.getLatitude().toFixed(3)}&deg; {trackpoint.item
                .getLongitude()
                .toFixed(3)}&deg;
        </div>
        {#if trackpoint.item.ele !== undefined}
            <div class="flex flex-row items-center gap-1">
                <Mountain size="14" />
                <WithUnits value={trackpoint.item.ele} type="elevation" />
            </div>
        {/if}
        {#if trackpoint.item.time}
            <div class="flex flex-row items-center gap-1">
                <Timer size="14" />
                {i18n.df.format(trackpoint.item.time)}
            </div>
        {/if}
        {#if extensions.highway}
            <div class="flex flex-row items-center gap-1">
                <Construction size="14" />
                {i18n._(`toolbar.routing.highway.${extensions.highway}`)}
                {#if extensions.sac_scale}
                    ({i18n._(`toolbar.routing.sac_scale.${extensions.sac_scale}`)})
                {/if}
            </div>
        {/if}
        {#if extensions.surface}
            <div class="flex flex-row items-center gap-1">
                <BrickWall size="14" />
                {i18n._(`toolbar.routing.surface.${extensions.surface}`)}
            </div>
        {/if}
        {#if hasTruthySnowmobileValue(extensions.snowmobile) && extensions.highway !== 'snowmobile'}
            <div class="flex flex-row items-center gap-1">
                <Construction size="14" />
                {i18n._('toolbar.routing.highway.snowmobile')}
            </div>
        {/if}
        {#if extensions.mtb_scale}
            <div class="flex flex-row items-center gap-1">
                <Bike size="14" />
                {i18n._('toolbar.routing.mtb_scale')}: {extensions.mtb_scale}
            </div>
        {/if}
        <CopyCoordinates
            coordinates={trackpoint.item.attributes}
            onCopy={() => trackpoint.hide?.()}
            class="mt-0.5"
        />
        {#if trackpoint.fileId === undefined}
            <Button
                size="sm"
                variant="outline"
                class="justify-start"
                onclick={() => (createPoiOpen = true)}
            >
                <MapPin size="14" />
                Create POI
            </Button>
            <Button
                size="sm"
                variant="outline"
                class="justify-start"
                onclick={markNearbyTrail}
                disabled={markingTrail}
            >
                {#if markingTrail}
                    <LoaderCircle size="14" class="animate-spin" />
                {:else}
                    <RouteOff size="14" />
                {/if}
                {noTrailFound ? 'No trail found nearby' : 'Mark Nearby Trail'}
            </Button>
            {#if $showHighwaysOverlay}
                <Button
                    size="sm"
                    variant="outline"
                    class="justify-start"
                    onclick={refreshHighwaysHere}
                    disabled={refreshingHighways}
                >
                    <RefreshCw size="14" class={refreshingHighways ? 'animate-spin' : ''} />
                    {i18n._('menu.refresh_highways_here', 'Refresh highways here')}
                </Button>
            {/if}
            <Button
                size="sm"
                variant="outline"
                class="justify-start"
                href={`https://www.openstreetmap.org/edit?#map=${(($map?.getZoom() ?? 17) + 1).toFixed(0)}/${trackpoint.item.getLatitude().toFixed(5)}/${trackpoint.item.getLongitude().toFixed(5)}`}
                target="_blank"
            >
                <Earth size="14" />
                {i18n._('menu.edit_osm')}
            </Button>
        {/if}
    </Card.Content>
</Card.Root>

<LocationEditDialog
    bind:open={createPoiOpen}
    title="Create point of interest"
    initialCoordinates={`${trackpoint.item.getLatitude().toFixed(6)}, ${trackpoint.item.getLongitude().toFixed(6)}`}
    onSave={(values) => {
        const id = library.createLocation({
            attributes: {
                lat: values.latitude,
                lon: values.longitude,
            },
            name: values.name || undefined,
            desc: values.desc || undefined,
            sym: values.sym || undefined,
            link: values.link ? { attributes: { href: values.link } } : undefined,
        });
        if (id) {
            librarySelection.selectOnly(locationRef(id));
        }
        trackpoint.hide?.();
    }}
/>
