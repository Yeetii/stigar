<script lang="ts">
    import * as Card from '#lib/components/ui/card/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { PencilLine, MapPin } from '@lucide/svelte';
    import { i18n } from '#lib/i18n.svelte.js';
    import { ScrollArea } from '#lib/components/ui/scroll-area/index.js';
    import type { WaypointType } from 'gpx';
    import type { PopupItem } from '#lib/components/map/map-popup.js';
    import { fileActions } from '#lib/logic/file-actions.js';
    import { selection } from '#lib/logic/selection.js';
    import {
        fetchWikidataPoiDetails,
        getOverpassPoiImage,
        getOverpassPoiLinks,
        getWikidataId,
        type OverpassPoiWikidataDetails,
    } from './overpass-poi-details';

    let {
        poi,
    }: {
        poi: PopupItem<any>;
    } = $props();

    let wikidataDetails = $state<OverpassPoiWikidataDetails | null>(null);
    let wikidataState = $state<'idle' | 'loading' | 'error'>('idle');

    function parseTags(rawTags: unknown) {
        if (typeof rawTags !== 'string') {
            return {} as Record<string, string>;
        }

        try {
            return JSON.parse(rawTags) as Record<string, string>;
        } catch {
            return {} as Record<string, string>;
        }
    }

    let tags: Record<string, string> = $derived(parseTags(poi?.item.tags));
    let name = $derived.by(() => {
        if (poi) {
            if (tags.name !== undefined && tags.name !== '') {
                return tags.name;
            } else {
                return i18n._(`layers.label.${poi.item.query}`);
            }
        }
        return '';
    });
    let poiLinks = $derived(getOverpassPoiLinks(tags, i18n.lang || 'en'));
    let directImage = $derived(getOverpassPoiImage(tags));
    let imageUrl = $derived(directImage?.imageUrl ?? wikidataDetails?.imageUrl);
    let imagePageUrl = $derived(directImage?.pageUrl ?? wikidataDetails?.imagePageUrl);
    let summary = $derived(wikidataDetails?.description);
    let wikidataAttributes = $derived(wikidataDetails?.attributes ?? []);

    $effect(() => {
        const currentTags = tags;
        const currentWikidataId = getWikidataId(currentTags);
        const language = i18n.lang || 'en';

        wikidataDetails = null;
        wikidataState = 'idle';

        if (!currentWikidataId) {
            return;
        }

        wikidataState = 'loading';
        const requestKey = `${poi?.item.id ?? ''}:${currentWikidataId}:${language}`;

        fetchWikidataPoiDetails(currentTags, language)
            .then((details) => {
                if (
                    `${poi?.item.id ?? ''}:${getWikidataId(tags) ?? ''}:${i18n.lang || 'en'}` !==
                    requestKey
                ) {
                    return;
                }
                wikidataDetails = details;
                wikidataState = 'idle';
            })
            .catch(() => {
                if (
                    `${poi?.item.id ?? ''}:${getWikidataId(tags) ?? ''}:${i18n.lang || 'en'}` !==
                    requestKey
                ) {
                    return;
                }
                wikidataState = 'error';
            });
    });

    function addToFile() {
        const desc = Object.entries(tags)
            .map(([key, value]) => `${key}: ${value}`)
            .join('\n');
        let wpt: WaypointType = {
            attributes: {
                lat: poi.item.lat,
                lon: poi.item.lon,
            },
            name: name,
            desc: desc,
            cmt: desc,
            sym: poi.item.sym,
        };
        if (tags.website) {
            wpt.link = {
                attributes: {
                    href: tags.website,
                },
            };
        }
        fileActions.addOrUpdateWaypoint(wpt);
    }
</script>

