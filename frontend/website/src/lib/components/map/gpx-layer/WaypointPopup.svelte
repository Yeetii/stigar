<script lang="ts">
    import * as Card from '#lib/components/ui/card/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import Shortcut from '#lib/components/Shortcut.svelte';
    import WithUnits from '#lib/components/WithUnits.svelte';
    import LocationEditDialog from '#lib/components/file-list/LocationEditDialog.svelte';
    import * as Tooltip from '#lib/components/ui/tooltip/index.js';
    import { Dot, ExternalLink, Pencil, Trash2, LoaderCircle } from '@lucide/svelte';
    import { currentTool, Tool } from '#lib/components/toolbar/tools.js';
    import { resolveWaypointSymbol, symbols } from '#lib/assets/symbols.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import type { Waypoint } from 'gpx';
    import { ScrollArea } from '#lib/components/ui/scroll-area/index.js';
    import { fileActions } from '#lib/logic/file-actions.js';
    import type { PopupItem } from '#lib/components/map/map-popup.js';
    import { selection } from '#lib/logic/selection.js';
    import { ListFileItem } from '#lib/components/file-list/file-list.js';
    import { library, getLocationName } from '#lib/logic/library.js';

    let {
        waypoint,
    }: {
        waypoint: PopupItem<Waypoint>;
    } = $props();

    let selected = $derived(
        waypoint.fileId ? $selection.hasAnyChildren(new ListFileItem(waypoint.fileId)) : false
    );
    let resolvedSymbol = $derived(waypoint ? resolveWaypointSymbol(waypoint.item.sym) : undefined);
    let editOpen = $state(false);
    let coordsCopied = $state(false);
    let copyTimeout: ReturnType<typeof setTimeout> | undefined;
    let imageLoadedUrl = $state<string | undefined>(undefined);
    let locationImage = $derived(getLocationForEdit()?.image);
    let imageLoading = $derived(!!locationImage && locationImage !== imageLoadedUrl);

    function copyCoordinates() {
        const lat = waypoint.item.getLatitude().toFixed(6);
        const lon = waypoint.item.getLongitude().toFixed(6);
        navigator.clipboard.writeText(`${lat}, ${lon}`);
        coordsCopied = true;
        clearTimeout(copyTimeout);
        copyTimeout = setTimeout(() => (coordsCopied = false), 1500);
    }

    function getLocationForEdit() {
        return waypoint.locationId ? $library.locations[waypoint.locationId] : undefined;
    }

    function sanitize(text: string | undefined): string {
        if (text === undefined) {
            return '';
        }

        const template = document.createElement('template');
        template.innerHTML = text;

        const allowedTags = new Set(['A', 'BR', 'IMG']);
        const nodes = Array.from(template.content.querySelectorAll('*'));

        for (const node of nodes) {
            const element = node as HTMLElement;

            if (!allowedTags.has(element.tagName)) {
                element.replaceWith(document.createTextNode(element.textContent ?? ''));
                continue;
            }

            const attributes = Array.from(element.attributes);
            for (const attribute of attributes) {
                const name = attribute.name.toLowerCase();

                if (element.tagName === 'A') {
                    if (name !== 'href' && name !== 'target') {
                        element.removeAttribute(attribute.name);
                    }
                } else if (element.tagName === 'IMG') {
                    if (name !== 'src') {
                        element.removeAttribute(attribute.name);
                    }
                } else {
                    element.removeAttribute(attribute.name);
                }
            }

            if (element.tagName === 'A') {
                const href = element.getAttribute('href')?.trim() ?? '';
                if (!/^https?:\/\//i.test(href)) {
                    element.replaceWith(document.createTextNode(element.textContent ?? ''));
                    continue;
                }

                element.setAttribute('target', '_blank');
                element.setAttribute('rel', 'noopener noreferrer');
            }

            if (element.tagName === 'IMG') {
                const src = element.getAttribute('src')?.trim() ?? '';
                const isSafeSource =
                    /^https?:\/\//i.test(src) || /^data:image\//i.test(src) || src.startsWith('/');

                if (!isSafeSource) {
                    element.remove();
                }
            }
        }

        return template.innerHTML.trim();
    }
</script>

