<script lang="ts">
    import { untrack } from 'svelte';
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import StravaPolylinePreview from './StravaPolylinePreview.svelte';
    import {
        discoveryChips,
        fetchRecentActivities,
        formatDistance,
        formatElevation,
        formatMovingTime,
        STAGE_STATE_LABELS,
        stageState,
        type ProcessingStage,
        type RecentActivity,
        type StageState,
    } from './recent-activities';

    let { open = $bindable(false) }: { open?: boolean } = $props();

    const POLL_INTERVAL_MS = 10_000;

    const STAGES: { stage: ProcessingStage; label: string }[] = [
        { stage: 'peaks', label: 'Peaks' },
        { stage: 'paths', label: 'Paths' },
        { stage: 'areas', label: 'Areas' },
    ];

    let activities = $state<RecentActivity[]>([]);
    let loading = $state(false);
    let refreshing = $state(false);
    let error = $state<string | null>(null);

    $effect(() => {
        if (open) {
            untrack(() => void loadActivities(true));
        } else {
            activities = [];
            error = null;
        }
    });

    $effect(() => {
        if (!open || typeof document === 'undefined') {
            return;
        }

        let pollHandle: ReturnType<typeof setInterval> | null = null;

        const poll = () => {
            if (document.visibilityState === 'visible') {
                untrack(() => void loadActivities(false));
            }
        };

        const startPolling = () => {
            if (pollHandle !== null) {
                return;
            }
            pollHandle = setInterval(poll, POLL_INTERVAL_MS);
        };

        const stopPolling = () => {
            if (pollHandle !== null) {
                clearInterval(pollHandle);
                pollHandle = null;
            }
        };

        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                untrack(() => void loadActivities(false));
                startPolling();
                return;
            }

            stopPolling();
        };

        if (document.visibilityState === 'visible') {
            startPolling();
        }
        document.addEventListener('visibilitychange', onVisibilityChange);

        return () => {
            stopPolling();
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    });

    async function loadActivities(showSpinner: boolean) {
        if (loading || refreshing) {
            return;
        }

        if (showSpinner) {
            loading = true;
        } else {
            refreshing = true;
        }
        error = null;

        try {
            activities = await fetchRecentActivities();
        } catch (cause) {
            error = cause instanceof Error ? cause.message : 'Failed to load recent activities.';
        } finally {
            if (showSpinner) {
                loading = false;
            } else {
                refreshing = false;
            }
        }
    }

    function formatActivityName(activity: RecentActivity): string {
        if (activity.activityName && activity.activityName.trim().length > 0) {
            return activity.activityName;
        }

        return 'Unnamed activity';
    }

    function formatActivityDate(value: string | null): string {
        if (!value) {
            return 'Date unavailable';
        }

        try {
            return new Date(value).toLocaleString();
        } catch {
            return value;
        }
    }

    function stageChipClass(state: StageState): string {
        return state === 'done'
            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
            : 'border-muted bg-muted/40 text-muted-foreground';
    }
</script>

<Dialog.Root bind:open>
    <Dialog.Content class="flex max-h-[90dvh] flex-col sm:max-w-2xl">
        <Dialog.Header class="flex-none">
            <Dialog.Title class="flex items-center gap-2">
                <img
                    src="/strava/strava_logo_icon_170697.svg"
                    alt=""
                    aria-hidden="true"
                    class="h-5 w-5"
                />
                Recent Activities
            </Dialog.Title>
            <Dialog.Description>
                Your latest Strava activities with metrics, processing status, and new discoveries.
            </Dialog.Description>
        </Dialog.Header>

        <div class="min-h-0 flex-1 overflow-y-auto">
            {#if loading}
                <div class="flex items-center justify-center py-12 text-muted-foreground">
                    Loading recent activities…
                </div>
            {:else if error}
                <div class="flex flex-col items-center gap-3 py-12 text-destructive">
                    <p>{error}</p>
                    <Button
                        variant="outline"
                        onclick={() => untrack(() => void loadActivities(true))}>Retry</Button
                    >
                </div>
            {:else if activities.length === 0}
                <div class="flex items-center justify-center py-12 text-muted-foreground">
                    No recent activities found on your Strava account.
                </div>
            {:else}
                <div class="divide-y">
                    {#each activities as activity (activity.activityId)}
                        <div class="flex items-start gap-3 px-1 py-3">
                            {#if activity.summaryPolyline}
                                <StravaPolylinePreview encoded={activity.summaryPolyline} />
                            {/if}
                            <div class="min-w-0 flex-1">
                                <a
                                    href="https://www.strava.com/activities/{activity.activityId}"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    class="block truncate text-sm font-medium hover:underline"
                                >
                                    {formatActivityName(activity)}
                                </a>
                                <p class="mt-0.5 text-xs text-muted-foreground">
                                    {formatActivityDate(activity.startDateLocal)}
                                </p>
                                <div
                                    class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
                                >
                                    <span>{formatDistance(activity.distance)}</span>
                                    <span>{formatMovingTime(activity.movingTime)}</span>
                                    <span>
                                        {formatElevation(activity.totalElevationGain)}
                                    </span>
                                    {#if activity.sportType}
                                        <span>{activity.sportType}</span>
                                    {/if}
                                </div>
                                <div class="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                                    {#each STAGES as { stage, label }}
                                        {@const state = stageState(
                                            activity.processingStatus,
                                            stage
                                        )}
                                        <span
                                            class={`rounded border px-2 py-0.5 ${stageChipClass(state)}`}
                                        >
                                            {label}
                                            {STAGE_STATE_LABELS[state]}
                                        </span>
                                    {/each}
                                </div>
                                {#if activity.newDiscoveries.peaks.length > 0 || activity.newDiscoveries.paths.length > 0 || activity.newDiscoveries.areas.length > 0}
                                    {@const chips = discoveryChips(activity.newDiscoveries)}
                                    <div
                                        class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]"
                                    >
                                        {#each chips as chip}
                                            <span
                                                class="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 font-medium text-primary"
                                            >
                                                {chip.label}
                                            </span>
                                            {#if chip.names.length > 0}
                                                <span class="text-muted-foreground">
                                                    {chip.names.join(', ')}
                                                </span>
                                            {/if}
                                        {/each}
                                    </div>
                                {/if}
                                {#if activity.processingStatus?.lastProcessingError}
                                    <p class="mt-1 text-[11px] text-destructive">
                                        {activity.processingStatus.lastProcessingError}
                                    </p>
                                {/if}
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    </Dialog.Content>
</Dialog.Root>
