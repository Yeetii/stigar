<script lang="ts">
    import { X, SlidersHorizontal, ChevronDown } from '@lucide/svelte';
    import { CalendarDate, type DateValue } from '@internationalized/date';
    import DatePicker from '$lib/components/ui/date-picker/DatePicker.svelte';
    import { settings } from '$lib/logic/settings';
    import { peakFiltersOpen } from '$lib/components/map/peaks-layer/peaks-store';
    import {
        raceFilters,
        filteredRacesData,
        type RaceFilters,
    } from '$lib/components/map/races/races-filters';
    import { racesData } from '$lib/components/map/races/races-store';
    import { i18n } from '$lib/i18n.svelte';
    import type { OverlayPackageId } from '$lib/logic/settings';
    import type { LayerTreeType } from '$lib/assets/layers';

    const { activeOverlayPackages, currentOverlays, currentOverpassQueries } = settings;

    const activePackages = $derived<OverlayPackageId[]>($activeOverlayPackages ?? []);

    // --- Race filters ---
    const MAX_VISIBLE_TYPES = 6;
    let raceTypesExpanded = $state(false);

    const defaultFilters = (): RaceFilters => ({
        raceTypes: [],
        dateFrom: '',
        dateTo: '',
        distanceMin: null,
        distanceMax: null,
        elevationMin: null,
        elevationMax: null,
    });

    const hasActiveRaceFilters = $derived.by(() => {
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

    // Race types sorted by count (most common first)
    const raceTypesByCount = $derived.by(() => {
        const counts = new Map<string, number>();
        for (const feature of $racesData.features) {
            const rt = feature.properties?.raceType;
            if (rt) {
                for (const t of String(rt).split(',')) {
                    const trimmed = t.trim();
                    if (trimmed) counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
                }
            }
        }
        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([type, count]) => ({ type, count }));
    });

    const visibleRaceTypes = $derived(
        raceTypesExpanded ? raceTypesByCount : raceTypesByCount.slice(0, MAX_VISIBLE_TYPES)
    );
    const hasMoreTypes = $derived(raceTypesByCount.length > MAX_VISIBLE_TYPES);

    function toggleRaceType(type: string) {
        raceFilters.update((f) => {
            const next = new Set(f.raceTypes);
            if (next.has(type)) {
                next.delete(type);
            } else {
                next.add(type);
            }
            return { ...f, raceTypes: [...next] };
        });
    }

    function setRaceField<K extends keyof RaceFilters>(key: K, raw: string) {
        raceFilters.update((f) => {
            const numericKeys = ['distanceMin', 'distanceMax', 'elevationMin', 'elevationMax'];
            if (numericKeys.includes(key as string)) {
                const n = raw === '' ? null : parseFloat(raw);
                return { ...f, [key]: n == null || isNaN(n) ? null : n };
            }
            return { ...f, [key]: raw as RaceFilters[K] };
        });
    }

    function clearRaceFilters() {
        raceFilters.set(defaultFilters());
    }

    function parseCalendarDate(str: string): CalendarDate | undefined {
        if (!str) return undefined;
        const [y, m, d] = str.split('-').map(Number);
        return y && m && d ? new CalendarDate(y, m, d) : undefined;
    }

    function toDateString(val: DateValue | undefined): string {
        if (!val) return '';
        const y = String(val.year).padStart(4, '0');
        const m = String(val.month).padStart(2, '0');
        const d = String(val.day).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    const dateFromValue = $derived(parseCalendarDate($raceFilters.dateFrom));
    const dateToValue = $derived(parseCalendarDate($raceFilters.dateTo));

    // --- Waymarked trail types for the Trails package ---
    const TRAIL_TYPES = [
        'waymarkedTrailsHiking',
        'waymarkedTrailsCycling',
        'waymarkedTrailsMTB',
        'waymarkedTrailsSkating',
        'waymarkedTrailsHorseRiding',
        'waymarkedTrailsWinter',
    ] as const;

    function isTrailEnabled(id: string): boolean {
        const overlays = $currentOverlays;
        const wt = (overlays?.overlays as LayerTreeType | undefined)?.world as
            | LayerTreeType
            | undefined;
        const trails = wt?.waymarked_trails as LayerTreeType | undefined;
        return trails?.[id] === true;
    }

    function toggleTrailType(id: string) {
        settings.currentOverlays.update((overlays) => {
            if (!overlays) return overlays;
            const world = (overlays.overlays as LayerTreeType | undefined)?.world as
                | LayerTreeType
                | undefined;
            const wt = world?.waymarked_trails as LayerTreeType | undefined;
            if (!wt) return overlays;
            return {
                ...overlays,
                overlays: {
                    ...(overlays.overlays as LayerTreeType),
                    world: {
                        ...(world as LayerTreeType),
                        waymarked_trails: {
                            ...wt,
                            [id]: !wt[id],
                        },
                    },
                },
            };
        });
    }

    // --- POI categories for the POI package ---
    function getPoiCategories(): Array<{ id: string; enabled: boolean }> {
        const queries = $currentOverpassQueries;
        const poi = queries?.points_of_interest as LayerTreeType | undefined;
        if (!poi) return [];
        return Object.keys(poi).map((id) => {
            const sub = poi[id];
            const enabled =
                typeof sub === 'boolean'
                    ? sub
                    : Object.values(sub as LayerTreeType).some((v) => v === true);
            return { id, enabled };
        });
    }

    function togglePoiCategory(categoryId: string) {
        settings.currentOverpassQueries.update((queries) => {
            if (!queries) return queries;
            const poi = queries.points_of_interest as LayerTreeType | undefined;
            if (!poi) return queries;
            const sub = poi[categoryId];
            if (typeof sub === 'boolean') {
                return {
                    ...queries,
                    points_of_interest: { ...poi, [categoryId]: !sub },
                };
            }
            const subTree = sub as LayerTreeType;
            const allEnabled = Object.values(subTree).every((v) => v === true);
            const toggled: LayerTreeType = {};
            for (const key of Object.keys(subTree)) {
                toggled[key] = !allEnabled;
            }
            return {
                ...queries,
                points_of_interest: { ...poi, [categoryId]: toggled },
            };
        });
    }

    const poiCategories = $derived(getPoiCategories());
</script>

{#if activePackages.length > 0}
    <div class="flex flex-col items-start gap-1.5">
        {#if activePackages.includes('races')}
            <div
                class="pointer-events-auto flex flex-col gap-1.5 rounded-lg border bg-background/95 p-2 shadow-sm backdrop-blur"
            >
                <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-semibold"
                        >Races <span class="font-normal text-muted-foreground"
                            >({$filteredRacesData.features.length})</span
                        ></span
                    >
                    {#if hasActiveRaceFilters}
                        <button
                            type="button"
                            class="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                            onclick={clearRaceFilters}
                        >
                            <X size={10} />
                            Clear
                        </button>
                    {/if}
                </div>

                {#if raceTypesByCount.length > 0}
                    <div class="flex flex-wrap gap-1">
                        {#each visibleRaceTypes as { type } (type)}
                            {@const selected = $raceFilters.raceTypes.includes(type)}
                            <button
                                type="button"
                                class="rounded-md border px-2 py-0.5 text-[11px] transition-colors {selected
                                    ? 'bg-primary border-primary text-primary-foreground'
                                    : 'bg-background text-foreground hover:bg-accent'}"
                                onclick={() => toggleRaceType(type)}
                            >
                                {type}
                            </button>
                        {/each}
                        {#if hasMoreTypes}
                            <button
                                type="button"
                                class="flex items-center gap-0.5 rounded-md border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                                onclick={() => (raceTypesExpanded = !raceTypesExpanded)}
                            >
                                {raceTypesExpanded
                                    ? 'Less'
                                    : `+${raceTypesByCount.length - MAX_VISIBLE_TYPES} more`}
                                <ChevronDown
                                    size={10}
                                    class="transition-transform {raceTypesExpanded
                                        ? 'rotate-180'
                                        : ''}"
                                />
                            </button>
                        {/if}
                    </div>
                {/if}

                <div class="flex flex-wrap items-center gap-1.5">
                    <div class="flex items-center gap-1">
                        <span class="text-[10px] text-muted-foreground">Dist</span>
                        <input
                            type="number"
                            min="0"
                            step="1"
                            placeholder="min"
                            value={$raceFilters.distanceMin ?? ''}
                            oninput={(e) =>
                                setRaceField('distanceMin', (e.target as HTMLInputElement).value)}
                            class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                        />
                        <span class="text-[10px] text-muted-foreground">–</span>
                        <input
                            type="number"
                            min="0"
                            step="1"
                            placeholder="max"
                            value={$raceFilters.distanceMax ?? ''}
                            oninput={(e) =>
                                setRaceField('distanceMax', (e.target as HTMLInputElement).value)}
                            class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                        />
                        <span class="text-[10px] text-muted-foreground">km</span>
                    </div>

                    <div class="flex items-center gap-1">
                        <span class="text-[10px] text-muted-foreground">Elev</span>
                        <input
                            type="number"
                            min="0"
                            step="100"
                            placeholder="min"
                            value={$raceFilters.elevationMin ?? ''}
                            oninput={(e) =>
                                setRaceField('elevationMin', (e.target as HTMLInputElement).value)}
                            class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                        />
                        <span class="text-[10px] text-muted-foreground">–</span>
                        <input
                            type="number"
                            min="0"
                            step="100"
                            placeholder="max"
                            value={$raceFilters.elevationMax ?? ''}
                            oninput={(e) =>
                                setRaceField('elevationMax', (e.target as HTMLInputElement).value)}
                            class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                        />
                        <span class="text-[10px] text-muted-foreground">m</span>
                    </div>

                    <div class="flex items-center gap-1">
                        <span class="text-[10px] text-muted-foreground">Date</span>
                        <DatePicker
                            value={dateFromValue}
                            placeholder="From"
                            locale={i18n.lang}
                            class="h-6 gap-1 rounded border bg-background px-1.5 text-[11px] shadow-none"
                            onchange={(v) => setRaceField('dateFrom', toDateString(v))}
                        />
                        <span class="text-[10px] text-muted-foreground">–</span>
                        <DatePicker
                            value={dateToValue}
                            placeholder="To"
                            locale={i18n.lang}
                            class="h-6 gap-1 rounded border bg-background px-1.5 text-[11px] shadow-none"
                            onchange={(v) => setRaceField('dateTo', toDateString(v))}
                        />
                    </div>
                </div>
            </div>
        {/if}

        {#if activePackages.includes('peaks-parks')}
            <button
                type="button"
                class="pointer-events-auto flex items-center gap-1.5 rounded-md border bg-background/95 px-2 py-1 text-xs shadow-sm backdrop-blur hover:bg-accent"
                onclick={() => peakFiltersOpen.set(true)}
            >
                <SlidersHorizontal size={12} />
                Peak filters
            </button>
        {/if}

        {#if activePackages.includes('trails') || activePackages.includes('poi')}
            <div class="flex flex-row flex-wrap items-center gap-1">
                {#if activePackages.includes('trails')}
                    {#each TRAIL_TYPES as trailId (trailId)}
                        {@const enabled = isTrailEnabled(trailId)}
                        <button
                            type="button"
                            class="pointer-events-auto flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs shadow-sm backdrop-blur transition-colors {enabled
                                ? 'bg-primary border-primary text-primary-foreground'
                                : 'bg-background/95 text-foreground hover:bg-accent'}"
                            onclick={() => toggleTrailType(trailId)}
                        >
                            {i18n._(`layers.label.${trailId}`, trailId)}
                        </button>
                    {/each}
                {/if}

                {#if activePackages.includes('poi')}
                    {#each poiCategories as cat (cat.id)}
                        <button
                            type="button"
                            class="pointer-events-auto flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs shadow-sm backdrop-blur transition-colors {cat.enabled
                                ? 'bg-primary border-primary text-primary-foreground'
                                : 'bg-background/95 text-foreground hover:bg-accent'}"
                            onclick={() => togglePoiCategory(cat.id)}
                        >
                            {i18n._(`layers.label.${cat.id}`, cat.id)}
                        </button>
                    {/each}
                {/if}
            </div>
        {/if}
    </div>
{/if}
