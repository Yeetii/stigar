<script lang="ts">
    import * as Dialog from '$lib/components/ui/dialog';
    import { Button } from '$lib/components/ui/button';
    import { Checkbox } from '$lib/components/ui/checkbox';
    import CustomControl from '$lib/components/map/custom-control/CustomControl.svelte';
    import { activeSession } from '$lib/stores/session-store';
    import {
        loadPeakGroups,
        loadSummitStats,
        peakGroups,
        peakGroupsLoading,
        selectedPeakGroupIds,
        summitStats,
        summitStatsLoading,
    } from './peaks-store';
    let statsOpen = $state(false);
    let filtersOpen = $state(false);
    let search = $state('');

    const filteredGroups = $derived.by(() => {
        const query = search.trim().toLowerCase();
        if (query.length === 0) {
            return $peakGroups;
        }

        return $peakGroups.filter((group) => group.name.toLowerCase().includes(query));
    });

    const totalSelectedPeaks = $derived.by(() => {
        return $peakGroups
            .filter((group) => $selectedPeakGroupIds.includes(group.id))
            .reduce((total, group) => total + group.amountOfPeaks, 0);
    });

    const summitBuckets = $derived.by(() =>
        ($summitStats?.totalPeaksClimbedCategorized ?? []).map((count, index) => ({
            label: index === 0 ? '<1000 m' : `>=${index * 1000} m`,
            count,
        }))
    );

    $effect(() => {
        if (!filtersOpen) {
            return;
        }

        void loadPeakGroups();
    });

    $effect(() => {
        if (!statsOpen) {
            return;
        }

        if ($activeSession) {
            void loadSummitStats();
        }
    });

    function toggleGroup(groupId: string, checked: boolean | 'indeterminate') {
        selectedPeakGroupIds.update((groupIds) => {
            const next = new Set(groupIds);
            if (checked === true) {
                next.add(groupId);
            } else {
                next.delete(groupId);
            }

            return [...next];
        });
    }

    function clearFilters() {
        selectedPeakGroupIds.set([]);
    }
</script>

<CustomControl class="">
    <div class="flex flex-col gap-2 p-1">
        <Button
            variant="outline"
            class="bg-background/95 backdrop-blur-sm"
            onclick={() => (statsOpen = true)}
        >
            Peak stats
        </Button>
        <Button
            variant="outline"
            class="bg-background/95 backdrop-blur-sm"
            onclick={() => (filtersOpen = true)}
        >
            Peak filters
        </Button>
    </div>
</CustomControl>

