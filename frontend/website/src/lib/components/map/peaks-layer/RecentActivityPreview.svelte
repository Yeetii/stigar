<script lang="ts">
    import { decodePolyline } from '#lib/logic/strava-routes.js';
    import {
        computeSharedBounds,
        decodeDiscoveryPaths,
        projectGeometryToSvgPoints,
        type RecentActivity,
    } from './recent-activities';

    let {
        activity,
        width = 140,
        height = 110,
        padding = 6,
    }: {
        activity: RecentActivity;
        width?: number;
        height?: number;
        padding?: number;
    } = $props();

    // Decoded [lat, lng] coordinates for the route and each discovered highway.
    const routeCoordinates = $derived(
        activity.summaryPolyline ? decodePolyline(activity.summaryPolyline) : []
    );
    const highwayCoordinates = $derived(decodeDiscoveryPaths(activity));

    // One shared viewBox over route + highway geometries so nothing is clipped.
    const bounds = $derived(computeSharedBounds([routeCoordinates, ...highwayCoordinates]));

    const routePoints = $derived(
        bounds ? projectGeometryToSvgPoints(routeCoordinates, bounds, width, height, padding) : ''
    );
    const highwayPoints = $derived(
        bounds
            ? highwayCoordinates.map((coordinates) =>
                  projectGeometryToSvgPoints(coordinates, bounds, width, height, padding)
              )
            : []
    );
</script>

{#if bounds}
    <svg
        viewBox="0 0 {width} {height}"
        {width}
        {height}
        class="shrink-0 rounded bg-muted"
        aria-hidden="true"
    >
        <polyline
            points={routePoints}
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="text-primary"
        />
        {#each highwayPoints as points}
            <polyline
                {points}
                fill="none"
                stroke="#10b981"
                stroke-width="3"
                stroke-linecap="round"
                stroke-linejoin="round"
            />
        {/each}
    </svg>
{/if}
