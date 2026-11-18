<script lang="ts">
    import * as Card from '#lib/components/ui/card/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import type { PopupItem } from '#lib/components/map/map-popup.js';
    import { GPXFile, parseGPX } from 'gpx';
    import type { WaypointType } from 'gpx';
    import { fileActions, getFileIds } from '#lib/logic/file-actions.js';
    import { selection } from '#lib/logic/selection.js';
    import { boundsManager } from '#lib/logic/bounds.js';
    import {
        ExternalLink,
        Download,
        Clock,
        MapPin,
        LoaderCircle,
        Navigation,
    } from '@lucide/svelte';
    import Tooltip from '#lib/components/Tooltip.svelte';
    import { toast } from 'svelte-sonner';
    import { parseDistanceKm } from './races-filters';
    import { activeRaceProfile, getRaceProfileFile } from './races-store';

    export type RacePopupItem = {
        _type: 'race';
        featureId?: string | number;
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
        image?: string;
        logo?: string;
        isUtmb?: boolean;
        runningStones?: number;
        registrationOpen?: boolean;
        lng: number;
        lon: number;
        lat: number;
        startFee?: string;
        currency?: string;
        itraPoints?: number;
        itraNationalLeague?: boolean;
    };

    let {
        race,
    }: {
        race: PopupItem<RacePopupItem>;
    } = $props();

    let saving = $state(false);
    let imageLoadedUrl = $state<string | undefined>(undefined);
    const imageLoading = $derived(!!race.item.image && race.item.image !== imageLoadedUrl);
    const isUtmb = $derived(race.item.isUtmb ?? false);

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

    function formatStartFee(startFee: string, currency?: string): string {
        const feeText = String(startFee).trim();
        if (!currency) return feeText;

        const normalizedCurrency = currency.trim().toUpperCase();
        const normalizedFee = feeText.toUpperCase();
        if (
            normalizedFee.endsWith(` ${normalizedCurrency}`) ||
            normalizedFee === normalizedCurrency ||
            normalizedFee.endsWith(normalizedCurrency)
        ) {
            return feeText;
        }

        return `${feeText} ${currency.trim()}`;
    }

    const rows = $derived.by(
        () =>
            [
                race.item.date ? ['Date', formatRaceDate(race.item.date)] : null,
                race.item.raceType ? ['Type', race.item.raceType] : null,
                distanceDisplay ? ['Distance', distanceDisplay] : null,
                race.item.elevationGain != null
                    ? ['Elevation gain', `${Math.round(Number(race.item.elevationGain))} m`]
                    : null,
                race.item.startFee
                    ? ['Start fee', formatStartFee(race.item.startFee, race.item.currency)]
                    : null,
                race.item.itraPoints != null ? ['ITRA Points', String(race.item.itraPoints)] : null,
                race.item.itraNationalLeague ? ['ITRA National League', 'Yes'] : null,
            ].filter(Boolean) as [string, string][]
    );

    const googleMapsUrl = $derived(
        `https://www.google.com/maps/dir/?api=1&destination=${race.item.lat},${race.item.lng}&travelmode=driving`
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

    function handleImageLoad(event: Event) {
        const image = event.currentTarget;
        if (!(image instanceof HTMLImageElement)) {
            return;
        }

        imageLoadedUrl = image.currentSrc || image.src;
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
        } catch (e) {
            console.error('Failed to parse GPX data:', e);
            toast.error('Failed to parse GPX data');
        } finally {
            saving = false;
        }
    }

    function saveLinestringToLibrary() {
        const effectiveProfile = $activeRaceProfile;
        const cachedFile = effectiveProfile ? getRaceProfileFile(effectiveProfile.key) : null;
        if (!cachedFile && (!race.item.linestring || race.item.linestring.length === 0)) return;

        saving = true;
        try {
            const name = race.item.name ?? DEFAULT_NAME;
            let gpxFile: GPXFile;
            if (cachedFile) {
                gpxFile = cachedFile.clone();
                if (!gpxFile.metadata) gpxFile.metadata = {};
                if (!gpxFile.metadata.name || gpxFile.metadata.name.trim() === '') {
                    gpxFile.metadata.name = name;
                }
            } else {
                gpxFile = new GPXFile({
                    attributes: {},
                    metadata: { name },
                    wpt: [],
                    trk: [
                        {
                            name,
                            trkseg: [
                                {
                                    // GeoJSON coordinates are [longitude, latitude, elevation?]
                                    trkpt: race.item.linestring!.map((coord) => ({
                                        attributes: { lat: coord[1], lon: coord[0] },
                                        ...(coord[2] != null ? { ele: coord[2] } : {}),
                                    })),
                                },
                            ],
                        },
                    ],
                    rte: [],
                });
            }
            const [id] = getFileIds(1);
            gpxFile._data.id = id;
            fileActions.add(gpxFile);
            selection.selectFileWhenLoaded(id);
            boundsManager.fitBoundsOnLoad([id]);
            race.hide?.();
            toast.success(`Saved "${name}" to library`);
        } catch (e) {
            console.error('Failed to create GPX from route:', e);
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
            {#if race.item.country || race.item.logo || isUtmb || race.item.itraNationalLeague || scrapedTimeDisplay}
                <div class="flex items-center gap-1.5 h-5">
                    {#if race.item.country}
                        <span class="text-[20px] leading-none" title={race.item.country}>
                            {countryFlag(race.item.country)}
                        </span>
                    {/if}
                    {#if race.item.logo}
                        <img
                            src={race.item.logo}
                            alt="Race logo"
                            class="h-5 w-auto object-contain"
                        />
                    {/if}
                    {#if isUtmb}
                        <span
                            style="background:white;display:inline-flex;align-items:center;justify-content:center;border-radius:4px;padding:1px 4px;"
                        >
                            <img
                                src="https://upload.wikimedia.org/wikipedia/commons/d/d1/Logo_UTMB_World_Series.svg"
                                alt="UTMB World Series"
                                class="h-5 w-auto object-contain"
                                style="background:white;border-radius:2px;"
                            />
                        </span>
                    {/if}
                    {#if isUtmb && race.item.runningStones != null}
                        <Tooltip label="UTMB Running Stones" side="bottom">
                            <span
                                class="flex items-center ml-1 running-stones-runningStoneContent"
                                style="gap:2px;"
                            >
                                <span
                                    style="display:inline-flex;align-items:center;height:20px;width:20px;"
                                >
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        viewBox="0 0 213.34 213.34"
                                        width="20"
                                        height="20"
                                    >
                                        <g fill="#00dbff">
                                            <circle
                                                fill="#000d44"
                                                cx="106.67"
                                                cy="106.67"
                                                r="106.67"
                                            ></circle>
                                            <path
                                                d="M72.25,161.57v15.64c0,2.64-.15,3.27-.68,4.17-.79,1.24-2.2,1.99-3.78,1.99s-3.1-.76-3.75-1.96c-.59-1.02-.69-1.64-.69-4.2v-15.64h-6.79v16.65c0,3.23.64,5.52,2.07,7.41,1.91,2.55,5.34,4.07,9.17,4.07s7.22-1.51,9.17-4.06c1.43-1.9,2.07-4.19,2.07-7.42v-16.65h0s-6.79,0-6.79,0Z"
                                            ></path>
                                            <polygon
                                                points="81.5 161.57 81.5 161.57 81.5 167.69 88.35 167.69 88.35 189.3 95.15 189.3 95.15 167.69 102.33 167.69 102.33 161.57 81.5 161.57"
                                            ></polygon>
                                            <polygon
                                                points="111.68 177.05 109.19 189.28 102.31 189.28 109.35 160.63 118.66 176.75 127.07 158.86 135.85 189.28 128.71 189.28 125.39 176.25 118.66 191.35 111.68 177.05"
                                            ></polygon>
                                            <path
                                                d="M145.83,177.98h.97c2.07,0,2.67.16,3.36.6.72.46,1.09,1.17,1.09,2.08,0,1.34-.48,2.72-4.14,2.72h-1.28v-5.39ZM145.83,167.52h.58c2.65,0,2.98,1.3,2.98,2.44s-.34,2.44-3.02,2.44h-.55v-4.88ZM139.04,161.65v27.55h9.55c5.93,0,9.61-3.14,9.61-8.19,0-2.06-.81-4.15-2.11-5.46-.63-.64-1.21-1.04-2-1.35.21-.21.39-.44.56-.7.73-1.08,1.16-2.62,1.16-4.13,0-2.36-1.02-4.65-2.66-5.98-1.49-1.18-3.67-1.73-6.85-1.73h-7.26Z"
                                            ></path>
                                            <path
                                                d="M162.47,175.84c-1.5,0-2.72-1.27-2.72-2.83s1.22-2.83,2.72-2.83,2.72,1.27,2.72,2.83-1.22,2.83-2.72,2.83M162.47,170.69c-1.23,0-2.24,1.04-2.24,2.33s1,2.33,2.24,2.33,2.24-1.04,2.24-2.33-1-2.33-2.24-2.33M163.02,174.7l-.79-1.51v1.51h-.73v-3.46h1.01c.75,0,1.11.45,1.11.97,0,.46-.28.83-.7.9l.92,1.58h-.83ZM162.43,171.85h-.19v.73h.19c.27,0,.44-.07.44-.34,0-.32-.15-.39-.44-.39"
                                            ></path>
                                            <path
                                                d="M36.28,127.22l2.85,6.47-5.51,8.35,7.69-3.39,2.29,5.2-20,8.8-3.56-8.09c-.49-1.11-.76-2.16-.79-3.13-.04-.97.11-1.86.43-2.64.33-.79.8-1.48,1.43-2.08.62-.6,1.36-1.09,2.21-1.46,1.52-.67,2.91-.85,4.18-.53,1.27.32,2.39,1.12,3.35,2.4l5.43-9.89ZM30.26,143.52l-.43-.98c-.45-1.03-1.01-1.72-1.68-2.08-.67-.36-1.4-.37-2.19-.02-.8.35-1.29.89-1.47,1.63-.18.74-.05,1.62.4,2.64l.43.98,4.93-2.17Z"
                                            ></path>
                                            <path
                                                d="M13.17,120.17l11.83-1.16c.63-.06,1.28-.15,1.94-.26.66-.11,1.24-.32,1.76-.61s.92-.72,1.2-1.27c.29-.55.38-1.3.29-2.24-.09-.94-.33-1.65-.72-2.13-.39-.48-.86-.81-1.42-1.01s-1.18-.29-1.85-.27c-.67.02-1.32.06-1.96.12l-11.82,1.15-.55-5.62,12.6-1.23c3.39-.33,5.93.2,7.64,1.6,1.71,1.4,2.72,3.7,3.03,6.91.31,3.21-.23,5.67-1.64,7.38-1.4,1.71-3.8,2.73-7.18,3.06l-12.6,1.23-.55-5.65Z"
                                            ></path>
                                            <path
                                                d="M33.86,98.87l-21.08-5.73,1.49-5.48,15.64-6.62-12.89-3.5,1.48-5.45,21.08,5.73-1.48,5.45-15.64,6.62,12.89,3.5-1.49,5.48Z"
                                            ></path>
                                            <path
                                                d="M42.14,72.58l-17.5-13.08,3.4-4.55,16.98-.4-10.7-8,3.38-4.53,17.5,13.08-3.38,4.53-16.98.4,10.7,8-3.4,4.55Z"
                                            ></path>
                                            <path
                                                d="M51.51,30.71l13.3,17.33-4.51,3.46-13.3-17.33,4.5-3.46Z"
                                            ></path>
                                            <path
                                                d="M69.64,44.03l-8.08-20.3,5.28-2.1,14.69,8.53-4.94-12.41,5.25-2.09,8.08,20.3-5.25,2.09-14.69-8.53,4.94,12.41-5.28,2.1Z"
                                            ></path>
                                            <path
                                                d="M106.64,22.58l11.27-.03c0,1.16-.04,2.21-.14,3.16-.1.95-.29,1.83-.57,2.64-.4,1.14-.95,2.15-1.64,3.03-.69.88-1.51,1.62-2.44,2.21-.94.59-1.96,1.04-3.08,1.36-1.12.31-2.3.47-3.53.47-1.7,0-3.25-.27-4.65-.83-1.4-.56-2.61-1.34-3.61-2.35-1.01-1.01-1.79-2.23-2.36-3.64-.57-1.42-.85-2.99-.86-4.71,0-1.7.27-3.26.81-4.68.55-1.42,1.33-2.64,2.34-3.64,1.01-1.01,2.23-1.79,3.66-2.36,1.43-.56,3.02-.85,4.78-.85,2.28,0,4.28.48,6,1.46,1.72.98,3.09,2.5,4.1,4.57l-5.38,2.25c-.51-1.2-1.16-2.05-1.96-2.57-.8-.52-1.72-.78-2.74-.78-.85,0-1.62.16-2.32.48-.7.32-1.29.78-1.78,1.37-.49.59-.88,1.3-1.15,2.13-.28.83-.41,1.76-.41,2.78,0,.93.12,1.79.37,2.58.24.79.61,1.48,1.09,2.05.48.58,1.08,1.03,1.8,1.34.71.32,1.55.47,2.49.47.56,0,1.1-.07,1.62-.19.52-.13.99-.33,1.4-.61.41-.28.76-.64,1.03-1.09.27-.44.45-.99.54-1.62h-4.66s-.01-4.39-.01-4.39Z"
                                            ></path>
                                            <path
                                                d="M152.39,31.11c-.31-.73-.69-1.35-1.12-1.85-.43-.5-.91-.89-1.42-1.16-.65-.34-1.26-.47-1.83-.38-.57.09-.99.38-1.25.88-.18.34-.23.68-.14,1.01s.25.66.5,1c.25.34.55.68.91,1.02.35.34.7.69,1.04,1.04,1.35,1.41,2.17,2.78,2.45,4.09.28,1.31.03,2.71-.75,4.18-.52.99-1.16,1.8-1.92,2.43-.76.63-1.61,1.06-2.55,1.29-.94.23-1.96.26-3.06.09-1.1-.18-2.24-.57-3.42-1.2-2.44-1.29-4.32-3.21-5.64-5.76l4.29-2.91c.4,1.06.88,1.95,1.45,2.66.56.71,1.2,1.26,1.92,1.64.82.43,1.53.57,2.13.4.6-.16,1.03-.49,1.28-.96.15-.29.23-.57.25-.84,0-.27-.06-.55-.2-.86-.14-.31-.37-.64-.67-.99s-.68-.77-1.13-1.25c-.54-.55-1.06-1.11-1.55-1.69-.49-.58-.88-1.2-1.15-1.87-.27-.67-.39-1.39-.36-2.17.03-.78.3-1.65.8-2.61.5-.96,1.12-1.74,1.85-2.35.73-.61,1.52-1.04,2.39-1.3.87-.25,1.79-.32,2.78-.19.99.13,2,.46,3.03,1.01.96.51,1.89,1.16,2.79,1.98.9.82,1.7,1.73,2.38,2.75l-4.07,2.87Z"
                                            ></path>
                                            <path
                                                d="M169.41,43.4l-11.54,12.54-4.18-3.85,11.54-12.54-3.43-3.16,3.26-3.54,11.04,10.17-3.26,3.54-3.43-3.16Z"
                                            ></path>
                                            <path
                                                d="M173.12,55.47c1.41-.8,2.87-1.29,4.38-1.46,1.51-.17,2.99-.05,4.42.35,1.43.41,2.77,1.11,4.01,2.1,1.24.99,2.3,2.26,3.18,3.81.87,1.53,1.41,3.08,1.64,4.67.22,1.58.15,3.1-.23,4.55-.38,1.45-1.03,2.78-1.95,3.99-.92,1.21-2.09,2.22-3.5,3.02-1.41.8-2.87,1.29-4.39,1.46s-2.99.05-4.43-.37c-1.44-.42-2.78-1.12-4.03-2.13-1.25-1-2.31-2.27-3.18-3.79-.88-1.54-1.43-3.11-1.65-4.68-.22-1.58-.14-3.08.24-4.52.38-1.44,1.03-2.77,1.95-3.98.92-1.21,2.09-2.22,3.5-3.02ZM176.05,60.64c-.76.43-1.37.97-1.85,1.62-.47.65-.81,1.35-1,2.1-.2.76-.24,1.53-.13,2.32.11.79.37,1.55.78,2.27.41.72.93,1.33,1.56,1.83.63.5,1.32.86,2.07,1.09.75.23,1.53.3,2.33.23.8-.08,1.58-.33,2.33-.76.76-.43,1.37-.97,1.85-1.62.47-.65.81-1.35,1-2.12.19-.76.23-1.54.12-2.34-.11-.79-.37-1.55-.78-2.27-.41-.72-.93-1.33-1.56-1.83-.63-.5-1.32-.86-2.06-1.08-.75-.22-1.52-.29-2.32-.21-.8.08-1.58.33-2.33.76Z"
                                            ></path>
                                            <path
                                                d="M176.92,86.57l21.64-3.01.78,5.63-11.79,12.23,13.23-1.84.78,5.6-21.64,3.01-.78-5.6,11.79-12.23-13.23,1.84-.78-5.63Z"
                                            ></path>
                                            <path
                                                d="M193.6,129.43l1.2-6.65-3.59-.65-1.13,6.27-4.73-.85,1.13-6.27-3.71-.67-1.2,6.65-4.74-.85,2.2-12.23,21.5,3.87-2.2,12.23-4.73-.85Z"
                                            ></path>
                                            <path
                                                d="M184.71,149.68c.72-.34,1.32-.74,1.8-1.2.48-.46.85-.94,1.1-1.47.32-.66.41-1.28.3-1.85-.12-.57-.43-.97-.93-1.21-.35-.17-.69-.2-1.01-.09-.33.1-.65.28-.98.54-.33.26-.65.58-.98.95-.32.37-.66.73-.99,1.08-1.35,1.41-2.68,2.28-3.98,2.62-1.3.33-2.71.15-4.21-.57-1.01-.48-1.85-1.08-2.51-1.81-.66-.73-1.13-1.56-1.4-2.49-.27-.93-.35-1.95-.22-3.05.13-1.1.48-2.26,1.05-3.46,1.18-2.5,3.02-4.46,5.51-5.88l3.1,4.16c-1.04.45-1.91.96-2.6,1.56s-1.21,1.26-1.55,1.99c-.4.84-.5,1.55-.31,2.14.19.59.53,1,1.02,1.24.29.14.58.21.85.21.27,0,.55-.08.85-.24.3-.16.62-.4.96-.71.34-.32.74-.71,1.2-1.18.52-.56,1.06-1.1,1.62-1.62.55-.52,1.16-.93,1.81-1.22.65-.3,1.37-.45,2.15-.45.78,0,1.66.23,2.64.69.98.46,1.79,1.04,2.43,1.74s1.11,1.48,1.4,2.33c.29.85.39,1.78.3,2.77-.09,1-.38,2.02-.87,3.06-.46.98-1.08,1.93-1.86,2.87-.78.94-1.66,1.77-2.64,2.5l-3.04-3.94Z"
                                            ></path>
                                        </g>
                                        <text
                                            x="106.67"
                                            y="122"
                                            text-anchor="middle"
                                            alignment-baseline="middle"
                                            font-family="Oxanium, sans-serif"
                                            font-size="110"
                                            font-weight="bold"
                                            fill="#00dbff"
                                            style="pointer-events:none;user-select:none;dominant-baseline:middle;"
                                        >
                                            {race.item.runningStones}
                                        </text>
                                    </svg>
                                </span>
                            </span>
                        </Tooltip>
                    {/if}
                    {#if isUtmb && race.item.registrationOpen != null}
                        <Tooltip
                            label={race.item.registrationOpen
                                ? 'Registration is open'
                                : 'Registration is closed'}
                            side="bottom"
                        >
                            <span
                                class="cursor-default leading-none h-5 flex items-center text-[20px]"
                            >
                                {race.item.registrationOpen ? '✅' : '❌'}
                            </span>
                        </Tooltip>
                    {/if}
                    {#if race.item.itraNationalLeague}
                        <Tooltip label="ITRA National League" side="bottom">
                            <img
                                src="https://itra.run/images/inl-b.png"
                                alt="ITRA National League"
                                class="h-5 w-auto object-contain"
                                style="margin-left:2px;"
                            />
                        </Tooltip>
                        {#if race.item.itraPoints != null}
                            <span class="flex items-center ml-1" title="ITRA Points">
                                {#if race.item.itraPoints === 1}
                                    <img
                                        src="https://itra.run/images/itra_numbers/icons/one.svg"
                                        alt="1 ITRA Point"
                                        class="h-5 w-auto object-contain"
                                    />
                                {:else if race.item.itraPoints === 2}
                                    <img
                                        src="https://itra.run/images/itra_numbers/icons/two.svg"
                                        alt="2 ITRA Points"
                                        class="h-5 w-auto object-contain"
                                    />
                                {:else if race.item.itraPoints === 3}
                                    <img
                                        src="https://itra.run/images/itra_numbers/icons/three.svg"
                                        alt="3 ITRA Points"
                                        class="h-5 w-auto object-contain"
                                    />
                                {:else if race.item.itraPoints === 4}
                                    <img
                                        src="https://itra.run/images/itra_numbers/icons/four.svg"
                                        alt="4 ITRA Points"
                                        class="h-5 w-auto object-contain"
                                    />
                                {:else if race.item.itraPoints === 5}
                                    <img
                                        src="https://itra.run/images/itra_numbers/icons/five.svg"
                                        alt="5 ITRA Points"
                                        class="h-5 w-auto object-contain"
                                    />
                                {:else}
                                    <span
                                        class="text-muted-foreground font-bold leading-none h-5 flex items-center cursor-default ml-1"
                                        >{race.item.itraPoints}</span
                                    >
                                {/if}
                            </span>
                        {/if}
                    {/if}
                    {#if scrapedTimeDisplay}
                        <Tooltip label={`Last synced: ${scrapedTimeDisplay}`} side="bottom">
                            <span
                                class="text-muted-foreground cursor-default h-5 flex items-center"
                            >
                                <Clock size="20" />
                            </span>
                        </Tooltip>
                    {/if}
                </div>
            {/if}
        </Card.Title>
    </Card.Header>
    <Card.Content class="flex flex-col gap-1 p-0 text-sm">
        {#if race.item.image}
            <div
                class="relative mx-auto my-2 h-44 w-78 max-w-full shrink-0 rounded-md overflow-hidden bg-muted"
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
                    src={race.item.image}
                    alt={race.item.name ?? 'Race'}
                    class="block h-full w-full object-cover {imageLoading
                        ? 'opacity-0'
                        : 'opacity-100'}"
                    onload={handleImageLoad}
                    onerror={handleImageLoad}
                />
            </div>
        {/if}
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
                <Button
                    variant="outline"
                    size="icon-sm"
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Directions in Google Maps"
                >
                    <Navigation size="14" />
                </Button>
            </div>
        {:else if (race.item.geometryType === 'LineString' && race.item.linestring) || $activeRaceProfile}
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
                <Button
                    variant="outline"
                    size="icon-sm"
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Directions in Google Maps"
                >
                    <Navigation size="14" />
                </Button>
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
                <Button
                    variant="outline"
                    size="icon-sm"
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Directions in Google Maps"
                >
                    <Navigation size="14" />
                </Button>
            </div>
        {:else}
            <div class="flex gap-1 mt-2">
                {#if race.item.website}
                    <Button
                        class="flex-1"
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
                <Button
                    variant="outline"
                    size="icon-sm"
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Directions in Google Maps"
                >
                    <Navigation size="14" />
                </Button>
            </div>
        {/if}
    </Card.Content>
</Card.Root>
