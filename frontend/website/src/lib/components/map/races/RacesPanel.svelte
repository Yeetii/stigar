<script lang="ts">
    import * as Dialog from '$lib/components/ui/dialog';
    import { Button } from '$lib/components/ui/button';
    import { Checkbox } from '$lib/components/ui/checkbox';
    import {
        raceFiltersOpen,
        raceFilters,
        availableRaceTypes,
        type RaceFilters,
    } from './races-filters';

    const defaultFilters = (): RaceFilters => ({
        raceTypes: [],
        dateFrom: '',
        dateTo: '',
        distanceMin: null,
        distanceMax: null,
        elevationMin: null,
        elevationMax: null,
    });

    const hasActiveFilters = $derived.by(() => {
        const f = $raceFilters;
        return (
            f.raceTypes.length > 0 ||
            f.dateFrom !== '' ||
            f.dateTo !== '' ||
            f.distanceMin != null ||
            f.distanceMax != null ||
            f.elevationMin != null ||
            f.elevationMax != null
        );
    });

    function clearFilters() {
        raceFilters.set(defaultFilters());
    }

    function toggleType(type: string, checked: boolean | 'indeterminate') {
        raceFilters.update((f) => {
            const next = new Set(f.raceTypes);
            if (checked === true) {
                next.add(type);
            } else {
                next.delete(type);
            }
            return { ...f, raceTypes: [...next] };
        });
    }

    function setField<K extends keyof RaceFilters>(key: K, raw: string) {
        raceFilters.update((f) => {
            const numericKeys = ['distanceMin', 'distanceMax', 'elevationMin', 'elevationMax'];
            if (numericKeys.includes(key as string)) {
                const n = raw === '' ? null : parseFloat(raw);
                return { ...f, [key]: n == null || isNaN(n) ? null : n };
            }
            return { ...f, [key]: raw as RaceFilters[K] };
        });
    }
</script>

<Dialog.Root bind:open={$raceFiltersOpen}>
    <Dialog.Trigger class="hidden" />
    <Dialog.Portal>
        <Dialog.Content
            class="fixed left-[50%] top-[50%] z-50 flex max-h-[85vh] w-[min(92vw,32rem)] translate-x-[-50%] translate-y-[-50%] flex-col gap-4 rounded-md border bg-background p-4 shadow-lg"
        >
            <Dialog.Header>
                <Dialog.Title>Race filters</Dialog.Title>
                <Dialog.Description>Filter the visible races on the map.</Dialog.Description>
            </Dialog.Header>

            {#if $availableRaceTypes.length > 0}
                <section class="flex flex-col gap-3 rounded-md border p-3">
                    <div class="flex items-center justify-between gap-3">
                        <h3 class="font-semibold">Race type</h3>
                        {#if $raceFilters.raceTypes.length > 0}
                            <Button
                                variant="ghost"
                                size="sm"
                                onclick={() => raceFilters.update((f) => ({ ...f, raceTypes: [] }))}
                            >
                                Clear
                            </Button>
                        {/if}
                    </div>
                    <div class="flex flex-wrap gap-2">
                        {#each $availableRaceTypes as type (type)}
                            <label
                                class="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 hover:bg-secondary/50"
                            >
                                <Checkbox
                                    checked={$raceFilters.raceTypes.includes(type)}
                                    onCheckedChange={(checked) => toggleType(type, checked)}
                                />
                                <span class="text-sm">{type}</span>
                            </label>
                        {/each}
                    </div>
                </section>
            {/if}

            <section class="flex flex-col gap-3 rounded-md border p-3">
                <h3 class="font-semibold">Date</h3>
                <div class="grid grid-cols-2 gap-3">
                    <div class="flex flex-col gap-1">
                        <label class="text-sm text-muted-foreground" for="date-from">From</label>
                        <input
                            id="date-from"
                            type="date"
                            value={$raceFilters.dateFrom}
                            oninput={(e) =>
                                setField('dateFrom', (e.target as HTMLInputElement).value)}
                            class="h-9 rounded-md border bg-background px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        />
                    </div>
                    <div class="flex flex-col gap-1">
                        <label class="text-sm text-muted-foreground" for="date-to">To</label>
                        <input
                            id="date-to"
                            type="date"
                            value={$raceFilters.dateTo}
                            oninput={(e) =>
                                setField('dateTo', (e.target as HTMLInputElement).value)}
                            class="h-9 rounded-md border bg-background px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        />
                    </div>
                </div>
            </section>

            <section class="flex flex-col gap-3 rounded-md border p-3">
                <h3 class="font-semibold">Distance (km)</h3>
                <div class="grid grid-cols-2 gap-3">
                    <div class="flex flex-col gap-1">
                        <label class="text-sm text-muted-foreground" for="dist-min">Min</label>
                        <input
                            id="dist-min"
                            type="number"
                            min="0"
                            step="1"
                            placeholder="e.g. 10"
                            value={$raceFilters.distanceMin ?? ''}
                            oninput={(e) =>
                                setField('distanceMin', (e.target as HTMLInputElement).value)}
                            class="h-9 rounded-md border bg-background px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        />
                    </div>
                    <div class="flex flex-col gap-1">
                        <label class="text-sm text-muted-foreground" for="dist-max">Max</label>
                        <input
                            id="dist-max"
                            type="number"
                            min="0"
                            step="1"
                            placeholder="e.g. 100"
                            value={$raceFilters.distanceMax ?? ''}
                            oninput={(e) =>
                                setField('distanceMax', (e.target as HTMLInputElement).value)}
                            class="h-9 rounded-md border bg-background px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        />
                    </div>
                </div>
            </section>

            <section class="flex flex-col gap-3 rounded-md border p-3">
                <h3 class="font-semibold">Elevation gain (m)</h3>
                <div class="grid grid-cols-2 gap-3">
                    <div class="flex flex-col gap-1">
                        <label class="text-sm text-muted-foreground" for="elev-min">Min</label>
                        <input
                            id="elev-min"
                            type="number"
                            min="0"
                            step="100"
                            placeholder="e.g. 500"
                            value={$raceFilters.elevationMin ?? ''}
                            oninput={(e) =>
                                setField('elevationMin', (e.target as HTMLInputElement).value)}
                            class="h-9 rounded-md border bg-background px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        />
                    </div>
                    <div class="flex flex-col gap-1">
                        <label class="text-sm text-muted-foreground" for="elev-max">Max</label>
                        <input
                            id="elev-max"
                            type="number"
                            min="0"
                            step="100"
                            placeholder="e.g. 5000"
                            value={$raceFilters.elevationMax ?? ''}
                            oninput={(e) =>
                                setField('elevationMax', (e.target as HTMLInputElement).value)}
                            class="h-9 rounded-md border bg-background px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        />
                    </div>
                </div>
            </section>

            <Dialog.Footer class="flex-row items-center justify-between">
                <Button
                    variant="ghost"
                    size="sm"
                    disabled={!hasActiveFilters}
                    onclick={clearFilters}
                >
                    Clear all
                </Button>
                <Button variant="outline" onclick={() => ($raceFiltersOpen = false)}>Close</Button>
            </Dialog.Footer>
        </Dialog.Content>
    </Dialog.Portal>
</Dialog.Root>