{#if waypoint.locationId}
    {@const loc = getLocationForEdit()}
    {#if loc}
        <LocationEditDialog
            bind:open={editOpen}
            title="Edit point of interest"
            initialName={getLocationName(loc)}
            initialDesc={loc.waypoint.desc ?? ''}
            initialCoordinates={`${loc.waypoint.attributes.lat.toFixed(6)}, ${loc.waypoint.attributes.lon.toFixed(6)}`}
            initialSym={loc.waypoint.sym ?? ''}
            initialLink={loc.waypoint.link?.attributes?.href ?? ''}
            initialImage={loc.image ?? ''}
            onSave={(values) =>
                library.updateLocationDetails(waypoint.locationId!, {
                    name: values.name,
                    desc: values.desc,
                    coordinates: { lat: values.latitude, lon: values.longitude },
                    sym: values.sym,
                    link: values.link,
                    image: values.image,
                })}
            onDelete={() => {
                library.deleteLocation(waypoint.locationId!);
                waypoint.hide?.();
            }}
        />
    {/if}
{/if}

<Card.Root class="border-none shadow-md text-base p-2 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md">
            {#if waypoint.item.link && waypoint.item.link.attributes && waypoint.item.link.attributes.href}
                <a href={waypoint.item.link.attributes.href} target="_blank">
                    {waypoint.item.name ?? waypoint.item.link.attributes.href}
                    <ExternalLink size="12" class="inline-block mb-1.5" />
                </a>
            {:else}
                {waypoint.item.name ?? i18n._('gpx.waypoint')}
            {/if}
        </Card.Title>
    </Card.Header>
    <Card.Content class="flex flex-col text-sm p-0">
        <div class="flex flex-row items-center text-muted-foreground text-xs whitespace-nowrap">
            {#if resolvedSymbol}
                <span>
                    {#if resolvedSymbol?.emoji}
                        <span class="inline-block min-w-3 text-center">{resolvedSymbol.emoji}</span>
                    {:else if resolvedSymbol?.key && symbols[resolvedSymbol.key].icon}
                        {@const Icon = symbols[resolvedSymbol.key].icon}
                        <Icon size="12" class="inline-block mb-1" />
                    {:else}
                        <span class="w-4 inline-block"></span>
                    {/if}
                    {#if resolvedSymbol?.key}
                        {i18n._(`gpx.symbol.${resolvedSymbol.key}`)}
                    {:else}
                        {resolvedSymbol?.emoji ?? waypoint.item.sym}
                    {/if}
                </span>
                <Dot size="16" />
            {/if}
            <Tooltip.Provider>
                <Tooltip.Root>
                    <Tooltip.Trigger
                        class="cursor-pointer hover:text-foreground transition-colors"
                        onclick={copyCoordinates}
                    >
                        {#if coordsCopied}
                            <span class="text-green-600">Copied!</span>
                        {:else}
                            {waypoint.item.getLatitude().toFixed(3)}&deg; {waypoint.item
                                .getLongitude()
                                .toFixed(3)}&deg;
                        {/if}
                    </Tooltip.Trigger>
                    <Tooltip.Content>
                        <p>Copy coordinates</p>
                    </Tooltip.Content>
                </Tooltip.Root>
            </Tooltip.Provider>
            {#if waypoint.item.ele !== undefined}
                <Dot size="16" />
                <WithUnits value={waypoint.item.ele} type="elevation" />
            {/if}
        </div>
        <ScrollArea class="flex flex-col max-h-[30dvh]">
            {#if locationImage}
                <div
                    class="relative mx-auto my-2 h-44 w-full max-w-full shrink-0 rounded-md overflow-hidden bg-muted"
                >
                    {#if imageLoading}
                        <div
                            class="absolute inset-0 z-10 flex items-center justify-center bg-muted"
                            aria-hidden="true"
                        >
                            <LoaderCircle size="24" class="animate-spin text-muted-foreground" />
                        </div>
                    {/if}
                    <img
                        src={locationImage}
                        alt={waypoint.item.name ?? 'Point of interest'}
                        class="block h-full w-full object-cover {imageLoading
                            ? 'opacity-0'
                            : 'opacity-100'}"
                        onload={() => (imageLoadedUrl = locationImage)}
                        onerror={() => (imageLoadedUrl = locationImage)}
                    />
                </div>
            {/if}
            {#if waypoint.item.desc}
                <span class="whitespace-pre-wrap">{@html sanitize(waypoint.item.desc)}</span>
            {/if}
            {#if waypoint.item.cmt && waypoint.item.cmt !== waypoint.item.desc}
                <span class="whitespace-pre-wrap">{@html sanitize(waypoint.item.cmt)}</span>
            {/if}
        </ScrollArea>
        <div class="mt-2 flex flex-col gap-1">
            {#if waypoint.locationId}
                <Button
                    class="p-1 has-[>svg]:px-2 h-8"
                    variant="outline"
                    onclick={() => (editOpen = true)}
                >
                    <Pencil size="16" />
                    Edit
                </Button>
            {/if}
            {#if $currentTool === Tool.WAYPOINT && selected}
                <Button
                    class="p-1 has-[>svg]:px-2 h-8"
                    variant="outline"
                    onclick={() => {
                        if (waypoint.fileId) {
                            fileActions.deleteWaypoint(waypoint.fileId, waypoint.item._data.index);
                            waypoint.hide?.();
                        }
                    }}
                >
                    <Trash2 size="16" />
                    {i18n._('menu.delete')}
                    <Shortcut shift={true} click={true} />
                </Button>
            {/if}
        </div>
    </Card.Content>
</Card.Root>

<style lang="postcss">
    @reference "../../../../app.css";

    div :global(a) {
        @apply text-link;
        @apply hover:underline;
    }

    div :global(img) {
        @apply my-0;
        @apply rounded-md;
    }
</style>
