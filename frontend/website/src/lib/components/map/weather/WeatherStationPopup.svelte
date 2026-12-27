<script lang="ts">
    import * as Card from '#lib/components/ui/card/index.js';
    import type { PopupItem } from '#lib/components/map/map-popup.js';

    type WeatherStationItem = {
        _type: 'weather-station';
        id: string;
        name: string | null;
        lat: number;
        lon: number;
        elevation: number | null;
        temperature_c: number | null;
        windSpeed_ms: number | null;
        windDirection_deg: number | null;
        windGustSpeed_ms: number | null;
        humidity_percent: number | null;
        snowDepth_cm: number | null;
        visibility_m: number | null;
        fetchedAt: string | null;
    };

    let { station }: { station: PopupItem<WeatherStationItem> } = $props();

    const rows = $derived.by(() => {
        const item = station.item;
        const result: [string, string][] = [];
        if (item.elevation != null) result.push(['Elevation', `${item.elevation} m`]);
        if (item.temperature_c != null)
            result.push(['Temperature', `${item.temperature_c.toFixed(1)} °C`]);
        if (item.windSpeed_ms != null) {
            const dir =
                item.windDirection_deg != null ? ` (${Math.round(item.windDirection_deg)}°)` : '';
            result.push(['Wind', `${item.windSpeed_ms.toFixed(1)} m/s${dir}`]);
        }
        if (item.windGustSpeed_ms != null)
            result.push(['Wind gust', `${item.windGustSpeed_ms.toFixed(1)} m/s`]);
        if (item.humidity_percent != null)
            result.push(['Humidity', `${Math.round(item.humidity_percent)} %`]);
        if (item.snowDepth_cm != null) result.push(['Snow depth', `${item.snowDepth_cm} cm`]);
        if (item.visibility_m != null)
            result.push(['Visibility', `${(item.visibility_m / 1000).toFixed(1)} km`]);
        if (item.fetchedAt != null)
            result.push([
                'Updated',
                new Date(item.fetchedAt).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                }),
            ]);
        return result;
    });
</script>

<Card.Root class="border-none shadow-md text-base p-2 min-w-52 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md flex flex-col">
            <p class="truncate">{station.item.name ?? 'Weather station'}</p>
            <div class="text-muted-foreground text-xs font-normal">
                {station.item.lat.toFixed(4)}&deg; {station.item.lon.toFixed(4)}&deg;
            </div>
        </Card.Title>
    </Card.Header>
    <Card.Content class="p-0 pt-2">
        {#if rows.length > 0}
            <div class="grid grid-cols-[auto_auto] gap-x-3 text-sm">
                {#each rows as [label, value] (label)}
                    <span class="font-mono text-muted-foreground">{label}</span>
                    <span class="font-medium">{value}</span>
                {/each}
            </div>
        {:else}
            <p class="text-sm text-muted-foreground">No data available</p>
        {/if}
    </Card.Content>
</Card.Root>
