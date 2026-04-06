<script lang="ts">
    import * as Card from '$lib/components/ui/card';
    import { Button } from '$lib/components/ui/button';
    import { Heart, CircleOff, Trash2 } from '@lucide/svelte';
    import { library } from '$lib/logic/library';
    import type { PopupItem } from '$lib/components/map/map-popup';
    import type { TrailMarkingPopupItem } from './TrailMarkingLayer';

    let {
        item,
    }: {
        item: PopupItem<TrailMarkingPopupItem>;
    } = $props();

    let osmId = $derived(item.item.osmId);
    let currentMode = $derived(library.findSavedPathByOsmId(osmId)?.mode);

    function markFavorite() {
        library.setOsmTrailMarking(item.item.osmId, item.item.name, 'favorite', item.item.geometry);
        item.hide?.();
    }

    function markAvoid() {
        library.setOsmTrailMarking(item.item.osmId, item.item.name, 'avoid', item.item.geometry);
        item.hide?.();
    }

    function removeMark() {
        library.removeOsmTrailMarking(item.item.osmId);
        item.hide?.();
    }
</script>

<Card.Root class="border-none shadow-md text-base p-2 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md flex flex-row items-center gap-2">
            <span class="truncate">{item.item.name}</span>
            <a
                class="ml-auto shrink-0"
                href="https://www.openstreetmap.org/{item.item.osmId.replace(':', '/')}"
                target="_blank"
                rel="noopener noreferrer"
            >
                <Button variant="outline" size="icon-sm" tabindex={-1}>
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
            </a>
        </Card.Title>
        <p class="text-muted-foreground text-xs">
            {item.item.lat.toFixed(6)}&deg;&nbsp;{item.item.lon.toFixed(6)}&deg;
        </p>
    </Card.Header>
    <Card.Content class="flex flex-row gap-1 p-0 pt-2">
        <Button
            size="sm"
            variant={currentMode === 'favorite' ? 'default' : 'outline'}
            class="grow justify-start"
            onclick={markFavorite}
        >
            <Heart size="14" />
            Favorite
        </Button>
        <Button
            size="sm"
            variant={currentMode === 'avoid' ? 'default' : 'outline'}
            class="grow justify-start"
            onclick={markAvoid}
        >
            <CircleOff size="14" />
            Avoid
        </Button>
        {#if currentMode !== undefined}
            <Button size="sm" variant="ghost" onclick={removeMark}>
                <Trash2 size="14" />
            </Button>
        {/if}
    </Card.Content>
</Card.Root>