<Dialog.Root bind:open={statsOpen}>
    <Dialog.Trigger class="hidden" />
    <Dialog.Portal>
        <Dialog.Content
            class="fixed left-[50%] top-[50%] z-50 flex max-h-[85vh] w-[min(92vw,40rem)] translate-x-[-50%] translate-y-[-50%] flex-col gap-4 rounded-md border bg-background p-4 shadow-lg"
        >
            <Dialog.Header>
                <Dialog.Title>Peak stats</Dialog.Title>
                <Dialog.Description>
                    Review your summit totals and most visited peaks.
                </Dialog.Description>
            </Dialog.Header>

            <section class="flex min-h-0 flex-col gap-3 rounded-md border p-3">
                <div class="flex items-center justify-between gap-3">
                    <div>
                        <h3 class="font-semibold">Summit stats</h3>
                        <p class="text-sm text-muted-foreground">
                            {#if $activeSession}
                                Your connected Strava peak summary.
                            {:else}
                                Connect Strava to view summit history.
                            {/if}
                        </p>
                    </div>
                </div>

                {#if !$activeSession}
                    <p class="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                        Strava connection is required for personal summit statistics.
                    </p>
                {:else if $summitStatsLoading && !$summitStats}
                    <p class="text-sm text-muted-foreground">Loading summit stats...</p>
                {:else if $summitStats}
                    <div class="max-h-[60vh] overflow-y-auto pr-1">
                        <div class="flex flex-col gap-4 text-sm">
                            <div class="grid gap-3 sm:grid-cols-2">
                                <div class="rounded-md bg-secondary p-3">
                                    <p
                                        class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                    >
                                        Total climbed
                                    </p>
                                    <p class="mt-1 text-2xl font-semibold">
                                        {$summitStats.totalPeaksClimbed}
                                    </p>
                                </div>
                                <div class="rounded-md bg-secondary p-3">
                                    <p
                                        class="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                                    >
                                        Peak groups selected
                                    </p>
                                    <p class="mt-1 text-2xl font-semibold">
                                        {$selectedPeakGroupIds.length}
                                    </p>
                                </div>
                            </div>

                            <div>
                                <h4 class="font-medium">Most visited peaks</h4>
                                {#if $summitStats.mostVisitedPeaks.length === 0}
                                    <p class="mt-2 text-muted-foreground">No summit data yet.</p>
                                {:else}
                                    <ol class="mt-2 flex flex-col gap-2">
                                        {#each $summitStats.mostVisitedPeaks as peak, index (peak.id)}
                                            <li
                                                class="flex items-baseline justify-between gap-3 rounded-md bg-secondary/60 px-3 py-2"
                                            >
                                                <span>
                                                    {index + 1}. {peak.name}
                                                </span>
                                                <span class="shrink-0 text-muted-foreground">
                                                    {peak.elevation} m · {peak.count}x
                                                </span>
                                            </li>
                                        {/each}
                                    </ol>
                                {/if}
                            </div>

                            <div>
                                <h4 class="font-medium">Elevation bands</h4>
                                <div class="mt-2 grid gap-2 sm:grid-cols-2">
                                    {#each summitBuckets as bucket (bucket.label)}
                                        <div
                                            class="flex items-center justify-between rounded-md border px-3 py-2"
                                        >
                                            <span>{bucket.label}</span>
                                            <span class="font-medium">{bucket.count}</span>
                                        </div>
                                    {/each}
                                </div>
                            </div>
                        </div>
                    </div>
                {:else}
                    <p class="text-sm text-muted-foreground">No summit stats available.</p>
                {/if}
            </section>

            <Dialog.Footer>
                <Button variant="outline" onclick={() => (statsOpen = false)}>Close</Button>
            </Dialog.Footer>
        </Dialog.Content>
    </Dialog.Portal>
</Dialog.Root>

<Dialog.Root bind:open={filtersOpen}>
    <Dialog.Trigger class="hidden" />
    <Dialog.Portal>
        <Dialog.Content
            class="fixed left-[50%] top-[50%] z-50 flex max-h-[85vh] w-[min(92vw,32rem)] translate-x-[-50%] translate-y-[-50%] flex-col gap-4 rounded-md border bg-background p-4 shadow-lg"
        >
            <Dialog.Header>
                <Dialog.Title>Peak filters</Dialog.Title>
                <Dialog.Description>
                    Limit the visible peaks by selecting one or more groups.
                </Dialog.Description>
            </Dialog.Header>

            <section class="flex min-h-0 flex-col gap-3 rounded-md border p-3">
                <div class="flex items-center justify-between gap-3">
                    <div>
                        <h3 class="font-semibold">Peak groups</h3>
                        <p class="text-sm text-muted-foreground">
                            {$selectedPeakGroupIds.length === 0
                                ? 'Showing all loaded peaks.'
                                : `${totalSelectedPeaks} peaks selected across ${$selectedPeakGroupIds.length} groups.`}
                        </p>
                    </div>
                    <Button
                        variant="ghost"
                        size="sm"
                        onclick={clearFilters}
                        disabled={$selectedPeakGroupIds.length === 0}
                    >
                        Clear
                    </Button>
                </div>

                <input
                    bind:value={search}
                    class="flex h-9 w-full rounded-md border bg-background px-3 py-1 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    placeholder="Search groups"
                />

                {#if $peakGroupsLoading && $peakGroups.length === 0}
                    <p class="text-sm text-muted-foreground">Loading peak groups...</p>
                {:else if filteredGroups.length === 0}
                    <p class="text-sm text-muted-foreground">No groups match this search.</p>
                {:else}
                    <div class="max-h-88 overflow-y-auto pr-1">
                        <div class="flex flex-col gap-2">
                            {#each filteredGroups as group (group.id)}
                                <label
                                    class="flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2 hover:bg-secondary/50"
                                >
                                    <Checkbox
                                        checked={$selectedPeakGroupIds.includes(group.id)}
                                        onCheckedChange={(checked) =>
                                            toggleGroup(group.id, checked)}
                                    />
                                    <span class="flex min-w-0 flex-1 flex-col">
                                        <span class="font-medium">{group.name}</span>
                                        <span class="text-sm text-muted-foreground">
                                            {group.amountOfPeaks} peaks
                                        </span>
                                    </span>
                                </label>
                            {/each}
                        </div>
                    </div>
                {/if}
            </section>

            <Dialog.Footer>
                <Button variant="outline" onclick={() => (filtersOpen = false)}>Close</Button>
            </Dialog.Footer>
        </Dialog.Content>
    </Dialog.Portal>
</Dialog.Root>
