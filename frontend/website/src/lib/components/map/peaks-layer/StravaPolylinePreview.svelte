<script lang="ts">
    import { decodePolyline } from '#lib/logic/strava-routes.js';

    let {
        encoded,
        width = 80,
        height = 64,
        padding = 4,
    }: {
        encoded: string;
        width?: number;
        height?: number;
        padding?: number;
    } = $props();

    function polylineToSvgPoints(enc: string): string {
        const coords = decodePolyline(enc);
        if (coords.length === 0) return '';
        const lngs = coords.map(([, lng]) => lng);
        const lats = coords.map(([lat]) => lat);
        const minLng = Math.min(...lngs);
        const maxLng = Math.max(...lngs);
        const minLat = Math.min(...lats);
        const maxLat = Math.max(...lats);
        const rangeLng = maxLng - minLng || 1e-9;
        const rangeLat = maxLat - minLat || 1e-9;
        const usableW = width - 2 * padding;
        const usableH = height - 2 * padding;
        const scale = Math.min(usableW / rangeLng, usableH / rangeLat);
        const offsetX = padding + (usableW - rangeLng * scale) / 2;
        const offsetY = padding + (usableH - rangeLat * scale) / 2;
        return coords
            .map(([lat, lng]) => {
                const x = offsetX + (lng - minLng) * scale;
                const y = height - offsetY - (lat - minLat) * scale;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
    }

    const points = $derived(polylineToSvgPoints(encoded));
</script>

<svg
    viewBox="0 0 {width} {height}"
    {width}
    {height}
    class="shrink-0 rounded bg-muted"
    aria-hidden="true"
>
    <polyline
        {points}
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="text-primary"
    />
</svg>
