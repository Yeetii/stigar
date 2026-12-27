<script lang="ts">
    import * as Card from '#lib/components/ui/card/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { Heart, CircleOff, Trash2 } from '@lucide/svelte';
    import { library } from '#lib/logic/library.js';
    import type { PopupItem } from '#lib/components/map/map-popup.js';
    import type { TrailMarkingPopupItem } from './trail-marking';

    const HIGHWAY_DISPLAY_NAMES: Record<string, string> = {
        path: 'Trail',
        footway: 'Footway',
        track: 'Track',
        bridleway: 'Bridleway',
        cycleway: 'Cycleway',
        steps: 'Stairs',
        via_ferrata: 'Via ferrata',
        pedestrian: 'Pedestrian path',
        hiking: 'Hiking path',
        service: 'Service road',
        residential: 'Residential road',
        tertiary: 'Tertiary road',
        secondary: 'Secondary road',
        primary: 'Primary road',
        motorway: 'Motorway',
    };

    let {
        item,
    }: {
        item: PopupItem<TrailMarkingPopupItem>;
    } = $props();

    let osmId = $derived(item.item.osmId);
    let savedPath = $derived($library ? library.findSavedPathByOsmId(osmId) : undefined);
    let currentMode = $derived(savedPath?.mode);

    function markFavorite() {
        library.setOsmTrailMarking(
            item.item.osmId,
            item.item.name,
            'favorite',
            item.item.highway,
            item.item.surface,
            item.item.geometry
        );
        item.hide?.();
    }

    function markAvoid() {
        library.setOsmTrailMarking(
            item.item.osmId,
            item.item.name,
            'avoid',
            item.item.highway,
            item.item.surface,
            item.item.geometry
        );
        item.hide?.();
    }

    function removeMark() {
        library.removeOsmTrailMarking(item.item.osmId);
        item.hide?.();
    }
</script>

<Card.Root class="border-none shadow-md text-base p-2 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md flex flex-col gap-1">
            <span class="text-base font-semibold text-slate-900 break-words">{item.item.name}</span>
            {#if item.item.highway || item.item.surface}
                <span class="text-xs text-slate-500">
                    {#if item.item.highway}
                        {HIGHWAY_DISPLAY_NAMES[item.item.highway] ??
                            item.item.highway.replace(/_/g, ' ')}
                    {/if}
                    {#if item.item.surface}
                        {#if item.item.highway}
                            ·
                        {/if}
                        {item.item.surface}
                    {/if}
                </span>
            {/if}
        </Card.Title>
        <div class="flex items-center justify-between gap-2 pt-2">
            <p class="text-muted-foreground text-xs">
                {item.item.lat.toFixed(3)}&deg;&nbsp;{item.item.lon.toFixed(3)}&deg;
            </p>
            <a
                class="shrink-0"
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
        </div>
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
