<script lang="ts">
    import * as Card from '$lib/components/ui/card';
    import { Button } from '$lib/components/ui/button';
    import { LoaderCircle } from '@lucide/svelte';
    import { i18n } from '$lib/i18n.svelte';
    import type { PopupItem } from '$lib/components/map/map-popup';
    import type { PeakPopupItem } from './peak-poi-details';
    import {
        fetchWikidataPoiDetails,
        getOverpassPoiImage,
        getOverpassPoiLinks,
        type OverpassPoiWikidataDetails,
    } from '$lib/components/map/layer-control/overpass-poi-details';

    let {
        peak,
    }: {
        peak: PopupItem<PeakPopupItem>;
    } = $props();

    let wikidataDetails = $state<OverpassPoiWikidataDetails | null>(null);
    let wikidataState = $state<'idle' | 'loading' | 'error'>('idle');
    let imageLoading = $state(false);

    const rows = $derived.by(
        () =>
            [
                peak.item.elevation ? ['Height', `${peak.item.elevation} m`] : null,
                peak.item.country ? ['Country', peak.item.country] : null,
                peak.item.summitsCount ? ['Summits', String(peak.item.summitsCount)] : null,
                peak.item.firstAscent
                    ? ['First ascent', formatAscentDate(peak.item.firstAscent)]
                    : null,
                peak.item.lastAscent
                    ? ['Last ascent', formatAscentDate(peak.item.lastAscent)]
                    : null,
            ].filter(Boolean) as [string, string][]
    );
    const peakTags = $derived(peak.item.tags ?? {});
    const directImage = $derived(getOverpassPoiImage(peakTags));
    const links = $derived(getOverpassPoiLinks(peakTags, i18n.lang || 'en'));
    const imageUrl = $derived(directImage?.imageUrl ?? wikidataDetails?.imageUrl);
    const imagePageUrl = $derived(directImage?.pageUrl ?? wikidataDetails?.imagePageUrl);
    const description = $derived(wikidataDetails?.description);
    const osmLink = $derived(
        peak.item.osmPath ? `https://www.openstreetmap.org/${peak.item.osmPath}` : undefined
    );
    const wikidataAttributes = $derived(
        (wikidataDetails?.attributes ?? []).filter((attribute) => attribute.propertyId !== 'P2044')
    );

    $effect(() => {
        if (imageUrl) {
            imageLoading = true;
        } else {
            imageLoading = false;
        }
    });

    $effect(() => {
        const requestKey = `${peak.item.osmId}:${peak.item.id}:${i18n.lang || 'en'}`;

        wikidataDetails = null;
        if (!peakTags.wikidata) {
            wikidataState = 'idle';
            return;
        }

        wikidataState = 'loading';
        fetchWikidataPoiDetails(peakTags, i18n.lang || 'en')
            .then((resolved) => {
                if (`${peak.item.osmId}:${peak.item.id}:${i18n.lang || 'en'}` !== requestKey) {
                    return;
                }
                wikidataDetails = resolved;
                wikidataState = 'idle';
            })
            .catch(() => {
                if (`${peak.item.osmId}:${peak.item.id}:${i18n.lang || 'en'}` !== requestKey) {
                    return;
                }
                wikidataState = 'error';
            });
    });

    function formatAscentDate(value: string) {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) {
            return value;
        }

        return new Intl.DateTimeFormat(i18n.lang || 'en', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).format(date);
    }
</script>

<Card.Root class="border-none shadow-md text-base p-2 min-w-64 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md flex flex-row gap-3 overflow-hidden">
            <div class="flex min-w-0 flex-col">
                <p class="truncate">{peak.item.name ?? 'Unknown peak'}</p>
                <div class="text-muted-foreground text-xs font-normal">
                    {peak.item.lat.toFixed(6)}&deg; {peak.item.lon.toFixed(6)}&deg;
                </div>
            </div>

            {#if osmLink}
                <Button
                    class="ml-auto"
                    variant="outline"
                    size="icon-sm"
                    href={osmLink}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="16"
                        height="16"
                        viewBox="0 0 256 256"
                        class="fill-current"
                        aria-label="OpenStreetMap"
                    >
                        <path
                            d="M232,104a104.11,104.11,0,1,0-184,67.29V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V171.29A103.61,103.61,0,0,0,232,104ZM128,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,192Z"
                        />
                    </svg>
                </Button>
            {/if}
        </Card.Title>
    </Card.Header>
    <Card.Content class="flex flex-col gap-1 p-0 text-sm whitespace-normal break-all">
        {#if imageUrl || wikidataState === 'loading'}
            <div class="w-full rounded-md overflow-clip my-2 max-w-96 mx-auto">
                {#if imageLoading || (!imageUrl && wikidataState === 'loading')}
                    <div class="flex items-center justify-center py-4">
                        <LoaderCircle size="24" class="animate-spin text-muted-foreground" />
                    </div>
                {/if}
                {#if imageUrl}
                    {#if imagePageUrl}
                        <a href={imagePageUrl} target="_blank" rel="noopener noreferrer">
                            <img
                                src={imageUrl}
                                alt={peak.item.name ?? 'Peak'}
                                loading="lazy"
                                class={imageLoading ? 'hidden' : ''}
                                onload={() => (imageLoading = false)}
                                onerror={() => (imageLoading = false)}
                            />
                        </a>
                    {:else}
                        <img
                            src={imageUrl}
                            alt={peak.item.name ?? 'Peak'}
                            loading="lazy"
                            class={imageLoading ? 'hidden' : ''}
                            onload={() => (imageLoading = false)}
                            onerror={() => (imageLoading = false)}
                        />
                    {/if}
                {/if}
            </div>
        {/if}

        {#if description}
            <p class="text-sm text-muted-foreground mb-2">{description}</p>
        {/if}

        {#if links.wikipediaUrl || links.wikidataUrl || links.commonsUrl}
            <div class="flex flex-wrap gap-x-3 gap-y-1 mb-2 text-xs">
                {#if links.wikipediaUrl}
                    <a
                        href={links.wikipediaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-link underline"
                    >
                        {i18n._('layers.poi.wikipedia', 'Wikipedia')}
                    </a>
                {/if}
                {#if links.wikidataUrl}
                    <a
                        href={links.wikidataUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-link underline"
                    >
                        {i18n._('layers.poi.wikidata', 'Wikidata')}
                    </a>
                {/if}
                {#if links.commonsUrl}
                    <a
                        href={links.commonsUrl}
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
            {#each rows as [label, value]}
                <span class="font-mono">{label}</span>
                <span>{value}</span>
            {/each}
        </div>
    </Card.Content>
</Card.Root>
