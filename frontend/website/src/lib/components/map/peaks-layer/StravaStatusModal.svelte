<script lang="ts">
    import { untrack } from 'svelte';
    import { Activity, Mountain, Route, Map, RefreshCw } from '@lucide/svelte';
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import {
        refreshUserProfile,
        userProfile,
        type UserFoundTotals,
        type UserStravaSyncStatus,
    } from '#lib/stores/session-store.js';

    let { open = $bindable(false) }: { open?: boolean } = $props();

    const POLL_INTERVAL_MS = 10_000;

    let loading = $state(false);
    let refreshing = $state(false);
    let error = $state<string | null>(null);

    const syncStatus = $derived(($userProfile?.syncStatus ?? null) as UserStravaSyncStatus | null);
    const foundTotals = $derived(($userProfile?.foundTotals ?? null) as UserFoundTotals | null);

    $effect(() => {
        if (open) {
            untrack(() => void loadStatus(true));
        } else {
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
            const profile = await refreshUserProfile();
            if (!profile) {
                throw new Error('Failed to load Strava sync status.');
            }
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
                                        <card.icon size={18} />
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
                </div>
            {/if}
        </div>
    </Dialog.Content>
</Dialog.Root>