<Card.Root class="border-none shadow-md text-base p-2 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md flex flex-row">
            <div class="flex flex-col">
                <p>{name}</p>
                <div class="text-muted-foreground text-xs font-normal">
                    {poi.item.lat.toFixed(3)}&deg; {poi.item.lon.toFixed(3)}&deg;
                </div>
            </div>

            <Button
                class="ml-auto"
                variant="outline"
                size="icon-sm"
                href="https://www.openstreetmap.org/edit?editor=id&{poi.item.type ?? 'node'}={poi
                    .item.id}"
                target="_blank"
                rel="noopener noreferrer"
            >
                <PencilLine size="16" />
            </Button>
        </Card.Title>
    </Card.Header>
    <Card.Content class="flex flex-col gap-1 p-0 text-sm whitespace-normal break-all">
        <ScrollArea class="flex flex-col max-h-[30dvh]">
            {#if imageUrl}
                <div class="w-full rounded-md overflow-clip my-2 max-w-96 mx-auto">
                    {#if imagePageUrl}
                        <a href={imagePageUrl} target="_blank" rel="noopener noreferrer">
                            <img src={imageUrl} alt={name} loading="lazy" />
                        </a>
                    {:else}
                        <img src={imageUrl} alt={name} loading="lazy" />
                    {/if}
                </div>
            {/if}
            {#if summary}
                <p class="text-sm text-muted-foreground mb-2">{summary}</p>
            {:else if wikidataState === 'loading'}
                <p class="text-xs text-muted-foreground mb-2">
                    {i18n._('layers.poi.wikidata_loading', 'Loading Wikidata details...')}
                </p>
            {/if}
            {#if poiLinks.wikipediaUrl || poiLinks.wikidataUrl || poiLinks.commonsUrl}
                <div class="flex flex-wrap gap-x-3 gap-y-1 mb-2 text-xs">
                    {#if poiLinks.wikipediaUrl}
                        <a
                            href={poiLinks.wikipediaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            class="text-link underline"
                        >
                            {i18n._('layers.poi.wikipedia', 'Wikipedia')}
                        </a>
                    {/if}
                    {#if poiLinks.wikidataUrl}
                        <a
                            href={poiLinks.wikidataUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            class="text-link underline"
                        >
                            {i18n._('layers.poi.wikidata', 'Wikidata')}
                        </a>
                    {/if}
                    {#if poiLinks.commonsUrl}
                        <a
                            href={poiLinks.commonsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            class="text-link underline"
                        >
                            {i18n._('layers.poi.wikimedia_commons', 'Wikimedia Commons')}
                        </a>
                    {/if}
                </div>
            {/if}
            {#if wikidataAttributes.length > 0}
                <div class="grid grid-cols-[auto_auto] gap-x-3 mb-2">
                    {#each wikidataAttributes as attribute (attribute.propertyId)}
                        <span class="font-mono">{attribute.label}</span>
                        <span>{attribute.value}</span>
                    {/each}
                </div>
            {/if}
            <div class="grid grid-cols-[auto_auto] gap-x-3">
                {#each Object.entries(tags) as [key, value]}
                    {#if key !== 'name' && !key.includes('image') && key !== 'wikidata' && key !== 'wikipedia' && key !== 'wikimedia_commons'}
                        <span class="font-mono">{key}</span>
                        {#if key === 'website' || key.startsWith('website:') || key.endsWith(':website') || key === 'contact:facebook' || key === 'contact:instagram' || key === 'contact:twitter'}
                            <a
                                href={value}
                                target="_blank"
                                rel="noopener noreferrer"
                                class="text-link underline"
                            >
                                {value}
                            </a>
                        {:else if key === 'phone' || key === 'contact:phone'}
                            <a href={'tel:' + value} class="text-link underline">{value}</a>
                        {:else if key === 'email' || key === 'contact:email'}
                            <a href={'mailto:' + value} class="text-link underline">{value}</a>
                        {:else}
                            <span>{value}</span>
                        {/if}
                    {/if}
                {/each}
            </div>
        </ScrollArea>
        <Button
            size="sm"
            class="mt-1 justify-start"
            variant="outline"
            disabled={$selection.size === 0}
            onclick={addToFile}
        >
            <MapPin size="14" />
            {i18n._('toolbar.waypoint.add')}
        </Button>
    </Card.Content>
</Card.Root>
