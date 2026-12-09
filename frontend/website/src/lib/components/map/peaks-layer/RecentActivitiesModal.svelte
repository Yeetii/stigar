<script lang="ts">
    import { untrack } from 'svelte';
    import { toast } from 'svelte-sonner';
    import { Map as MapIcon, Loader2 } from '@lucide/svelte';
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import RecentActivityPreview from './RecentActivityPreview.svelte';
    import {
        discoveryChips,
        formatDistance,
        formatElevation,
        formatMovingTime,
        STAGE_STATE_LABELS,
        stageState,
        type ProcessingStage,
        type RecentActivity,
        type StageState,
    } from './recent-activities';
    import {
        loadActivityOnMap,
        markActivitiesViewed,
        recentActivities,
        recentActivitiesError,
        recentActivitiesLoading,
        refreshRecentActivities,
    } from './recent-activities-store';

    let { open = $bindable(false) }: { open?: boolean } = $props();

    const POLL_INTERVAL_MS = 10_000;

    const STAGES: { stage: ProcessingStage; label: string }[] = [
        { stage: 'peaks', label: 'Peaks' },
        { stage: 'paths', label: 'Paths' },
        { stage: 'areas', label: 'Areas' },
    ];

    let loadingActivityId = $state<string | null>(null);

    // Open renders the cached list instantly; a background refresh keeps it current.
    $effect(() => {
        if (open) {
            untrack(() => void refreshRecentActivities());
        }
    });

    // iMessage-style: opening the modal with data loaded marks the listed
    // activities as viewed, clearing the badge while the modal stays open.
    $effect(() => {
        const activities = $recentActivities;
        if (open && activities.length > 0 && !$recentActivitiesLoading) {
            untrack(() => markActivitiesViewed(activities));
        }
    });

    $effect(() => {
        if (!open || typeof document === 'undefined') {
            return;
        }

        let pollHandle: ReturnType<typeof setInterval> | null = null;

        const poll = () => {
            if (document.visibilityState === 'visible') {
                untrack(() => void refreshRecentActivities());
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
                untrack(() => void refreshRecentActivities());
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

    async function handleLoadOnMap(activity: RecentActivity) {
        if (loadingActivityId !== null) {
            return;
        }

        loadingActivityId = activity.activityId;
        try {
            await loadActivityOnMap(activity);
            open = false;
        } catch {
            toast.error(`Could not load "${formatActivityName(activity)}" onto the map`);
        } finally {
            loadingActivityId = null;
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

    function hasPreview(activity: RecentActivity): boolean {
        return (
            activity.summaryPolyline !== null ||
            activity.newDiscoveries.paths.some((path) => path.polyline !== null)
        );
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
            {#if $recentActivitiesLoading && $recentActivities.length === 0}
                <div class="flex items-center justify-center py-12 text-muted-foreground">
                    Loading recent activities…
                </div>
            {:else if $recentActivitiesError && $recentActivities.length === 0}
                <div class="flex flex-col items-center gap-3 py-12 text-destructive">
                    <p>{$recentActivitiesError}</p>
                    <Button
                        variant="outline"
                        onclick={() => untrack(() => void refreshRecentActivities())}
                    >
                        Retry
                    </Button>
                </div>
            {:else if $recentActivities.length === 0}
                <div class="flex items-center justify-center py-12 text-muted-foreground">
                    No recent activities found on your Strava account.
                </div>
            {:else}
                <div class="divide-y">
                    {#each $recentActivities as activity (activity.activityId)}
                        <div
                            role="button"
                            tabindex="0"
                            class="flex cursor-pointer items-start gap-3 rounded-md px-1 py-3 transition-colors hover:bg-accent/50"
                            aria-label="Load {formatActivityName(activity)} onto the map"
                            onclick={() => untrack(() => void handleLoadOnMap(activity))}
                            onkeydown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    untrack(() => void handleLoadOnMap(activity));
                                }
                            }}
                        >
                            {#if hasPreview(activity)}
                                <RecentActivityPreview {activity} />
                            {/if}
                            <div class="min-w-0 flex-1">
                                <a
                                    href="https://www.strava.com/activities/{activity.activityId}"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    class="block truncate text-sm font-medium hover:underline"
                                    onclick={(event) => event.stopPropagation()}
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
                            <button
                                type="button"
                                class="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                aria-label="Load {formatActivityName(activity)} onto the map"
                                onclick={(event) => {
                                    event.stopPropagation();
                                    untrack(() => void handleLoadOnMap(activity));
                                }}
                            >
                                {#if loadingActivityId === activity.activityId}
                                    <Loader2 size={14} class="animate-spin" />
                                {:else}
                                    <MapIcon size={14} />
                                {/if}
                            </button>
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    </Dialog.Content>
</Dialog.Root>
