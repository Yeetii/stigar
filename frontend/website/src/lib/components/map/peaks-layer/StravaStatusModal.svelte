<script lang="ts">
    import { untrack } from 'svelte';
    import { Activity, Mountain, Route, Map, RefreshCw } from '@lucide/svelte';
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { config } from '#lib/config.js';
    import {
        refreshUserProfile,
        userProfile,
        type UserFoundTotals,
        type UserStravaSyncStatus,
    } from '#lib/stores/session-store.js';
    import StravaPolylinePreview from './StravaPolylinePreview.svelte';

    let { open = $bindable(false) }: { open?: boolean } = $props();

    type ActivityProcessingStatus = {
        summitedPeaksDoneAtUtc?: string | null;
        visitedPathsDoneAtUtc?: string | null;
        visitedAreasDoneAtUtc?: string | null;
        lastUpdatedAtUtc?: string | null;
        lastProcessingError?: string | null;
    };

    type ActivityStatus = {
        activityId: string;
        activityName: string | null;
        startDateLocal: string | null;
        summaryPolyline?: string | null;
        processingStatus?: ActivityProcessingStatus | null;
    };

    const POLL_INTERVAL_MS = 10_000;

    let loading = $state(false);
    let refreshing = $state(false);
    let error = $state<string | null>(null);
    let activityStatuses = $state<ActivityStatus[]>([]);

    const syncStatus = $derived(($userProfile?.syncStatus ?? null) as UserStravaSyncStatus | null);
    const foundTotals = $derived(($userProfile?.foundTotals ?? null) as UserFoundTotals | null);

    $effect(() => {
        if (open) {
            untrack(() => void loadStatus(true));
        } else {
            error = null;
            activityStatuses = [];
        }
    });

    $effect(() => {
        if (!open || typeof document === 'undefined') {
            return;
        }

        let pollHandle: ReturnType<typeof setInterval> | null = null;

        const poll = () => {
            if (document.visibilityState === 'visible') {
                untrack(() => void loadStatus(false));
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
                untrack(() => void loadStatus(false));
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

    async function loadStatus(showSpinner: boolean) {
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
            const [profile, statuses] = await Promise.all([
                refreshUserProfile(),
                fetchActivityStatuses(),
            ]);
            if (!profile) {
                throw new Error('Failed to load Strava sync status.');
            }
            activityStatuses = statuses;
        } catch (cause) {
            error = cause instanceof Error ? cause.message : 'Failed to load Strava sync status.';
        } finally {
            if (showSpinner) {
                loading = false;
            } else {
                refreshing = false;
            }
        }
    }

    async function fetchActivityStatuses(): Promise<ActivityStatus[]> {
        const response = await fetch(`${config.apiUrl}activityStatuses?limit=10`, {
            credentials: 'include',
        });

        if (response.status === 401) {
            return [];
        }

        if (!response.ok) {
            throw new Error(`Failed to load activity statuses: ${response.status}`);
        }

        return (await response.json()) as ActivityStatus[];
    }

    function formatNumber(value: number | null | undefined): string {
        if (value == null) return '—';
        return new Intl.NumberFormat().format(value);
    }

    function formatUpdatedAt(value: string | null | undefined): string {
        if (!value) return 'Not updated yet';

        try {
            return new Date(value).toLocaleString();
        } catch {
            return value;
        }
    }

    function formatActivityName(activity: ActivityStatus): string {
        if (activity.activityName && activity.activityName.trim().length > 0) {
            return activity.activityName;
        }

        return 'Unnamed activity';
    }

    function formatActivityDate(value: string | null | undefined): string {
        if (!value) {
            return 'Date unavailable';
        }

        try {
            return new Date(value).toLocaleString();
        } catch {
            return value;
        }
    }

    function isStageDone(value: string | null | undefined): boolean {
        return typeof value === 'string' && value.length > 0;
    }

    const cards = $derived([
        {
            label: 'Activities on Strava',
            value: formatNumber(syncStatus?.totalActivitiesOnStrava),
            icon: Activity,
        },
        {
            label: 'Activities synced to stigar',
            value: formatNumber(syncStatus?.syncedActivities),
            icon: RefreshCw,
        },
        {
            label: 'Processed for summited peaks',
            value: formatNumber(syncStatus?.processedActivities.summitedPeaks),
            icon: Mountain,
        },
        {
            label: 'Total peaks found',
            value: formatNumber(foundTotals?.summitedPeaks),
            icon: Mountain,
        },
        {
            label: 'Processed for visited paths',
            value: formatNumber(syncStatus?.processedActivities.visitedPaths),
            icon: Route,
        },
        {
            label: 'Total visited paths found',
            value: formatNumber(foundTotals?.visitedPaths),
            icon: Route,
        },
        {
            label: 'Processed for visited areas',
            value: formatNumber(syncStatus?.processedActivities.visitedAreas),
            icon: Map,
        },
        {
            label: 'Total visited areas found',
            value: formatNumber(foundTotals?.visitedAreas),
            icon: Map,
        },
    ]);
</script>

<Dialog.Root bind:open>
    <Dialog.Content class="flex max-h-[90dvh] flex-col sm:max-w-xl">
        <Dialog.Header class="flex-none">
            <Dialog.Title class="flex items-center gap-2">
                <img
                    src="/strava/strava_logo_icon_170697.svg"
                    alt=""
                    aria-hidden="true"
                    class="h-5 w-5"
                />
                Strava Sync Status
            </Dialog.Title>
            <Dialog.Description>
                stigar updates these counts as activities sync from Strava and move through the
                background processing pipeline.
            </Dialog.Description>
        </Dialog.Header>

        <div class="min-h-0 flex-1 overflow-y-auto">
            {#if loading}
                <div class="py-10 text-center text-sm text-muted-foreground">
                    Loading sync status…
                </div>
            {:else if error}
                <div class="flex flex-col items-center gap-3 py-8 text-center">
                    <p class="text-sm text-destructive">{error}</p>
                    <Button variant="outline" onclick={() => untrack(() => void loadStatus(true))}
                        >Retry</Button
                    >
                </div>
            {:else}
                <div class="space-y-4">
                    <div class="grid gap-3 sm:grid-cols-2">
                        {#each cards as card}
                            <div class="rounded-lg border bg-card p-4">
                                <div class="flex items-start justify-between gap-3">
                                    <div>
                                        <p class="text-sm text-muted-foreground">{card.label}</p>
                                        <p class="mt-2 text-2xl font-semibold tracking-tight">
                                            {card.value}
                                        </p>
                                    </div>
                                    <div class="rounded-full bg-primary/10 p-2 text-primary">
                                        <svelte:component this={card.icon} size={18} />
                                    </div>
                                </div>
                            </div>
                        {/each}
                    </div>

                    <div
                        class="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground"
                    >
                        <p>
                            Last updated: {formatUpdatedAt(syncStatus?.updatedAtUtc)}
                        </p>
                        <p class="mt-1">
                            If the Strava total is still catching up, background sync is still
                            paging through your account.
                        </p>
                    </div>

                    <div class="rounded-lg border px-4 py-3">
                        <p class="text-sm font-medium">Recent activity processing</p>
                        <p class="mt-1 text-xs text-muted-foreground">
                            Latest Strava activities and processing stages.
                        </p>
                        {#if activityStatuses.length === 0}
                            <p class="mt-3 text-xs text-muted-foreground">
                                No recent activity status updates yet.
                            </p>
                        {:else}
                            <div class="mt-3 space-y-3">
                                {#each activityStatuses as activity (activity.activityId)}
                                    <div class="rounded-md border p-3">
                                        <div class="flex items-start gap-3">
                                            {#if activity.summaryPolyline}
                                                <StravaPolylinePreview
                                                    encoded={activity.summaryPolyline}
                                                />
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
                                                    class="mt-2 flex flex-wrap gap-1.5 text-[11px]"
                                                >
                                                    <span
                                                        class={`rounded border px-2 py-0.5 ${isStageDone(activity.processingStatus?.summitedPeaksDoneAtUtc) ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'border-muted bg-muted/40 text-muted-foreground'}`}
                                                    >
                                                        Peaks {isStageDone(
                                                            activity.processingStatus
                                                                ?.summitedPeaksDoneAtUtc
                                                        )
                                                            ? 'done'
                                                            : 'pending'}
                                                    </span>
                                                    <span
                                                        class={`rounded border px-2 py-0.5 ${isStageDone(activity.processingStatus?.visitedPathsDoneAtUtc) ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'border-muted bg-muted/40 text-muted-foreground'}`}
                                                    >
                                                        Paths {isStageDone(
                                                            activity.processingStatus
                                                                ?.visitedPathsDoneAtUtc
                                                        )
                                                            ? 'done'
                                                            : 'pending'}
                                                    </span>
                                                    <span
                                                        class={`rounded border px-2 py-0.5 ${isStageDone(activity.processingStatus?.visitedAreasDoneAtUtc) ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'border-muted bg-muted/40 text-muted-foreground'}`}
                                                    >
                                                        Areas {isStageDone(
                                                            activity.processingStatus
                                                                ?.visitedAreasDoneAtUtc
                                                        )
                                                            ? 'done'
                                                            : 'pending'}
                                                    </span>
                                                </div>
                                                {#if activity.processingStatus?.lastUpdatedAtUtc}
                                                    <p
                                                        class="mt-2 text-[11px] text-muted-foreground"
                                                    >
                                                        Updated: {formatUpdatedAt(
                                                            activity.processingStatus
                                                                .lastUpdatedAtUtc
                                                        )}
                                                    </p>
                                                {/if}
                                                {#if activity.processingStatus?.lastProcessingError}
                                                    <p class="mt-1 text-[11px] text-destructive">
                                                        {activity.processingStatus
                                                            .lastProcessingError}
                                                    </p>
                                                {/if}
                                            </div>
                                        </div>
                                    </div>
                                {/each}
                            </div>
                        {/if}
                    </div>
                </div>
            {/if}
        </div>
    </Dialog.Content>
</Dialog.Root>
