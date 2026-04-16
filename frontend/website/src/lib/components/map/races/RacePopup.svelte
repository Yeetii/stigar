<script lang="ts">
    import * as Card from '$lib/components/ui/card';
    import { Button } from '$lib/components/ui/button';
    import type { PopupItem } from '$lib/components/map/map-popup';
    import { parseGPX } from 'gpx';
    import { fileActions, getFileIds } from '$lib/logic/file-actions';
    import { selection } from '$lib/logic/selection';
    import { boundsManager } from '$lib/logic/bounds';
    import { ExternalLink, Download } from '@lucide/svelte';
    import { toast } from 'svelte-sonner';
    import { parseDistanceKm } from './races-filters';

    export type RacePopupItem = {
        _type: 'race';
        name: string;
        coursePageUrl?: string;
        gpxUrl?: string;
        gpx?: string;
        distance?: number;
        distanceVerbose?: string;
        elevationGain?: number;
        country?: string;
        location?: string;
        date?: string;
        raceType?: string;
        lng: number;
        lat: number;
    };

    let {
        race,
    }: {
        race: PopupItem<RacePopupItem>;
    } = $props();

    let saving = $state(false);

    const distanceDisplay = $derived.by(() => {
        if (race.item.distance != null) {
            return `${Number(race.item.distance).toFixed(1)} km`;
        }
        if (race.item.distanceVerbose) {
            const parsed = parseDistanceKm(race.item.distanceVerbose);
            if (parsed != null) return `${parsed.toFixed(1)} km`;
            return race.item.distanceVerbose;
        }
        return null;
    });

    const rows = $derived.by(
        () =>
            [
                race.item.country ? ['Country', race.item.country] : null,
                race.item.location ? ['Location', race.item.location] : null,
                race.item.date ? ['Date', race.item.date] : null,
                race.item.raceType ? ['Type', race.item.raceType] : null,
                distanceDisplay ? ['Distance', distanceDisplay] : null,
                race.item.elevationGain != null
                    ? ['Elevation gain', `${Math.round(Number(race.item.elevationGain))} m`]
                    : null,
            ].filter(Boolean) as [string, string][]
    );

    function saveToLibrary() {
        if (!race.item.gpx) {
            toast.error('No GPX data available for this race');
            return;
        }

        saving = true;
        try {
            const gpxFile = parseGPX(race.item.gpx);
            if (!gpxFile.metadata) {
                gpxFile.metadata = {};
            }
            if (!gpxFile.metadata.name || gpxFile.metadata.name.trim() === '') {
                gpxFile.metadata.name = race.item.name ?? 'Race';
            }
            const [id] = getFileIds(1);
            gpxFile._data.id = id;
            fileActions.add(gpxFile);
            selection.selectFileWhenLoaded(id);
            boundsManager.fitBoundsOnLoad([id]);
            race.hide?.();
            toast.success(`Saved "${gpxFile.metadata.name}" to library`);
        } catch {
            toast.error('Failed to parse GPX data');
        } finally {
            saving = false;
        }
    }
</script>

<Card.Root class="border-none shadow-md text-base p-2 min-w-56 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md flex flex-row gap-2 items-start">
            <div class="flex min-w-0 flex-col">
                <p class="truncate">{race.item.name ?? 'Race'}</p>
            </div>
            {#if race.item.coursePageUrl}
                <Button
                    class="ml-auto shrink-0"
                    variant="outline"
                    size="icon-sm"
                    href={race.item.coursePageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Course page"
                >
                    <ExternalLink size="14" />
                </Button>
            {/if}
        </Card.Title>
    </Card.Header>
    <Card.Content class="flex flex-col gap-1 p-0 text-sm">
        {#if rows.length > 0}
            <div class="flex flex-col gap-0.5 mt-1">
                {#each rows as [label, value]}
                    <div class="flex justify-between gap-4">
                        <span class="text-muted-foreground">{label}</span>
                        <span class="font-medium">{value}</span>
                    </div>
                {/each}
            </div>
        {/if}
        {#if race.item.gpx}
            <Button
                class="mt-2 w-full"
                size="sm"
                variant="default"
                disabled={saving}
                onclick={saveToLibrary}
            >
                <Download size="14" class="mr-1" />
                Save to library
            </Button>
        {/if}
    </Card.Content>
</Card.Root>
