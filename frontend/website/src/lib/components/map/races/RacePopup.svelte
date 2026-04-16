<script lang="ts">
    import * as Card from '$lib/components/ui/card';
    import { Button } from '$lib/components/ui/button';
    import type { PopupItem } from '$lib/components/map/map-popup';
    import { GPXFile, parseGPX } from 'gpx';
    import type { WaypointType } from 'gpx';
    import { fileActions, getFileIds } from '$lib/logic/file-actions';
    import { selection } from '$lib/logic/selection';
    import { boundsManager } from '$lib/logic/bounds';
    import { ExternalLink, Download, Clock, MapPin } from '@lucide/svelte';
    import Tooltip from '$lib/components/Tooltip.svelte';
    import { toast } from 'svelte-sonner';
    import { parseDistanceKm } from './races-filters';

    export type RacePopupItem = {
        _type: 'race';
        name: string;
        website?: string;
        gpx?: string;
        distance?: string;
        elevationGain?: number;
        country?: string;
        lastScrapedUtc?: string;
        date?: string;
        raceType?: string;
        geometryType?: 'LineString' | 'Point';
        linestring?: number[][];
        lng: number;
        lat: number;
    };

    let {
        race,
    }: {
        race: PopupItem<RacePopupItem>;
    } = $props();

    let saving = $state(false);

    const DEFAULT_NAME = 'Race';

    function countryFlag(code: string): string {
        return [...code.toUpperCase()]
            .map((c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65))
            .join('');
    }

    const distanceDisplay = $derived.by(() => {
        if (!race.item.distance) return null;
        const raw = String(race.item.distance);
        // Try to parse each comma-separated part for formatting; fall back to raw string
        const parts = raw.split(',').map((p) => p.trim());
        const formatted = parts.map((p) => {
            const km = parseDistanceKm(p);
            return km != null ? `${km.toFixed(1)} km` : p;
        });
        return formatted.join(', ');
    });

    const scrapedTimeDisplay = $derived.by(() => {
        if (!race.item.lastScrapedUtc) return null;
        try {
            return new Date(race.item.lastScrapedUtc).toLocaleString();
        } catch {
            return race.item.lastScrapedUtc;
        }
    });

    const rows = $derived.by(
        () =>
            [
                race.item.date ? ['Date', formatRaceDate(race.item.date)] : null,
                race.item.raceType ? ['Type', race.item.raceType] : null,
                distanceDisplay ? ['Distance', distanceDisplay] : null,
                race.item.elevationGain != null
                    ? ['Elevation gain', `${Math.round(Number(race.item.elevationGain))} m`]
                    : null,
            ].filter(Boolean) as [string, string][]
    );

    function formatRaceDate(value: string) {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return value;
        return new Intl.DateTimeFormat(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
        }).format(date);
    }

    function saveGpxToLibrary() {
        if (!race.item.gpx) return;

        saving = true;
        try {
            const gpxFile = parseGPX(race.item.gpx);
            if (!gpxFile.metadata) {
                gpxFile.metadata = {};
            }
            if (!gpxFile.metadata.name || gpxFile.metadata.name.trim() === '') {
                gpxFile.metadata.name = race.item.name ?? DEFAULT_NAME;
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

    function saveLinestringToLibrary() {
        if (!race.item.linestring || race.item.linestring.length === 0) return;

        saving = true;
        try {
            const name = race.item.name ?? DEFAULT_NAME;
            const gpxFile = new GPXFile({
                attributes: {},
                metadata: { name },
                wpt: [],
                trk: [
                    {
                        name,
                        trkseg: [
                            {
                                // GeoJSON coordinates are [longitude, latitude, elevation?]
                                trkpt: race.item.linestring.map((coord) => ({
                                    attributes: { lat: coord[1], lon: coord[0] },
                                    ...(coord[2] != null ? { ele: coord[2] } : {}),
                                })),
                            },
                        ],
                    },
                ],
                rte: [],
            });
            const [id] = getFileIds(1);
            gpxFile._data.id = id;
            fileActions.add(gpxFile);
            selection.selectFileWhenLoaded(id);
            boundsManager.fitBoundsOnLoad([id]);
            race.hide?.();
            toast.success(`Saved "${name}" to library`);
        } catch {
            toast.error('Failed to create GPX from route');
        } finally {
            saving = false;
        }
    }

    function saveAsPoi() {
        saving = true;
        try {
            const name = race.item.name ?? DEFAULT_NAME;
            const wpt: WaypointType = {
                attributes: { lat: race.item.lat, lon: race.item.lng },
                name,
            };
            if (race.item.website) {
                wpt.link = { attributes: { href: race.item.website } };
            }
            const gpxFile = new GPXFile({
                attributes: {},
                metadata: { name },
                wpt: [wpt],
                trk: [],
                rte: [],
            });
            const [id] = getFileIds(1);
            gpxFile._data.id = id;
            fileActions.add(gpxFile);
            selection.selectFileWhenLoaded(id);
            race.hide?.();
            toast.success(`Saved "${name}" as POI`);
        } catch {
            toast.error('Failed to save POI');
        } finally {
            saving = false;
        }
    }
</script>

<Card.Root class="border-none shadow-md text-base p-2 min-w-56 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md flex flex-col gap-0.5 overflow-hidden">
            <p class="truncate" title={race.item.name ?? 'Race'}>{race.item.name ?? 'Race'}</p>
            {#if race.item.country || scrapedTimeDisplay}
                <div class="flex items-center gap-1.5">
                    {#if race.item.country}
                        <span class="text-base leading-none" title={race.item.country}>
                            {countryFlag(race.item.country)}
                        </span>
                    {/if}
                    {#if scrapedTimeDisplay}
                        <Tooltip label={`Last synced: ${scrapedTimeDisplay}`} side="bottom">
                            <span class="text-muted-foreground cursor-default">
                                <Clock size="14" />
                            </span>
                        </Tooltip>
                    {/if}
                </div>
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
            <div class="flex gap-1 mt-2">
                <Button
                    class="flex-1"
                    size="sm"
                    variant="default"
                    disabled={saving}
                    onclick={saveGpxToLibrary}
                >
                    <Download size="14" class="mr-1" />
                    Save to library
                </Button>
                {#if race.item.website}
                    <Button
                        variant="outline"
                        size="icon-sm"
                        href={race.item.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Race website"
                    >
                        <ExternalLink size="14" />
                    </Button>
                {/if}
            </div>
        {:else if race.item.geometryType === 'LineString' && race.item.linestring}
            <div class="flex gap-1 mt-2">
                <Button
                    class="flex-1"
                    size="sm"
                    variant="default"
                    disabled={saving}
                    onclick={saveLinestringToLibrary}
                >
                    <Download size="14" class="mr-1" />
                    Save to library
                </Button>
                {#if race.item.website}
                    <Button
                        variant="outline"
                        size="icon-sm"
                        href={race.item.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Race website"
                    >
                        <ExternalLink size="14" />
                    </Button>
                {/if}
            </div>
        {:else if race.item.geometryType === 'Point'}
            <div class="flex gap-1 mt-2">
                <Button
                    class="flex-1"
                    size="sm"
                    variant="default"
                    disabled={saving}
                    onclick={saveAsPoi}
                >
                    <MapPin size="14" class="mr-1" />
                    Save as POI
                </Button>
                {#if race.item.website}
                    <Button
                        variant="outline"
                        size="icon-sm"
                        href={race.item.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Race website"
                    >
                        <ExternalLink size="14" />
                    </Button>
                {/if}
            </div>
        {:else if race.item.website}
            <Button
                class="mt-2 w-full"
                size="sm"
                variant="outline"
                href={race.item.website}
                target="_blank"
                rel="noopener noreferrer"
            >
                <ExternalLink size="14" class="mr-1" />
                Race website
            </Button>
        {/if}
    </Card.Content>
</Card.Root>
