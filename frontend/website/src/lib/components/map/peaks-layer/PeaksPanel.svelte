<script lang="ts">
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { Checkbox } from '#lib/components/ui/checkbox/index.js';
    import {
        loadPeakGroups,
        peakFiltersOpen,
        peakGroups,
        peakGroupsLoading,
        selectedPeakGroupIds,
    } from './peaks-store';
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

    $effect(() => {
        if (!$peakFiltersOpen) {
            return;
        }

        void loadPeakGroups();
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

<Dialog.Root bind:open={$peakFiltersOpen}>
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
                <Button variant="outline" onclick={() => ($peakFiltersOpen = false)}>Close</Button>
            </Dialog.Footer>
        </Dialog.Content>
    </Dialog.Portal>
</Dialog.Root>
