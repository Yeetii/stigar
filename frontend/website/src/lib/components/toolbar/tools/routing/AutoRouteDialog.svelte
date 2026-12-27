<script lang="ts">
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { Slider } from '#lib/components/ui/slider/index.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import { settings } from '#lib/logic/settings.js';
    import {
        getConvertedDistance,
        getConvertedDistanceToKilometers,
        getDistanceUnits,
    } from '#lib/units.js';
    import { TrackPoint, type Coordinates } from 'gpx';
    import { route } from './routing';
    import {
        createAutoRouteCandidate,
        createAutoRouteCandidateFromHighways,
        getRouteDistanceKilometers,
        getRouteShapeMetrics,
        scoreAutoRouteCandidate,
        type AutoRouteCandidate,
        type AutoRouteResult,
    } from './auto-route';
    import { toast } from 'svelte-sonner';
    import { fileActions, newGPXFile } from '#lib/logic/file-actions.js';
    import { selection } from '#lib/logic/selection.js';
    import { formatRoutingProfileLabel } from './routing-profile-metadata';
    import { routingControls } from './routing-controls';
    import { highwaysData } from '#lib/components/map/highways-overlay/highways-overlay.js';

    let {
        open = $bindable(false),
        start,
    }: {
        open: boolean;
        start: Coordinates | undefined;
    } = $props();

    const { routingProfile } = settings;
    const maxAttempts = 24;

    let distanceValue = $state([25]);
    let generating = $state(false);

    let targetDistanceKilometers = $derived(getConvertedDistanceToKilometers(distanceValue[0]));
    let displayedDistance = $derived(`${distanceValue[0]} ${getDistanceUnits()}`);

    function markAnchor(point: TrackPoint) {
        point._data.anchor = true;
        point._data.zoom = 0;
    }

    async function waitForRoutingControls(fileId: string) {
        for (let attempt = 0; attempt < 50; attempt++) {
            const controls = routingControls.get(fileId);
            controls?.updateControls();
            if (controls && controls.anchors.length > 0) {
                return controls;
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
        }

        return undefined;
    }

    async function routeCandidate(candidate: AutoRouteCandidate): Promise<AutoRouteResult | null> {
        try {
            const points = await route(candidate.waypoints);
            const distanceKilometers = getRouteDistanceKilometers(points);
            const shapeMetrics = getRouteShapeMetrics(points, candidate.waypoints[0]);
            const score = scoreAutoRouteCandidate(
                distanceKilometers,
                targetDistanceKilometers,
                candidate,
                shapeMetrics
            );

            if (!Number.isFinite(score)) {
                return null;
            }

            return {
                points,
                anchors: candidate.waypoints,
                distanceKilometers,
            };
        } catch (_e) {
            return null;
        }
    }

    async function findLoop() {
        if (!start || generating) {
            return;
        }

        generating = true;
        let bestResult: AutoRouteResult | null = null;
        let bestScore = Infinity;

        try {
            for (let attempt = 0; attempt < maxAttempts; attempt++) {
                const radiusScale = attempt < 8 ? 0.75 : attempt < 16 ? 1 : 1.25;
                const candidate =
                    createAutoRouteCandidateFromHighways(
                        start,
                        targetDistanceKilometers,
                        $highwaysData.features,
                        $routingProfile,
                        radiusScale
                    ) ?? createAutoRouteCandidate(start, targetDistanceKilometers, radiusScale);
                const result = await routeCandidate(candidate);
                if (!result) {
                    continue;
                }

                const score = scoreAutoRouteCandidate(
                    result.distanceKilometers,
                    targetDistanceKilometers,
                    candidate,
                    getRouteShapeMetrics(result.points, start)
                );
                if (score < bestScore) {
                    bestScore = score;
                    bestResult = result;
                }
            }

            if (!bestResult) {
                toast.error('Could not generate a loop near this start point');
                return;
            }

            const file = newGPXFile();
            file._data.routeActivity = $routingProfile;
            const startPoint = new TrackPoint({ attributes: bestResult.anchors[0] });
            markAnchor(startPoint);
            file.replaceTrackPoints(0, 0, 0, 0, [startPoint]);

            fileActions.add(file);
            selection.selectFileWhenLoaded(file._data.id);
            const controls = await waitForRoutingControls(file._data.id);
            if (!controls) {
                toast.error('Could not initialize routing controls for the generated loop');
                return;
            }

            controls.updateControls();
            for (const anchor of bestResult.anchors.slice(1)) {
                await controls.appendAnchorWithCoordinates(anchor);
            }

            toast.success(
                `Generated ${getConvertedDistance(bestResult.distanceKilometers).toFixed(1)} ${getDistanceUnits()} loop`
            );
            open = false;
        } finally {
            generating = false;
        }
    }
</script>

<Dialog.Root bind:open>
    <Dialog.Trigger class="hidden" />
    <Dialog.Content class="sm:max-w-md">
        <Dialog.Header>
            <Dialog.Title>Auto loop</Dialog.Title>
            <Dialog.Description>
                Generate a loop from the selected start point using the current routing profile.
            </Dialog.Description>
        </Dialog.Header>

        <div class="flex flex-col gap-4">
            <div class="rounded-md border bg-muted/30 p-3 text-sm">
                <div class="flex items-center justify-between gap-3">
                    <span class="text-muted-foreground">Activity</span>
                    <span class="font-medium"
                        >{formatRoutingProfileLabel($routingProfile, i18n._)}</span
                    >
                </div>
                <div class="mt-1 flex items-center justify-between gap-3">
                    <span class="text-muted-foreground">Start</span>
                    <span class="font-mono text-xs">
                        {#if start}
                            {start.lat.toFixed(5)}, {start.lon.toFixed(5)}
                        {:else}
                            Select a route start point
                        {/if}
                    </span>
                </div>
            </div>

            <div class="flex flex-col gap-3">
                <div class="flex items-center justify-between gap-3 text-sm">
                    <label for="auto-route-distance" class="font-medium">Distance</label>
                    <span class="font-mono">{displayedDistance}</span>
                </div>
                <Slider
                    id="auto-route-distance"
                    bind:value={distanceValue}
                    min={Math.round(getConvertedDistance(5))}
                    max={Math.round(getConvertedDistance(100))}
                    step={1}
                    type="multiple"
                />
                <p class="text-xs text-muted-foreground">
                    The router tries several triangular loops and keeps the best match.
                </p>
            </div>
        </div>

        <Dialog.Footer class="flex-row justify-end">
            <Button variant="outline" onclick={() => (open = false)} disabled={generating}
                >Cancel</Button
            >
            <Button onclick={findLoop} disabled={!start || generating}>
                {generating ? 'Generating...' : 'Generate loop'}
            </Button>
        </Dialog.Footer>
    </Dialog.Content>
</Dialog.Root>
