<script lang="ts">
    import { Download, Route, TrendingUp, Calendar, Star, Lock } from '@lucide/svelte';
    import * as Dialog from '$lib/components/ui/dialog';
    import { Button } from '$lib/components/ui/button';
    import { config } from '$lib/config';
    import { loadFiles } from '$lib/logic/file-actions';
    import { decodePolyline, type StravaRoute } from '$lib/logic/strava-routes';
    import { toast } from 'svelte-sonner';

    let { open = $bindable(false) }: { open?: boolean } = $props();

    let routes = $state<StravaRoute[]>([]);
    let loading = $state(false);
    let error = $state<string | null>(null);
    let downloading = $state<Set<number>>(new Set());

    $effect(() => {
        if (open) {
            void fetchRoutes();
        } else {
            routes = [];
            error = null;
        }
    });

    async function fetchRoutes() {
        loading = true;
        error = null;
        try {
            const response = await fetch(`${config.apiUrl}strava/routes`, {
                credentials: 'include',
            });
            if (!response.ok) {
                throw new Error(`Failed to fetch routes: ${response.status}`);
            }
            routes = (await response.json()) as StravaRoute[];
        } catch (e) {
            error = e instanceof Error ? e.message : 'Failed to load routes';
        } finally {
            loading = false;
        }
    }

    async function downloadRoute(route: StravaRoute) {
        downloading = new Set([...downloading, route.id]);
        try {
            const response = await fetch(`${config.apiUrl}strava/routes/${route.idStr}/gpx`, {
                credentials: 'include',
            });
            if (!response.ok) {
                throw new Error(`Failed to download route: ${response.status}`);
            }
            const gpxText = await response.text();
            const safeName = route.name.replace(/[/\\?%*:|"<>]/g, '-');
            const file = new File([gpxText], `${safeName}.gpx`, { type: 'application/gpx+xml' });
            await loadFiles([file]);
            toast.success(`"${route.name}" downloaded to workspace`);
        } catch (e) {
            toast.error(`Failed to download "${route.name}"`);
            console.error('Failed to download Strava route:', e);
        } finally {
            const next = new Set(downloading);
            next.delete(route.id);
            downloading = next;
        }
    }

    function formatDistance(meters: number | null): string {
        if (meters == null) return '';
        return `${(meters / 1000).toFixed(1)} km`;
    }

    function formatElevation(meters: number | null): string {
        if (meters == null) return '';
        return `${Math.round(meters)} m`;
    }

    function formatDate(dateString: string | null): string {
        if (!dateString) return '';
        try {
            return new Date(dateString).toLocaleDateString();
        } catch {
            return dateString;
        }
    }

    const PREVIEW_W = 80;
    const PREVIEW_H = 64;
    const PREVIEW_PAD = 4;

    function polylineToSvgPoints(encoded: string): string {
        const coords = decodePolyline(encoded);
        if (coords.length === 0) return '';
        const lngs = coords.map(([, lng]) => lng);
        const lats = coords.map(([lat]) => lat);
        const minLng = Math.min(...lngs);
        const maxLng = Math.max(...lngs);
        const minLat = Math.min(...lats);
        const maxLat = Math.max(...lats);
        const rangeLng = maxLng - minLng || 1e-9;
        const rangeLat = maxLat - minLat || 1e-9;
        const usableW = PREVIEW_W - 2 * PREVIEW_PAD;
        const usableH = PREVIEW_H - 2 * PREVIEW_PAD;
        const scale = Math.min(usableW / rangeLng, usableH / rangeLat);
        const offsetX = PREVIEW_PAD + (usableW - rangeLng * scale) / 2;
        const offsetY = PREVIEW_PAD + (usableH - rangeLat * scale) / 2;
        return coords
            .map(([lat, lng]) => {
                const x = offsetX + (lng - minLng) * scale;
                const y = PREVIEW_H - offsetY - (lat - minLat) * scale;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
    }
</script>

<Dialog.Root bind:open>
    <Dialog.Content class="sm:max-w-2xl max-h-[80vh] flex flex-col">
        <Dialog.Header>
            <Dialog.Title class="flex items-center gap-2">
                <img
                    src="/strava/strava_logo_icon_170697.svg"
                    alt=""
                    aria-hidden="true"
                    class="h-5 w-5"
                />
                Strava Routes
            </Dialog.Title>
            <Dialog.Description>
                Download your Strava routes to your local workspace.
            </Dialog.Description>
        </Dialog.Header>

        <div class="flex-1 overflow-y-auto min-h-0">
            {#if loading}
                <div class="flex items-center justify-center py-12 text-muted-foreground">
                    Loading routes…
                </div>
            {:else if error}
                <div class="flex flex-col items-center gap-3 py-12 text-destructive">
                    <p>{error}</p>
                    <Button variant="outline" onclick={fetchRoutes}>Retry</Button>
                </div>
            {:else if routes.length === 0}
                <div class="flex items-center justify-center py-12 text-muted-foreground">
                    No routes found on your Strava account.
                </div>
            {:else}
                <div class="divide-y">
                    {#each routes as route (route.id)}
                        <div class="flex items-center gap-3 py-3 px-1">
                            {#if route.summaryPolyline}
                                <svg
                                    viewBox="0 0 {PREVIEW_W} {PREVIEW_H}"
                                    width={PREVIEW_W}
                                    height={PREVIEW_H}
                                    class="shrink-0 rounded bg-muted"
                                    aria-hidden="true"
                                >
                                    <polyline
                                        points={polylineToSvgPoints(route.summaryPolyline)}
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="2"
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                        class="text-primary"
                                    />
                                </svg>
                            {/if}
                            <div class="flex-1 min-w-0">
                                <div class="flex items-center gap-1.5">
                                    <a
                                        href="https://www.strava.com/routes/{route.idStr}"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="font-medium truncate hover:underline">{route.name}</a
                                    >
                                    {#if route.starred}
                                        <Star
                                            size="12"
                                            class="shrink-0 fill-yellow-400 text-yellow-400"
                                        />
                                    {/if}
                                    {#if route.private}
                                        <Lock size="12" class="shrink-0 text-muted-foreground" />
                                    {/if}
                                </div>
                                {#if route.description}
                                    <p class="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                                        {route.description}
                                    </p>
                                {/if}
                                <div
                                    class="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-muted-foreground"
                                >
                                    <span class="flex items-center gap-1">
                                        <Route size="11" />
                                        {formatDistance(route.distanceMeters)}
                                    </span>
                                    <span class="flex items-center gap-1">
                                        <TrendingUp size="11" />
                                        {formatElevation(route.elevationGain)}
                                    </span>
                                    <span class="flex items-center gap-1">
                                        <Calendar size="11" />
                                        {formatDate(route.updatedAt)}
                                    </span>
                                    <span>{route.activityType}</span>
                                </div>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                class="shrink-0"
                                disabled={downloading.has(route.id)}
                                onclick={() => downloadRoute(route)}
                            >
                                <Download size="14" />
                                {downloading.has(route.id) ? 'Downloading…' : 'Download'}
                            </Button>
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    </Dialog.Content>
</Dialog.Root>
